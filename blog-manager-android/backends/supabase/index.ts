import crypto from 'node:crypto'
import { Buffer } from 'node:buffer'

// Supabase 边缘函数里没有 process，这里垫一层，下面的加密、口令逻辑原样能用
const process = globalThis.process || { env: Deno.env.toObject() }

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || ''
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || 'sqc_7f3a91d24c8b4e6fa05d3b71c9e2846d'
const SESSION_DAYS = 60

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type,X-Admin-Token',
  'Access-Control-Max-Age': '86400',
  'Content-Type': 'application/json; charset=utf-8'
}


// ---------- 私信加解密 ----------
// 私信内容落库前用 AES-256-GCM 加密，数据库/备份被翻到也只是密文；
// 接口只把明文回给通过会话校验的收发双方。旧明文消息解密时会原样返回，兼容历史数据。
const DM_KEY = crypto.createHash('sha256')
  .update(process.env.DM_KEY || 'shengqing-dm-v1-7f3a91d2')
  .digest()

function encDm(text) {
  try {
    const iv = crypto.randomBytes(12)
    const c = crypto.createCipheriv('aes-256-gcm', DM_KEY, iv)
    const body = Buffer.concat([c.update(String(text), 'utf8'), c.final()])
    const tag = c.getAuthTag()
    return 'v1:' + iv.toString('base64') + ':' + tag.toString('base64') + ':' + body.toString('base64')
  } catch (e) {
    return String(text)
  }
}

function decDm(text) {
  const s = String(text == null ? '' : text)
  if (!s.startsWith('v1:')) return s
  try {
    const parts = s.split(':')
    const iv = Buffer.from(parts[1], 'base64')
    const tag = Buffer.from(parts[2], 'base64')
    const data = Buffer.from(parts[3], 'base64')
    const d = crypto.createDecipheriv('aes-256-gcm', DM_KEY, iv)
    d.setAuthTag(tag)
    return Buffer.concat([d.update(data), d.final()]).toString('utf8')
  } catch (e) {
    return s
  }
}

function out(statusCode, obj) {
  return { statusCode, headers: CORS, body: JSON.stringify(obj) }
}

// 存储层：原来的 CloudBase documents 接口，现在由 Postgres 里的 docapi() 接住，
// 上层的评论 / 账号 / 私信 / 浏览量逻辑一行都不用改。
async function api(path, body) {
  const url = SUPABASE_URL + '/rest/v1/rpc/docapi'
  const r = await fetch(url, {
    method: 'POST',
    headers: {
      apikey: SERVICE_KEY,
      Authorization: 'Bearer ' + SERVICE_KEY,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ p_path: path, p_body: body || {} })
  })
  const text = await r.text()
  if (!r.ok) {
    const err = new Error('api ' + r.status + ' ' + String(text).slice(0, 200))
    err.status = r.status
    throw err
  }
  try { return text ? JSON.parse(text) : null } catch (e) { return null }
}

function clean(s, max) {
  if (typeof s !== 'string') return ''
  return s.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max)
}

function num(v) {
  if (v && typeof v === 'object') {
    if (v.$numberLong) return Number(v.$numberLong)
    if (v.$numberDouble) return Number(v.$numberDouble)
    if (v.$numberInt) return Number(v.$numberInt)
    if (v.$numberDecimal) return Number(v.$numberDecimal)
  }
  return Number(v) || 0
}

function firstBatch(r) {
  const cursor = ((((r || {}).list || [])[0] || [])[0] || {}).cursor || {}
  return cursor.firstBatch || []
}

function publicItem(d) {
  return {
    id: d._id,
    page: d.page,
    name: d.name,
    content: d.content,
    createdAt: num(d.createdAt),
    pinned: !!d.pinned,
    uid: d.uid || '',
    anon: !!d.anon,
    parentId: d.parentId || '',
    replyToName: d.replyToName || '',
    avatar: d.avatar || ''
  }
}

const isEmail = (s) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s)

function hashPass(password, salt) {
  const h = crypto.scryptSync(password, salt, 32).toString('hex')
  return 's1$' + salt + '$' + h
}

function verifyPass(password, stored) {
  const parts = String(stored || '').split('$')
  if (parts.length !== 3) return false
  const calc = crypto.scryptSync(password, parts[1], 32).toString('hex')
  const a = Buffer.from(calc, 'hex')
  const b = Buffer.from(parts[2], 'hex')
  if (a.length !== b.length) return false
  return crypto.timingSafeEqual(a, b)
}

async function findUsers(filter, limit) {
  const r = await api('/commands', {
    commands: [{ find: 'users', filter, limit: limit || 1 }]
  })
  return firstBatch(r)
}

// 匿名身份：没有设置过密码的 user 记录不算"注册"，只是占位/历史数据
function isAnonUser(u) { return !u || !u.pass }

// 匿名用户：没有账号的匿名评论者（按昵称聚合）+ 没有密码的占位账号
function buildAnonRows(anonAccounts, comments, byUid, blockSet) {
  const rows = []
  const map = {}
  comments.forEach((c) => {
    if (!c.anon || c.uid) return
    const key = String(c.name || '').trim().toLowerCase()
    if (!key) return
    let it = map[key]
    if (!it) {
      it = map[key] = { kind: 'guest', name: c.name, email: '', comments: 0, lastAt: 0, ip: '', city: '' }
    }
    it.comments++
    const t = num(c.createdAt)
    if (t >= it.lastAt) {
      it.lastAt = t
      it.ip = c.clientIp || ''
      it.city = c.ipCity || ''
    }
    if (c.email) it.email = c.email
  })
  Object.keys(map).forEach((k) => rows.push(map[k]))
  anonAccounts.forEach((u) => {
    rows.push({
      kind: 'account',
      uid: u._id,
      name: u.name,
      email: u.email || '',
      comments: byUid[u._id] || 0,
      avatar: u.avatar || '',
      lastAt: num(u.lastLoginAt) || num(u.createdAt),
      ip: u.lastIp || u.regIp || '',
      city: u.lastCity || u.regCity || '',
      blocked: !!blockSet[String(u._id)]
    })
  })
  return rows.sort((a, b) => b.lastAt - a.lastAt)
}

async function findSession(token) {
  const r = await api('/commands', {
    commands: [{ find: 'sessions', filter: { _id: token }, limit: 1 }]
  })
  const s = firstBatch(r)[0]
  if (!s) return null
  if (num(s.expiresAt) < Date.now()) return null
  return s
}

async function userById(uid) {
  const r = await api('/commands', {
    commands: [{ find: 'users', filter: { _id: uid }, limit: 1 }]
  })
  return firstBatch(r)[0] || null
}

async function createSession(uid) {
  const token = crypto.randomBytes(24).toString('hex')
  const now = Date.now()
  await api('/collections/sessions/documents', {
    data: [{ _id: token, uid, createdAt: now, expiresAt: now + SESSION_DAYS * 86400000 }]
  })
  return token
}

function pubUser(u) {
  if (!u) return null
  return {
    uid: u._id,
    name: u.name,
    email: u.email,
    createdAt: num(u.createdAt),
    role: u.role || 'user',
    avatar: u.avatar || '',
    bio: u.bio || ''
  }
}

// 本人视角：带上来源与资料更新时间
function selfUser(u) {
  const base = pubUser(u)
  if (!base) return null
  return Object.assign(base, {
    lastLoginAt: num(u.lastLoginAt),
    regIp: u.regIp || '',
    regCity: u.regCity || '',
    regRegion: u.regRegion || '',
    regCountry: u.regCountry || '',
    regClient: u.regClient || '',
    lastIp: u.lastIp || '',
    lastCity: u.lastCity || '',
    lastRegion: u.lastRegion || '',
    lastCountry: u.lastCountry || '',
    lastClient: u.lastClient || '',
    profileAt: num(u.profileAt)
  })
}

// 统一判定调用者身份：博主令牌（App 自用渠道）或 admin 角色的登录账号
async function resolveCaller(token) {
  if (!token) return { admin: false, user: null }
  if (token === ADMIN_TOKEN) return { admin: true, user: null, viaToken: true }
  const s = await findSession(token)
  if (!s) return { admin: false, user: null }
  const u = await userById(s.uid)
  if (!u) return { admin: false, user: null }
  return { admin: (u.role || 'user') === 'admin', user: u }
}

// 拉黑名单：按 uid 或邮箱命中即视为被拉黑，登录/评论/私信/投稿都会被挡
async function findBlock(u) {
  if (!u) return null
  try {
    const r = await api('/commands', {
      commands: [{
        find: 'blocks',
        filter: {
          $or: [{ uid: u._id }, { email: String(u.email || '').toLowerCase() }],
          active: { $ne: false }
        },
        limit: 1
      }]
    })
    return firstBatch(r)[0] || null
  } catch (e) {
    return null
  }
}

async function blockedOrNull(u) {
  const b = await findBlock(u)
  if (!b) return null
  return { reason: b.reason || '', at: num(b.at) }
}

// 评论列表补头像：早期评论没存 avatar，按 uid 去用户表取
async function attachAvatars(rows) {
  const ids = rows.filter((d) => d.uid && !d.avatar).map((d) => d.uid)
  if (!ids.length) return rows
  try {
    const ur = await api('/commands', { commands: [{ find: 'users', filter: { _id: { $in: ids } }, limit: 200 }] })
    const amap = {}
    firstBatch(ur).forEach((u) => { amap[u._id] = u.avatar || '' })
    rows.forEach((d) => { if (!d.avatar && amap[d.uid]) d.avatar = amap[d.uid] })
  } catch (e) { /* 忽略 */ }
  return rows
}

// 客户端上报的来源信息（网关不透传 header，只能前端取）
function cleanSource(body) {
  const src = {}
  const ip = clean(body.ip, 45)
  if (ip) src.clientIp = ip
  const city = clean(body.city, 40)
  if (city) src.ipCity = city
  const region = clean(body.region, 40)
  if (region) src.ipRegion = region
  const country = clean(body.country, 40)
  if (country) src.ipCountry = country
  const ua = clean(body.ua, 300)
  if (ua) src.ua = ua
  const ref = clean(body.ref, 300)
  if (ref) src.ref = ref
  const tz = clean(body.tz, 60)
  if (tz) src.tz = tz
  const client = clean(body.client, 20)
  if (client) src.client = client
  const geoSource = clean(body.geoSource, 40)
  if (geoSource) src.geoSource = geoSource
  return src
}

// 首次使用时自动建集合（已存在则忽略报错）
/* 浏览量：路径统一成 /a/b/ 这种形态，避免 /a/b 与 /a/b/ 各算一份 */
function normViewPath(p) {
  var s = String(p || '').trim()
  if (!s) return ''
  s = s.split('?')[0].split('#')[0]
  if (s.charAt(0) !== '/') s = '/' + s
  if (!/\/$/.test(s) && !/\.[a-z0-9]+$/i.test(s)) s += '/'
  return s.slice(0, 300)
}

async function bumpView(path) {
  var f = await api('/commands', { commands: [{ find: 'views', filter: { path }, limit: 1 }] })
  var row = firstBatch(f)[0]
  if (row && row._id) {
    await api('/commands', {
      commands: [{ update: 'views', updates: [{ q: { _id: row._id }, u: { $inc: { count: 1 }, $set: { updatedAt: Date.now() } }, multi: false }] }]
    })
    return num(row.count) + 1
  }
  await api('/collections/views/documents', { data: [{ path, count: 1, updatedAt: Date.now() }] })
  return 1
}

async function ensureCollection(name) {
  try {
    await api('/collections', { collectionName: name })
  } catch (e) { /* 已存在或无需创建 */ }
}

/* ================= 友链：给个网址就自动补全站点信息 ================= */
function normUrl(u) {
  var s = String(u || '').trim()
  if (!s) return ''
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s
  try {
    var o = new URL(s)
    if (!/^https?:$/.test(o.protocol) || !o.hostname) return ''
    o.hash = ''
    return o.toString()
  } catch (e) { return '' }
}

function unesc(s) {
  return String(s || '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&#x27;/gi, "'")
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
}

// 抓目标站点首页，取标题 / 描述 / 图标；抓不到就退回用域名，不影响添加
async function fetchSiteMeta(rawUrl) {
  var url = normUrl(rawUrl)
  var meta = { url: url, name: '', desc: '', avatar: '' }
  if (!url) return meta
  var html = ''
  var finalUrl = url
  try {
    for (var hop = 0; hop < 4; hop++) {
      var r = await fetch(finalUrl, {
        redirect: 'manual',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml'
        },
        signal: AbortSignal.timeout(8000)
      })
      var loc = r.headers.get('location')
      if ([301, 302, 303, 307, 308].indexOf(r.status) >= 0 && loc) {
        finalUrl = normUrl(new URL(loc, finalUrl).toString())
        if (!finalUrl) break
        continue
      }
      if (!r.ok) break
      var buf = Buffer.from(await r.arrayBuffer())
      html = buf.subarray(0, 300000).toString('utf8')
      break
    }
  } catch (e) { /* 网络不通就只用域名兜底 */ }
  meta.url = finalUrl || url
  var pick = function (re) {
    var m = html.match(re)
    return m ? m[1] : ''
  }
  if (html) {
    var title = pick(/<title[^>]*>([\s\S]{0,200}?)<\/title>/i)
    var desc = pick(/<meta[^>]+name=["']description["'][^>]*content=["']([^"']{0,300})["']/i)
      || pick(/<meta[^>]+content=["']([^"']{0,300})["'][^>]*name=["']description["']/i)
      || pick(/<meta[^>]+property=["']og:description["'][^>]*content=["']([^"']{0,300})["']/i)
    var icon = pick(/<link[^>]+rel=["'][^"']*icon[^"']*["'][^>]*href=["']([^"']+)["']/i)
      || pick(/<link[^>]+href=["']([^"']+)["'][^>]*rel=["'][^"']*icon[^"']*["']/i)
      || pick(/<meta[^>]+property=["']og:image["'][^>]*content=["']([^"']+)["']/i)
    if (!icon) icon = '/favicon.ico'
    meta.name = unesc(title).slice(0, 40)
    meta.desc = unesc(desc).slice(0, 70)
    try { meta.avatar = new URL(icon, meta.url).toString() } catch (e) { meta.avatar = '' }
  }
  if (!meta.name) {
    try { meta.name = new URL(meta.url).hostname.replace(/^www\./, '') } catch (e) { meta.name = '' }
  }
  return meta
}

// ---------------- 群组：多人会话 ----------------
// 三张文档集合：groups 群本体、groupusers 成员与已读位置、groupmsgs 消息。
// 消息和私信一样用 encDm 加密落库，接口只把明文回给群成员。
const GROUP_MAX_MEMBERS = 60

async function groupOf(gid) {
  const r = await api('/commands', { commands: [{ find: 'groups', filter: { _id: gid }, limit: 1 }] })
  return firstBatch(r)[0] || null
}

async function groupMembers(gid) {
  const r = await api('/commands', {
    commands: [{ find: 'groupusers', filter: { gid, gone: { $ne: true } }, sort: { joinedAt: 1 }, limit: 200 }]
  })
  return firstBatch(r)
}

/** 成员表里的一行；不在群里返回 null。 */
async function groupSeat(gid, uid) {
  const r = await api('/commands', { commands: [{ find: 'groupusers', filter: { gid, uid }, limit: 1 }] })
  const row = firstBatch(r)[0]
  if (!row || row.gone) return null
  return row
}

async function groupPublic(gid, g, me, seats) {
  const rows = seats || await groupMembers(gid)
  const ids = rows.map((x) => x.uid).filter(Boolean)
  const amap = {}
  if (ids.length) {
    try {
      const ur = await api('/commands', { commands: [{ find: 'users', filter: { _id: { $in: ids } }, limit: 200 }] })
      firstBatch(ur).forEach((u) => { amap[u._id] = { name: u.name || '', avatar: u.avatar || '', role: u.role || 'user' } })
    } catch (e) { /* 头像取不到不影响 */ }
  }
  return {
    gid,
    name: g.name || '群聊',
    avatar: g.avatar || '',
    ownerUid: g.ownerUid || '',
    isOwner: (g.ownerUid || '') === me,
    members: rows.map((x) => ({
      uid: x.uid,
      name: (amap[x.uid] || {}).name || x.name || '',
      avatar: (amap[x.uid] || {}).avatar || '',
      role: (amap[x.uid] || {}).role || 'user',
      owner: x.uid === (g.ownerUid || '')
    })),
    createdAt: num(g.createdAt),
    updatedAt: num(g.updatedAt)
  }
}

async function main(event) {
  const body = event && typeof event === 'object' ? event : {}
  if (!Object.keys(body).length) return { statusCode: 204, headers: CORS, body: '' }
  const action = body.action || 'list'

  try {
    if (action === 'list') {
      const page = clean(body.page, 300)
      if (!page) return out(400, { ok: false, error: 'missing_page' })
      const r = await api('/commands', {
        commands: [{ find: 'comments', filter: { page }, sort: { pinned: -1, createdAt: -1 }, limit: 200 }]
      })
      return out(200, { ok: true, data: await attachAvatars(firstBatch(r).map(publicItem)) })
    }

    if (action === 'all') {
      const callerAll = await resolveCaller(clean(body.token, 120))
      if (!callerAll.admin) return out(403, { ok: false, error: 'forbidden' })
      const r = await api('/commands', {
        commands: [{ find: 'comments', filter: {}, sort: { pinned: -1, createdAt: -1 }, limit: 500 }]
      })
      return out(200, {
        ok: true,
        data: await attachAvatars(firstBatch(r).map((d) => Object.assign(publicItem(d), {
          email: d.email || '',
          ip: d.clientIp || '',
          city: d.ipCity || '',
          region: d.ipRegion || '',
          country: d.ipCountry || '',
          ua: d.ua || '',
          ref: d.ref || '',
          tz: d.tz || '',
          client: d.client || '',
          geoSource: d.geoSource || ''
        })))
      })
    }

    if (action === 'add') {
      if (body.hp) return out(200, { ok: true, data: null })
      const page = clean(body.page, 300)
      let name = clean(body.name, 20)
      let email = clean(body.email, 80)
      let uid = ''
      let anon = !!body.anon
      const token = clean(body.token, 80)
      // 匿名评论：不认账号身份，只留昵称；邮箱可选
      if (token && !anon) {
        const s = await findSession(token)
        if (!s) return out(401, { ok: false, error: 'session_expired' })
        const u = await userById(s.uid)
        if (!u) return out(401, { ok: false, error: 'session_expired' })
        name = u.name
        email = u.email
        uid = u._id
      } else {
        anon = true
        if (email && !isEmail(email)) email = ''
      }
      if (uid) {
        const blk = await blockedOrNull({ _id: uid, email })
        if (blk) return out(403, { ok: false, error: 'blocked', reason: blk.reason })
      }
      const content = clean(body.content, 1000)
      if (!page || page[0] !== '/') return out(400, { ok: false, error: 'missing_page' })
      if (!name) return out(400, { ok: false, error: 'missing_name' })
      if (!content) return out(400, { ok: false, error: 'missing_content' })

      const now = Date.now()
      const avatar = anon ? '' : clean(body.avatar, 160000)
      const doc = { page, name, email, content, createdAt: now, pinned: false }
      if (uid) doc.uid = uid
      if (avatar) doc.avatar = avatar
      if (anon) doc.anon = true
      const src = cleanSource(body)
      Object.keys(src).forEach((k) => { doc[k] = src[k] })

      // 楼中楼：记住回复的是谁，方便通知对方
      const parentId = clean(body.parentId, 60)
      let parent = null
      if (parentId) {
        const pr = await api('/commands', {
          commands: [{ find: 'comments', filter: { _id: parentId }, limit: 1 }]
        })
        parent = firstBatch(pr)[0] || null
        if (parent) {
          doc.parentId = parentId
          doc.replyToName = parent.name || ''
          if (parent.uid) doc.replyToUid = parent.uid
        }
      }

      const r = await api('/collections/comments/documents', { data: [doc] })
      const newId = (r.insertedIds || [])[0]

      // 通知：被回复的人 + 博主（自己回自己不通知）
      try {
        await ensureCollection('notices')
        const excerpt = content.length > 60 ? content.slice(0, 60) + '…' : content
        const targets = {}
        if (parent && parent.uid && parent.uid !== uid) targets[parent.uid] = 'reply'
        const admins = await findUsers({ role: 'admin' }, 20)
        admins.forEach((a) => {
          if (!targets[a._id] && a._id !== uid) targets[a._id] = parent ? 'reply' : 'comment'
        })
        const rows = Object.keys(targets).map((targetUid) => ({
          uid: targetUid,
          kind: targets[targetUid],
          page,
          commentId: newId,
          fromName: name,
          fromUid: uid || '',
          excerpt,
          createdAt: now,
          read: false
        }))
        if (rows.length) await api('/collections/notices/documents', { data: rows })
      } catch (e) { /* 通知失败不影响评论 */ }

      return out(200, { ok: true, data: { id: newId, page, name, content, createdAt: now, uid } })
    }

    if (action === 'notices') {
      const t = clean(body.token, 120)
      if (!t) return out(401, { ok: false, error: 'no_token' })
      const s2 = await findSession(t)
      if (!s2) return out(401, { ok: false, error: 'session_expired' })
      // all=true：连历史已读的一起给你看（App「我的 · 评论」用），默认只给未读
      const wantAll = !!body.all
      const filterN = wantAll ? { uid: s2.uid, gone: { $ne: true } } : { uid: s2.uid, read: { $ne: true } }
      const r = await api('/commands', {
        commands: [{ find: 'notices', filter: filterN, sort: { createdAt: -1 }, limit: wantAll ? 120 : 50 }]
      })
      let rows = firstBatch(r)
      // 历史列表只留还活着的评论：评论被删后提醒也应该消失，不能留悬空记录
      if (wantAll && rows.length) {
        try {
          const ids = [...new Set(rows.map((n) => n.commentId).filter(Boolean))]
          const alive = new Set()
          for (let i = 0; i < ids.length; i += 50) {
            const chunk = ids.slice(i, i + 50)
            const cr = await api('/commands', {
              commands: [{ find: 'comments', filter: { _id: { $in: chunk } }, limit: 100 }]
            })
            firstBatch(cr).forEach((c) => alive.add(String(c._id)))
          }
          const dead = []
          rows = rows.filter((n) => {
            if (!n.commentId) return true
            if (alive.has(String(n.commentId))) return true
            dead.push(n._id)
            return false
          })
          if (dead.length) {
            api('/commands', {
              commands: [{ update: 'notices', updates: [{ q: { _id: { $in: dead } }, u: { $set: { read: true, gone: true } }, multi: true }] }]
            }).catch(() => {})
          }
        } catch (e) {
          // 查询失败就按原样返回，不影响提醒本身
        }
      }
      return out(200, {
        ok: true,
        data: {
          unread: rows.filter((n) => !n.read).length,
          items: rows.map((n) => ({
            id: n._id,
            kind: n.kind || 'comment',
            page: n.page || '',
            commentId: n.commentId || '',
            fromName: n.fromName || '',
            mid: n.mid || '',
            submissionId: n.submissionId || '',
            status: n.status || '',
            fromUid: n.fromUid || '',
            excerpt: n.excerpt || '',
            createdAt: num(n.createdAt),
            read: !!n.read
          }))
        }
      })
    }

    // 我的评论：读者在自己的「评论」页管理发出去的内容
    if (action === 'mycomments') {
      const t = clean(body.token, 120)
      if (!t) return out(401, { ok: false, error: 'no_token' })
      const sm = await findSession(t)
      if (!sm) return out(401, { ok: false, error: 'session_expired' })
      const r = await api('/commands', {
        commands: [{ find: 'comments', filter: { uid: sm.uid }, sort: { createdAt: -1 }, limit: 200 }]
      })
      return out(200, { ok: true, data: await attachAvatars(firstBatch(r).map(publicItem)) })
    }

    if (action === 'readnotice') {
      const t = clean(body.token, 120)
      if (!t) return out(401, { ok: false, error: 'no_token' })
      const s3 = await findSession(t)
      if (!s3) return out(401, { ok: false, error: 'session_expired' })
      const id = clean(body.id, 60)
      // 读过即消失：标成已读，列表接口只返回未读，前端看起来就是"点掉就没了"
      const q = id ? { _id: id, uid: s3.uid } : { uid: s3.uid, read: { $ne: true } }
      await api('/commands', {
        commands: [{ update: 'notices', updates: [{ q, u: { $set: { read: true } }, multi: !id }] }]
      })
      return out(200, { ok: true })
    }

    // 读者名片：评论区点头像看简介、注册天数，也能直接发私信
    if (action === 'card') {
      const uid = clean(body.uid, 60)
      const name = clean(body.name, 20)
      let u = null
      if (uid) u = await userById(uid)
      if (!u && name) {
        const arr = await findUsers({ name }, 1)
        u = arr[0] || null
      }
      if (!u) return out(200, { ok: true, data: null })
      let comments = 0
      try {
        const cr = await api('/commands', {
          commands: [{ find: 'comments', filter: { uid: u._id }, limit: 100 }]
        })
        comments = firstBatch(cr).length
      } catch (e) { /* 忽略 */ }
      return out(200, {
        ok: true,
        data: {
          uid: u._id,
          name: u.name || '',
          avatar: u.avatar || '',
          bio: u.bio || '',
          role: u.role || 'user',
          createdAt: num(u.createdAt),
          profileAt: num(u.profileAt),
          comments
        }
      })
    }

    // ---------- 私信 ----------
    if (action === 'dmsend') {
      const t = clean(body.token, 120)
      if (!t) return out(401, { ok: false, error: 'no_token' })
      const s = await findSession(t)
      if (!s) return out(401, { ok: false, error: 'session_expired' })
      const me = await userById(s.uid)
      if (!me) return out(401, { ok: false, error: 'session_expired' })
      const blkMe = await blockedOrNull(me)
      if (blkMe) return out(403, { ok: false, error: 'blocked', reason: blkMe.reason })
      const kind = ['image', 'file', 'location'].indexOf(String(body.kind || '')) >= 0 ? String(body.kind) : 'text'
      const content = clean(body.content, 1000)
      let fileName = clean(body.fileName, 120)
      let fileSize = num(body.fileSize)
      let dataUrl = ''
      let preFileId = clean(body.fileId, 60)
      if (kind === 'image' || kind === 'file') {
        if (preFileId) {
          // 大文件走分片：先 dmfilebegin + dmfilechunk 传完，这里只带 fileId
          const pf = await api('/commands', { commands: [{ find: 'dmfiles', filter: { _id: preFileId }, limit: 1 }] })
          const pd = firstBatch(pf)[0]
          if (!pd || pd.fromUid !== me._id) return out(404, { ok: false, error: 'no_file' })
          fileName = pd.name || fileName
          fileSize = num(pd.size) || fileSize
        } else {
          const raw = String(body.data || '')
          if (!raw || raw.length > 900000) return out(413, { ok: false, error: 'file_too_large' })
          if (!/^data:[a-zA-Z0-9.+\/-]+;base64,/.test(raw)) return out(400, { ok: false, error: 'bad_file' })
          dataUrl = raw
        }
      }
      if (kind === 'text' && !content) return out(400, { ok: false, error: 'missing_content' })
      if (kind === 'location' && !content) return out(400, { ok: false, error: 'missing_content' })
      let peer = null
      const toUid = clean(body.toUid, 60)
      if (toUid) peer = await userById(toUid)
      if (!peer) {
        const toName = clean(body.toName, 20)
        if (toName) { const arr = await findUsers({ name: toName }, 1); peer = arr[0] || null }
      }
      if (!peer) return out(404, { ok: false, error: 'no_user' })
      if (peer._id === me._id) return out(400, { ok: false, error: 'self' })
      const blkPeer = await blockedOrNull(peer)
      if (blkPeer) return out(403, { ok: false, error: 'peer_blocked' })
      await ensureCollection('dms')
      const now = Date.now()
      let fileId = preFileId || ''
      if (dataUrl) {
        await ensureCollection('dmfiles')
        const fr = await api('/collections/dmfiles/documents', {
          data: [{ fromUid: me._id, toUid: peer._id, name: fileName, size: fileSize, data: encDm(dataUrl), createdAt: now }]
        })
        fileId = (fr.insertedIds || [])[0] || ''
      }
      const label = kind === 'image' ? '[图片]' : kind === 'file' ? ('[文件] ' + (fileName || '')) : content
      const doc = {
        fromUid: me._id, fromName: me.name || '',
        toUid: peer._id, toName: peer.name || '',
        content: encDm(label), enc: true, createdAt: now, readAt: 0, kind
      }
      if (fileId) { doc.fileId = fileId; doc.fileName = fileName; doc.fileSize = fileSize }
      if (kind === 'location') {
        doc.locLat = num(body.lat); doc.locLng = num(body.lng); doc.locName = clean(body.place, 120)
      }
      const r = await api('/collections/dms/documents', { data: [doc] })
      return out(200, { ok: true, data: { id: (r.insertedIds || [])[0], createdAt: now, toUid: peer._id, toName: peer.name } })
    }

    if (action === 'dmpeers') {
      const t = clean(body.token, 120)
      if (!t) return out(401, { ok: false, error: 'no_token' })
      const s = await findSession(t)
      if (!s) return out(401, { ok: false, error: 'session_expired' })
      const rows = await findUsers({}, 300)
      const myBlk = await blockedOrNull(await userById(s.uid))
      return out(200, {
        ok: true,
        data: (myBlk ? [] : rows.filter((u) => u._id !== s.uid)).map((u) => ({
          uid: u._id,
          name: u.name || '',
          avatar: u.avatar || '',
          role: u.role || 'user',
          bio: u.bio || ''
        }))
      })
    }

    if (action === 'dmthreads') {
      const t = clean(body.token, 120)
      if (!t) return out(401, { ok: false, error: 'no_token' })
      const s = await findSession(t)
      if (!s) return out(401, { ok: false, error: 'session_expired' })
      const me = s.uid
      const [sent, got] = await Promise.all([
        api('/commands', { commands: [{ find: 'dms', filter: { fromUid: me, gone: { $ne: true } }, sort: { createdAt: -1 }, limit: 200 }] }),
        api('/commands', { commands: [{ find: 'dms', filter: { toUid: me, gone: { $ne: true } }, sort: { createdAt: -1 }, limit: 200 }] })
      ])
      const all = firstBatch(sent).concat(firstBatch(got))
      all.sort((a, b) => num(b.createdAt) - num(a.createdAt))
      const map = {}
      let unread = 0
      all.forEach((d) => {
        const mine = d.fromUid === me
        const peerId = mine ? d.toUid : d.fromUid
        if (mine && num(d.readAt) === 0) { /* 已读回执不单独统计 */ }
        if (!mine && num(d.readAt) === 0) unread += 1
        if (!map[peerId]) {
          map[peerId] = {
            uid: peerId,
            name: mine ? (d.toName || '') : (d.fromName || ''),
            avatar: mine ? '' : (d.fromAvatar || ''),
            last: decDm(d.content || ''),
            at: num(d.createdAt),
            mine,
            unread: 0
          }
        }
        if (!mine && num(d.readAt) === 0) map[peerId].unread += 1
      })
      const list = Object.keys(map).map((k) => map[k]).sort((a, b) => b.at - a.at)
      // 头像不写进私信文档（太大），按用户表现取
      const peerIds = list.map((x) => x.uid).filter(Boolean)
      if (peerIds.length) {
        try {
          const ur = await api('/commands', { commands: [{ find: 'users', filter: { _id: { $in: peerIds } }, limit: 200 }] })
          const amap = {}
          firstBatch(ur).forEach((u) => { amap[u._id] = u.avatar || '' })
          list.forEach((x) => { x.avatar = amap[x.uid] || '' })
        } catch (e) { /* 忽略 */ }
      }
      return out(200, { ok: true, data: { unread, items: list } })
    }

    if (action === 'dmthread') {
      const t = clean(body.token, 120)
      if (!t) return out(401, { ok: false, error: 'no_token' })
      const s = await findSession(t)
      if (!s) return out(401, { ok: false, error: 'session_expired' })
      const me = s.uid
      const withUid = clean(body.withUid, 60)
      if (!withUid) return out(400, { ok: false, error: 'missing_uid' })
      const [a, b] = await Promise.all([
        api('/commands', { commands: [{ find: 'dms', filter: { fromUid: me, toUid: withUid, gone: { $ne: true } }, sort: { createdAt: 1 }, limit: 200 }] }),
        api('/commands', { commands: [{ find: 'dms', filter: { fromUid: withUid, toUid: me, gone: { $ne: true } }, sort: { createdAt: 1 }, limit: 200 }] })
      ])
      const rows = firstBatch(a).concat(firstBatch(b)).sort((x, y) => num(x.createdAt) - num(y.createdAt))
      // 打开会话即把对方发来的未读标记为已读
      const now = Date.now()
      try {
        await api('/commands', {
          commands: [{ update: 'dms', updates: [{ q: { fromUid: withUid, toUid: me, readAt: 0 }, u: { $set: { readAt: now } }, multi: true }] }]
        })
      } catch (e) { /* 忽略 */ }
      const peer = await userById(withUid)
      // 关系一次性回给客户端：能不能打电话、陌生人还剩几条额度，全靠这里，
      // 缺了它 App 只能当「没互关」，互关了还拦通话。
      let relFollowing = false, relFollowedBy = false
      try {
        relFollowing = firstBatch(await api('/commands', {
          commands: [{ find: 'follows', filter: { _id: me + '_' + withUid }, limit: 1 }]
        })).length > 0
        relFollowedBy = firstBatch(await api('/commands', {
          commands: [{ find: 'follows', filter: { _id: withUid + '_' + me }, limit: 1 }]
        })).length > 0
      } catch (e) { }
      const relMutual = relFollowing && relFollowedBy
      const sentByMe = rows.filter((d) => d.fromUid === me && (d.kind || 'text') !== 'call').length
      return out(200, {
        ok: true,
        data: {
          peer: peer ? { uid: peer._id, name: peer.name || '', avatar: peer.avatar || '', role: peer.role || 'user' } : { uid: withUid, name: '', avatar: '' },
          relation: {
            following: relFollowing, followedBy: relFollowedBy, mutual: relMutual,
            limited: !relMutual, canSend: relMutual || sentByMe === 0
          },
          items: rows.map((d) => ({
            id: d._id,
            mine: d.fromUid === me,
            content: decDm(d.content || ''),
            createdAt: num(d.createdAt),
            read: num(d.readAt) > 0,
            kind: d.kind || 'text',
            fileId: d.fileId || '',
            fileName: d.fileName || '',
            fileSize: num(d.fileSize),
            lat: num(d.locLat),
            lng: num(d.locLng),
            place: d.locName || ''
          }))
        }
      })
    }

    // ---------- 私信大文件：分片上传 ----------
    // 单个文档装不下大文件，先建一条 dmfiles 记录，再把内容切成 dmchunks 分片；
    // 每片单独加密，收发双方凭会话逐片取回。
    if (action === 'dmfilebegin') {
      const t = clean(body.token, 120)
      if (!t) return out(401, { ok: false, error: 'no_token' })
      const s = await findSession(t)
      if (!s) return out(401, { ok: false, error: 'session_expired' })
      const me = await userById(s.uid)
      if (!me) return out(401, { ok: false, error: 'session_expired' })
      const blkMe = await blockedOrNull(me)
      if (blkMe) return out(403, { ok: false, error: 'blocked', reason: blkMe.reason })
      const toUid = clean(body.toUid, 60)
      let peer = await userById(toUid)
      let toGroup = ''
      if (!peer) {
        // 群里的附件：toUid 传的是群号，成员才能传
        const g = await groupOf(toUid)
        if (g) {
          const seat = await groupSeat(toUid, me._id)
          if (!seat) return out(403, { ok: false, error: 'not_member' })
          toGroup = toUid
          peer = { _id: toUid }
        }
      }
      if (!peer) return out(404, { ok: false, error: 'no_user' })
      if (peer._id === me._id) return out(400, { ok: false, error: 'self' })
      const blkPeer = toGroup ? null : await blockedOrNull(peer)
      if (blkPeer) return out(403, { ok: false, error: 'peer_blocked' })
      const size = num(body.size)
      if (size > 20 * 1024 * 1024) return out(413, { ok: false, error: 'file_too_large' })
      await ensureCollection('dmfiles')
      const r = await api('/collections/dmfiles/documents', {
        data: [{
          fromUid: me._id, toUid: peer._id,
          name: clean(body.name, 140), size,
          mime: clean(body.mime, 80),
          total: 0, createdAt: Date.now()
        }]
      })
      return out(200, { ok: true, data: { fileId: (r.insertedIds || [])[0] || '', toUid: peer._id } })
    }

    if (action === 'dmfilechunk') {
      const t = clean(body.token, 120)
      if (!t) return out(401, { ok: false, error: 'no_token' })
      const s = await findSession(t)
      if (!s) return out(401, { ok: false, error: 'session_expired' })
      const fileId = clean(body.fileId, 60)
      const idx = num(body.idx)
      const chunk = String(body.data || '')
      if (!fileId || idx < 0) return out(400, { ok: false, error: 'bad_chunk' })
      if (!chunk || chunk.length > 700000) return out(413, { ok: false, error: 'chunk_too_large' })
      const fr = await api('/commands', { commands: [{ find: 'dmfiles', filter: { _id: fileId }, limit: 1 }] })
      const f = firstBatch(fr)[0]
      if (!f || f.fromUid !== s.uid) return out(403, { ok: false, error: 'forbidden' })
      await ensureCollection('dmchunks')
      await api('/collections/dmchunks/documents', {
        data: [{ fileId, fromUid: f.fromUid, toUid: f.toUid, idx, data: encDm(chunk), createdAt: Date.now() }]
      })
      await api('/commands', {
        commands: [{ update: 'dmfiles', updates: [{ q: { _id: fileId }, u: { $set: { total: idx + 1 } }, multi: false }] }]
      })
      return out(200, { ok: true, data: { idx } })
    }

    // 取私信附件（只给收发双方）
    if (action === 'dmfile') {
      const t = clean(body.token, 120)
      if (!t) return out(401, { ok: false, error: 'no_token' })
      const s = await findSession(t)
      if (!s) return out(401, { ok: false, error: 'session_expired' })
      const id = clean(body.id, 60)
      if (!id) return out(400, { ok: false, error: 'missing_id' })
      const r = await api('/commands', { commands: [{ find: 'dmfiles', filter: { _id: id }, limit: 1 }] })
      const f = firstBatch(r)[0]
      if (!f) return out(404, { ok: false, error: 'no_file' })
      if (f.fromUid !== s.uid && f.toUid !== s.uid) return out(403, { ok: false, error: 'forbidden' })
      return out(200, {
        ok: true,
        data: {
          name: f.name || '', size: num(f.size), total: num(f.total),
          mime: f.mime || '', data: decDm(f.data || '')
        }
      })
    }

    // 分片文件的单片内容
    if (action === 'dmfilechunkget') {
      const t = clean(body.token, 120)
      if (!t) return out(401, { ok: false, error: 'no_token' })
      const s = await findSession(t)
      if (!s) return out(401, { ok: false, error: 'session_expired' })
      const fileId = clean(body.fileId, 60)
      const idx = num(body.idx)
      if (!fileId) return out(400, { ok: false, error: 'missing_id' })
      const fr = await api('/commands', { commands: [{ find: 'dmfiles', filter: { _id: fileId }, limit: 1 }] })
      const f = firstBatch(fr)[0]
      if (!f) return out(404, { ok: false, error: 'no_file' })
      if (f.fromUid !== s.uid && f.toUid !== s.uid) return out(403, { ok: false, error: 'forbidden' })
      const cr = await api('/commands', {
        commands: [{ find: 'dmchunks', filter: { fileId, idx }, limit: 1 }]
      })
      const c = firstBatch(cr)[0]
      if (!c) return out(404, { ok: false, error: 'no_chunk' })
      return out(200, { ok: true, data: { idx, data: decDm(c.data || '') } })
    }

    if (action === 'dmcheck') {
      const t = clean(body.token, 120)
      if (!t) return out(401, { ok: false, error: 'no_token' })
      const s = await findSession(t)
      if (!s) return out(401, { ok: false, error: 'session_expired' })
      const r = await api('/commands', {
        commands: [{ find: 'dms', filter: { toUid: s.uid, readAt: 0, gone: { $ne: true } }, sort: { createdAt: -1 }, limit: 20 }]
      })
      const rows = firstBatch(r)
      return out(200, {
        ok: true,
        data: {
          unread: rows.length,
          items: rows.slice(0, 3).map((d) => ({
            id: d._id,
            fromUid: d.fromUid,
            fromName: d.fromName || '',
            excerpt: decDm(d.content || '').slice(0, 60),
            createdAt: num(d.createdAt)
          }))
        }
      })
    }

    // ---------- 站内投稿箱 ----------
    // 读者用自己的博客账号投稿到 submissions，博主审核后用仓库令牌发布，读者不需要 GitHub。
    if (action === 'submitsend') {
      const t = clean(body.token, 120)
      if (!t) return out(401, { ok: false, error: 'no_token' })
      const s = await findSession(t)
      if (!s) return out(401, { ok: false, error: 'session_expired' })
      const me = await userById(s.uid)
      if (!me) return out(401, { ok: false, error: 'session_expired' })
      const blkMe = await blockedOrNull(me)
      if (blkMe) return out(403, { ok: false, error: 'blocked', reason: blkMe.reason })
      const title = clean(body.title, 120)
      const content = String(body.content || '').slice(0, 60000).trim()
      const intro = clean(body.intro, 200)
      if (!title) return out(400, { ok: false, error: 'missing_title' })
      if (content.length < 20) return out(400, { ok: false, error: 'too_short' })
      await ensureCollection('submissions')
      // 同一账号最多堆 5 篇待审，防止刷库
      const mine = await api('/commands', {
        commands: [{ find: 'submissions', filter: { uid: me._id, status: 'pending' }, limit: 10 }]
      })
      if (firstBatch(mine).length >= 5) return out(429, { ok: false, error: 'too_many_pending' })
      const now = Date.now()
      const r = await api('/collections/submissions/documents', {
        data: [{
          uid: me._id, name: me.name || '', email: me.email || '',
          title, intro, content,
          status: 'pending', reason: '', publishedPath: '',
          createdAt: now, reviewedAt: 0
        }]
      })
      const subId = (r.insertedIds || [])[0]
      // 通知博主：有新稿子进待审队列（App 首页胶囊与消息页都能看到）
      try {
        await ensureCollection('notices')
        const admins = await findUsers({ role: 'admin' }, 20)
        const rows = admins.filter((a) => a._id !== me._id).map((a) => ({
          uid: a._id,
          kind: 'submit',
          page: '/admin/',
          submissionId: subId,
          fromName: me.name || '',
          fromUid: me._id,
          excerpt: title,
          createdAt: now,
          read: false
        }))
        if (rows.length) await api('/collections/notices/documents', { data: rows })
      } catch (e) { /* 通知失败不影响投稿本身 */ }
      return out(200, { ok: true, data: { id: subId, createdAt: now } })
    }

    if (action === 'submitlist') {
      const t = clean(body.token, 120)
      if (!t) return out(401, { ok: false, error: 'no_token' })
      const s = await findSession(t)
      if (!s) return out(401, { ok: false, error: 'session_expired' })
      const me = await userById(s.uid)
      if (!me) return out(401, { ok: false, error: 'session_expired' })
      const admin = (me.role || 'user') === 'admin'
      const filter = admin ? {} : { uid: me._id }
      const r = await api('/commands', {
        commands: [{ find: 'submissions', filter, sort: { createdAt: -1 }, limit: 100 }]
      })
      const rows = firstBatch(r)
      return out(200, {
        ok: true,
        data: rows.map((d) => ({
          id: d._id,
          uid: d.uid,
          name: d.name || '',
          title: d.title || '',
          intro: d.intro || '',
          content: d.content || '',
          status: d.status || 'pending',
          reason: d.reason || '',
          publishedPath: d.publishedPath || '',
          kind: d.kind || 'post',
          text: d.text || '',
          images: Array.isArray(d.images) ? d.images : [],
          createdAt: num(d.createdAt),
          reviewedAt: num(d.reviewedAt)
        }))
      })
    }

    if (action === 'submitreview') {
      const caller = await resolveCaller(clean(body.token, 120))
      if (!caller.admin) return out(403, { ok: false, error: 'forbidden' })
      const id = clean(body.id, 60)
      if (!id) return out(400, { ok: false, error: 'missing_id' })
      const approve = body.approve === true
      const reason = clean(body.reason, 200)
      const publishedPath = clean(body.path, 200)
      const now = Date.now()
      // 说说没有站点路径，通过即上线
      const oneRow = firstBatch(await api('/commands', {
        commands: [{ find: 'submissions', filter: { _id: id }, limit: 1 }]
      }))[0] || {}
      const isMomentRow = (oneRow.kind || 'post') === 'moment'
      await api('/commands', {
        commands: [{
          update: 'submissions',
          updates: [{
            q: { _id: id },
            u: { $set: { status: approve ? 'published' : 'rejected', reason: approve ? '' : reason, publishedPath: approve && !isMomentRow ? publishedPath : '', reviewedAt: now } },
            multi: false
          }]
        }]
      })
      // 通知投稿者：通过或退回（退回写明原因）
      try {
        const targetUid = oneRow.uid
        if (targetUid) {
          await ensureCollection('notices')
          const label = oneRow.title || oneRow.text || '投稿'
          await api('/collections/notices/documents', {
            data: [{
              uid: targetUid,
              kind: 'review',
              page: '/admin/',
              submissionId: id,
              status: approve ? 'published' : 'rejected',
              fromName: '博主',
              fromUid: '',
              excerpt: approve ? label : (label + (reason ? ' · ' + reason : '')),
              createdAt: now,
              read: false
            }]
          })
        }
      } catch (e) { /* 通知失败不影响审核 */ }
      return out(200, { ok: true, status: approve ? 'published' : 'rejected' })
    }

    if (action === 'submitdelete') {
      const t = clean(body.token, 120)
      if (!t) return out(401, { ok: false, error: 'no_token' })
      const s = await findSession(t)
      if (!s) return out(401, { ok: false, error: 'session_expired' })
      const me = await userById(s.uid)
      if (!me) return out(401, { ok: false, error: 'session_expired' })
      const id = clean(body.id, 60)
      if (!id) return out(400, { ok: false, error: 'missing_id' })
      const r = await api('/commands', { commands: [{ find: 'submissions', filter: { _id: id }, limit: 1 }] })
      const row = firstBatch(r)[0]
      if (!row) return out(404, { ok: false, error: 'missing' })
      const admin = (me.role || 'user') === 'admin'
      if (!admin && row.uid !== me._id) return out(403, { ok: false, error: 'forbidden' })
      await api('/commands', { commands: [{ delete: 'submissions', deletes: [{ q: { _id: id }, limit: 1 }] }] })
      return out(200, { ok: true })
    }



    /* 说说配图：登录用户把图片切片传上来，返回一个公开可访问的地址 */
    if (action === 'momentimgbegin') {
      const t = clean(body.token, 120)
      if (!t) return out(401, { ok: false, error: 'no_token' })
      const s = await findSession(t)
      if (!s) return out(401, { ok: false, error: 'session_expired' })
      const mime = clean(body.mime, 40) || 'image/jpeg'
      if (mime.indexOf('image/') !== 0) return out(400, { ok: false, error: 'bad_mime' })
      const size = num(body.size)
      if (size <= 0 || size > 8 * 1024 * 1024) return out(413, { ok: false, error: 'too_large' })
      const mineCount = firstBatch(await api('/commands', {
        commands: [{ find: 'momentimgs', filter: { uid: s.uid }, limit: 60 }]
      })).filter((x) => Date.now() - num(x.createdAt) < 86400000)
      if (mineCount.length >= 30) return out(429, { ok: false, error: 'too_many_images' })
      await ensureCollection('momentimgs')
      const r = await api('/collections/momentimgs/documents', {
        data: [{ uid: s.uid, mime, size, total: 0, createdAt: Date.now() }]
      })
      return out(200, { ok: true, data: { fileId: (r.insertedIds || [])[0] || '' } })
    }

    if (action === 'momentimgchunk') {
      const t = clean(body.token, 120)
      if (!t) return out(401, { ok: false, error: 'no_token' })
      const s = await findSession(t)
      if (!s) return out(401, { ok: false, error: 'session_expired' })
      const fileId = clean(body.fileId, 60)
      const idx = num(body.idx)
      const chunk = String(body.data || '')
      if (!fileId || idx < 0) return out(400, { ok: false, error: 'bad_chunk' })
      if (!chunk || chunk.length > 600000) return out(413, { ok: false, error: 'chunk_too_large' })
      const fr = firstBatch(await api('/commands', { commands: [{ find: 'momentimgs', filter: { _id: fileId }, limit: 1 }] }))[0]
      if (!fr || fr.uid !== s.uid) return out(403, { ok: false, error: 'forbidden' })
      await ensureCollection('momentchunks')
      await api('/collections/momentchunks/documents', {
        data: [{ fileId, idx, data: chunk, createdAt: Date.now() }]
      })
      await api('/commands', {
        commands: [{ update: 'momentimgs', updates: [{ q: { _id: fileId }, u: { $set: { total: Math.max(num(fr.total), idx + 1) } }, multi: false }] }]
      })
      return out(200, { ok: true, data: { idx } })
    }

    // 公开读图：/comments?action=momentimg&id=xxx 直接吐二进制，带一年缓存
    if (action === 'momentimg') {
      const id = clean(body.id, 60)
      if (!id) return out(400, { ok: false, error: 'missing_id' })
      const meta = firstBatch(await api('/commands', { commands: [{ find: 'momentimgs', filter: { _id: id }, limit: 1 }] }))[0]
      if (!meta) return out(404, { ok: false, error: 'no_image' })
      const total = num(meta.total)
      if (total <= 0) return out(404, { ok: false, error: 'no_image' })
      const rows = firstBatch(await api('/commands', {
        commands: [{ find: 'momentchunks', filter: { fileId: id }, sort: { idx: 1 }, limit: 200 }]
      }))
      const merged = rows.map((x) => String(x.data || '')).join('')
      if (!merged) return out(404, { ok: false, error: 'no_image' })
      const bin = atob(merged)
      const bytes = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
      return { raw: bytes, mime: meta.mime || 'image/jpeg' }
    }

    /* ================= 说说（动态）：和文章投稿同一张表、同一条审核流 ================= */
    if (action === 'momentadd') {
      const t = clean(body.token, 120)
      if (!t) return out(401, { ok: false, error: 'no_token' })
      const s = await findSession(t)
      if (!s) return out(401, { ok: false, error: 'session_expired' })
      const me = await userById(s.uid)
      if (!me) return out(401, { ok: false, error: 'session_expired' })
      const blk = await blockedOrNull(me)
      if (blk) return out(403, { ok: false, error: 'blocked', reason: blk.reason })
      const text = String(body.text || '').slice(0, 2000).trim()
      if (text.length < 2) return out(400, { ok: false, error: 'too_short' })
      if (text.length > 800) return out(400, { ok: false, error: 'too_long' })
      let images = []
      if (Array.isArray(body.imageIds) && body.imageIds.length) {
        // 客户端先走 momentimgbegin/chunk 传图，这里只收图 id
        images = body.imageIds.map((x) => clean(String(x || ''), 60)).filter(Boolean).slice(0, 4)
          .map((fid) => SUPABASE_URL + '/functions/v1/comments?action=momentimg&id=' + fid)
      } else if (Array.isArray(body.images)) {
        images = body.images.map((u) => clean(String(u || ''), 300))
          .filter((u) => /^https:\/\//i.test(u) || u.indexOf('/images/') === 0)
          .slice(0, 4)
      }
      await ensureCollection('submissions')
      const mine = await api('/commands', {
        commands: [{ find: 'submissions', filter: { uid: me._id, status: 'pending' }, limit: 10 }]
      })
      if (firstBatch(mine).length >= 5) return out(429, { ok: false, error: 'too_many_pending' })
      const now = Date.now()
      const r = await api('/collections/submissions/documents', {
        data: [{
          kind: 'moment', uid: me._id, name: me.name || '', avatar: me.avatar || '',
          email: me.email || '', text, images,
          status: 'pending', reason: '', publishedPath: '', createdAt: now, reviewedAt: 0
        }]
      })
      return out(200, { ok: true, data: { id: (r.insertedIds || [])[0], createdAt: now, status: 'pending' } })
    }

    /* ---- 说说互动：点赞、收藏、评论（App 与网页共用） ---- */
    if (action === 'momlike' || action === 'momfav') {
      const t = clean(body.token, 120)
      if (!t) return out(401, { ok: false, error: 'no_token' })
      const s = await findSession(t)
      if (!s) return out(401, { ok: false, error: 'session_expired' })
      const me = await userById(s.uid)
      if (!me) return out(401, { ok: false, error: 'session_expired' })
      const mid = clean(body.id, 60)
      if (!mid) return out(400, { ok: false, error: 'missing_id' })
      const kind = action === 'momlike' ? 'like' : 'fav'
      const target = firstBatch(await api('/commands', {
        commands: [{ find: 'submissions', filter: { _id: mid }, limit: 1 }]
      }))[0]
      if (!target) return out(404, { ok: false, error: 'no_moment' })
      await ensureCollection('mreact')
      const mine = firstBatch(await api('/commands', {
        commands: [{ find: 'mreact', filter: { mid, uid: me._id, kind }, limit: 1 }]
      }))
      const on = body.on !== false
      if (on && !mine.length) {
        await api('/collections/mreact/documents', {
          data: [{ mid, uid: me._id, kind, createdAt: Date.now() }]
        })
        // 通知作者：赞和收藏都进通知栈
        if (target.uid && target.uid !== me._id) {
          try {
            await ensureCollection('notices')
            await api('/collections/notices/documents', {
              data: [{
                uid: target.uid,
                kind: kind === 'like' ? 'like' : 'fav',
                page: '/moments/',
                mid,
                fromName: me.name || '',
                fromUid: me._id,
                excerpt: String(target.text || '').slice(0, 40),
                createdAt: Date.now(),
                read: false
              }]
            })
          } catch (e) { /* 通知失败不影响点赞 */ }
        }
      } else if (!on && mine.length) {
        await api('/commands', {
          commands: [{ delete: 'mreact', deletes: [{ q: { mid, uid: me._id, kind }, limit: 1 }] }]
        })
      }
      const all = firstBatch(await api('/commands', {
        commands: [{ find: 'mreact', filter: { mid, kind }, limit: 500 }]
      }))
      return out(200, { ok: true, data: { on, count: all.length } })
    }

    if (action === 'momcomments') {
      const mid = clean(body.id, 60)
      if (!mid) return out(400, { ok: false, error: 'missing_id' })
      await ensureCollection('momcomments')
      const rows = firstBatch(await api('/commands', {
        commands: [{ find: 'momcomments', filter: { mid }, sort: { createdAt: 1 }, limit: 200 }]
      }))
      return out(200, {
        ok: true,
        data: {
          items: rows.map((c) => ({
            id: c._id, uid: c.uid || '', name: c.name || '读者', avatar: c.avatar || '',
            text: c.text || '', role: c.role || 'user', createdAt: num(c.createdAt)
          }))
        }
      })
    }

    if (action === 'momcommentadd') {
      const t = clean(body.token, 120)
      if (!t) return out(401, { ok: false, error: 'no_token' })
      const s = await findSession(t)
      if (!s) return out(401, { ok: false, error: 'session_expired' })
      const me = await userById(s.uid)
      if (!me) return out(401, { ok: false, error: 'session_expired' })
      const blkC = await blockedOrNull(me)
      if (blkC) return out(403, { ok: false, error: 'blocked', reason: blkC.reason })
      const mid = clean(body.id, 60)
      if (!mid) return out(400, { ok: false, error: 'missing_id' })
      const text = String(body.text || '').slice(0, 500).trim()
      if (!text) return out(400, { ok: false, error: 'missing_text' })
      const target = firstBatch(await api('/commands', {
        commands: [{ find: 'submissions', filter: { _id: mid }, limit: 1 }]
      }))[0]
      if (!target) return out(404, { ok: false, error: 'no_moment' })
      await ensureCollection('momcomments')
      const now = Date.now()
      const r = await api('/collections/momcomments/documents', {
        data: [{
          mid, uid: me._id, name: me.name || '', avatar: me.avatar || '',
          role: me.role || 'user', text, createdAt: now
        }]
      })
      // 通知说说作者
      if (target.uid && target.uid !== me._id) {
        try {
          await ensureCollection('notices')
          await api('/collections/notices/documents', {
            data: [{
              uid: target.uid,
              kind: 'momcomment',
              page: '/moments/',
              mid,
              fromName: me.name || '',
              fromUid: me._id,
              excerpt: text.slice(0, 60),
              createdAt: now,
              read: false
            }]
          })
        } catch (e) { /* 通知失败不影响评论 */ }
      }
      return out(200, {
        ok: true,
        data: {
          id: (r.insertedIds || [])[0], mid, uid: me._id, name: me.name || '',
          avatar: me.avatar || '', role: me.role || 'user', text, createdAt: now
        }
      })
    }

    /* ---- 转发：存进 forwards 集合，条目本身就是一条完整的转发卡片 ---- */
    if (action === 'momforward') {
      const t = clean(body.token, 120)
      if (!t) return out(401, { ok: false, error: 'no_token' })
      const s = await findSession(t)
      if (!s) return out(401, { ok: false, error: 'session_expired' })
      const me = await userById(s.uid)
      if (!me) return out(401, { ok: false, error: 'session_expired' })
      const blkF = await blockedOrNull(me)
      if (blkF) return out(403, { ok: false, error: 'blocked', reason: blkF.reason })
      const id = clean(body.id, 60)
      if (!id) return out(400, { ok: false, error: 'missing_id' })
      const target = firstBatch(await api('/commands', {
        commands: [{ find: 'submissions', filter: { _id: id }, limit: 1 }]
      }))[0]
      if (!target) return out(404, { ok: false, error: 'no_moment' })
      const text = String(body.text || '').slice(0, 500).trim()
      const vis = body.vis === 'private' ? 'private' : 'public'
      await ensureCollection('forwards')
      const now = Date.now()
      const src = {
        uid: target.uid || '', name: target.name || '', text: target.text || '',
        images: Array.isArray(target.images) ? target.images : [], createdAt: num(target.createdAt)
      }
      const r = await api('/collections/forwards/documents', {
        data: [{
          mid: id, src, uid: me._id, name: me.name || '', avatar: me.avatar || '',
          text, vis, createdAt: now
        }]
      })
      if (target.uid && target.uid !== me._id) {
        try {
          await ensureCollection('notices')
          await api('/collections/notices/documents', {
            data: [{
              uid: target.uid, kind: 'forward', page: '/moments/', mid: id,
              fromName: me.name || '', fromUid: me._id,
              excerpt: text || String(target.text || '').slice(0, 40),
              createdAt: now, read: false
            }]
          })
        } catch (e) { /* 通知失败不影响转发 */ }
      }
      return out(200, { ok: true, data: { id: (r.insertedIds || [])[0], mid: id, createdAt: now } })
    }

    if (action === 'fwddel') {
      const t = clean(body.token, 120)
      if (!t) return out(401, { ok: false, error: 'no_token' })
      const callerFd = await resolveCaller(t)
      if (!callerFd.user && !callerFd.admin) return out(401, { ok: false, error: 'session_expired' })
      const id = clean(body.id, 60)
      if (!id) return out(400, { ok: false, error: 'missing_id' })
      const row = firstBatch(await api('/commands', {
        commands: [{ find: 'forwards', filter: { _id: id }, limit: 1 }]
      }))[0]
      if (!row) return out(404, { ok: false, error: 'missing' })
      if (!callerFd.admin && row.uid !== (callerFd.user && callerFd.user._id)) return out(403, { ok: false, error: 'forbidden' })
      await api('/commands', {
        commands: [{ delete: 'forwards', deletes: [{ q: { _id: id }, limit: 1 }] }]
      })
      return out(200, { ok: true })
    }

    /* ================= 语音通话：信令 + 音频中继 =================
      没有独立的 WebRTC 服务器，也没有推送通道：信令和语音块全放这套免费后端，
      主叫和被叫各自轮询。通话记录在 calls，音频块在 callchunks，过期的自己清掉。 */

    async function callDocById(id) {
      const r = await api('/commands', { commands: [{ find: 'calls', filter: { _id: id }, limit: 1 }] })
      return firstBatch(r)[0] || null
    }

    function callPublic(c) {
      return {
        id: c._id, from: c.from, to: c.to,
        fromName: c.fromName || '', fromAvatar: c.fromAvatar || '',
        state: c.state || 'ringing', offer: c.offer || '', answer: c.answer || '',
        iceF: Array.isArray(c.iceF) ? c.iceF : [],
        iceT: Array.isArray(c.iceT) ? c.iceT : [],
        createdAt: num(c.createdAt), answeredAt: num(c.answeredAt), endedAt: num(c.endedAt)
      }
    }

    async function setCall(id, patch) {
      await api('/commands', {
        commands: [{ update: 'calls', updates: [{ q: { _id: id }, u: { $set: patch }, multi: false }] }]
      })
    }

    if (action === 'callstart') {
      const t = clean(body.token, 120)
      const s = t ? await findSession(t) : null
      if (!s) return out(401, { ok: false, error: 'session_expired' })
      const me = await userById(s.uid)
      if (!me) return out(401, { ok: false, error: 'session_expired' })
      const blkMe = await blockedOrNull(me)
      if (blkMe) return out(403, { ok: false, error: 'blocked' })
      const peer = await userById(clean(body.to, 60))
      if (!peer) return out(404, { ok: false, error: 'no_user' })
      if (peer._id === me._id) return out(400, { ok: false, error: 'self' })
      const blkPeer = await blockedOrNull(peer)
      if (blkPeer) return out(403, { ok: false, error: 'peer_blocked' })
      // 只有互关好友能打通
      const f1 = firstBatch(await api('/commands', {
        commands: [{ find: 'follows', filter: { a: me._id, b: peer._id }, limit: 1 }]
      })).length > 0
      const f2 = firstBatch(await api('/commands', {
        commands: [{ find: 'follows', filter: { a: peer._id, b: me._id }, limit: 1 }]
      })).length > 0
      if (!f1 || !f2) return out(403, { ok: false, error: 'not_friend', message: '你们还没互相关注，先关注对方、对方回关后才能语音通话' })
      await ensureCollection('calls')
      const now = Date.now()
      // 一分钟内还响着的那通就沿用，别一键点出好几通幽灵电话
      const recent = firstBatch(await api('/commands', {
        commands: [{ find: 'calls', filter: { from: me._id, to: peer._id, state: 'ringing' }, sort: { createdAt: -1 }, limit: 1 }]
      }))[0]
      if (recent && now - num(recent.createdAt) < 60000) return out(200, { ok: true, data: { id: recent._id } })
      const r = await api('/collections/calls/documents', {
        data: [{
          from: me._id, to: peer._id, fromName: me.name || '', fromAvatar: me.avatar || '',
          state: 'ringing', offer: '', answer: '', iceF: [], iceT: [],
          createdAt: now, answeredAt: 0, endedAt: 0
        }]
      })
      // 顺手把两人更早的僵尸响铃标掉，省得来电看守一直查
      await api('/commands', {
        commands: [{ update: 'calls', updates: [{ q: { state: 'ringing', createdAt: { $lt: now - 120000 } }, u: { $set: { state: 'missed', endedAt: now } }, multi: true }] }]
      }).catch(() => {})
      return out(200, { ok: true, data: { id: (r.insertedIds || [])[0] } })
    }

    if (action === 'callstate') {
      const t = clean(body.token, 120)
      const s = t ? await findSession(t) : null
      if (!s) return out(401, { ok: false, error: 'session_expired' })
      const c = await callDocById(clean(body.id, 60))
      if (!c) return out(404, { ok: false, error: 'missing' })
      if (c.from !== s.uid && c.to !== s.uid && !s.admin) return out(403, { ok: false, error: 'forbidden' })
      return out(200, { ok: true, data: callPublic(c) })
    }

    /** 有没有人在打给我：只认 60 秒内还在响的。 */
    if (action === 'callincoming') {
      const t = clean(body.token, 120)
      const s = t ? await findSession(t) : null
      if (!s) return out(401, { ok: false, error: 'session_expired' })
      const now = Date.now()
      const rows = firstBatch(await api('/commands', {
        commands: [{ find: 'calls', filter: { to: s.uid, state: 'ringing', createdAt: { $gt: now - 60000 } }, sort: { createdAt: -1 }, limit: 1 }]
      }))
      const c = rows[0]
      if (!c) return out(200, { ok: true, data: null })
      const caller = await userById(c.from)
      if (caller) {
        c.fromName = c.fromName || caller.name || ''
        c.fromAvatar = c.fromAvatar || caller.avatar || ''
      }
      return out(200, { ok: true, data: callPublic(c) })
    }

    if (action === 'calloffer') {
      const t = clean(body.token, 120)
      const s = t ? await findSession(t) : null
      if (!s) return out(401, { ok: false, error: 'session_expired' })
      const id = clean(body.id, 60)
      const c = await callDocById(id)
      if (!c) return out(404, { ok: false, error: 'missing' })
      if (c.from !== s.uid) return out(403, { ok: false, error: 'forbidden' })
      await setCall(id, { offer: String(body.offer || '').slice(0, 20000) })
      return out(200, { ok: true })
    }

    if (action === 'callanswer') {
      const t = clean(body.token, 120)
      const s = t ? await findSession(t) : null
      if (!s) return out(401, { ok: false, error: 'session_expired' })
      const id = clean(body.id, 60)
      const c = await callDocById(id)
      if (!c) return out(404, { ok: false, error: 'missing' })
      if (c.to !== s.uid) return out(403, { ok: false, error: 'forbidden' })
      await setCall(id, {
        answer: String(body.answer || '').slice(0, 20000),
        state: 'answered', answeredAt: Date.now()
      })
      return out(200, { ok: true })
    }

    if (action === 'callice') {
      const t = clean(body.token, 120)
      const s = t ? await findSession(t) : null
      if (!s) return out(401, { ok: false, error: 'session_expired' })
      const id = clean(body.id, 60)
      const c = await callDocById(id)
      if (!c) return out(404, { ok: false, error: 'missing' })
      if (c.from !== s.uid && c.to !== s.uid) return out(403, { ok: false, error: 'forbidden' })
      const key = body.side === 'to' ? 'iceT' : 'iceF'
      const list = Array.isArray(c[key]) ? c[key].slice(0, 60) : []
      const cand = String(body.cand || '').slice(0, 2000)
      if (cand) list.push({ m: clean(body.mid, 20) || '0', i: num(body.idx), c: cand })
      await setCall(id, { [key]: list })
      return out(200, { ok: true })
    }

    if (action === 'callend' || action === 'calldecline') {
      const t = clean(body.token, 120)
      const s = t ? await findSession(t) : null
      if (!s) return out(401, { ok: false, error: 'session_expired' })
      const id = clean(body.id, 60)
      const c = await callDocById(id)
      if (!c) return out(404, { ok: false, error: 'missing' })
      if (c.from !== s.uid && c.to !== s.uid && !s.admin) return out(403, { ok: false, error: 'forbidden' })
      if (['ended', 'declined', 'missed'].indexOf(String(c.state)) >= 0) return out(200, { ok: true })
      const answered = num(c.answeredAt) > 0
      const state = action === 'calldecline' ? 'declined' : (answered ? 'ended' : 'missed')
      await setCall(id, { state, endedAt: Date.now() })
      return out(200, { ok: true })
    }

    /** 上行一块语音：一个块一条文档，8000Hz μ-law 大约 320ms 一块。 */
    if (action === 'callaudio') {
      const t = clean(body.token, 120)
      const s = t ? await findSession(t) : null
      if (!s) return out(401, { ok: false, error: 'session_expired' })
      const id = clean(body.id, 60)
      const c = await callDocById(id)
      if (!c) return out(404, { ok: false, error: 'missing' })
      if (c.from !== s.uid && c.to !== s.uid) return out(403, { ok: false, error: 'forbidden' })
      if (String(c.state) !== 'answered') return out(409, { ok: false, error: 'not_answered' })
      const d = String(body.d || '')
      if (!d || d.length > 200000) return out(413, { ok: false, error: 'too_large' })
      await ensureCollection('callchunks')
      await api('/collections/callchunks/documents', {
        data: [{ callId: id, fromUid: s.uid, seq: num(body.seq), d, createdAt: Date.now() }]
      })
      // 顺手清掉两分钟前的块，别让免费额度被历史语音撑爆
      if (Math.random() < 0.05) {
        api('/commands', {
          commands: [{ delete: 'callchunks', deletes: [{ q: { callId: id, createdAt: { $lt: Date.now() - 120000 } }, limit: 200 }] }]
        }).catch(() => {})
      }
      return out(200, { ok: true })
    }

    /** 取对方刚说的：挂 5 秒长轮询，没新块就回空表，省得客户端一秒问几十次。 */
    if (action === 'callaudiofetch') {
      const t = clean(body.token, 120)
      const s = t ? await findSession(t) : null
      if (!s) return out(401, { ok: false, error: 'session_expired' })
      const id = clean(body.id, 60)
      const peer = clean(body.peer, 60)
      if (!id || !peer) return out(400, { ok: false, error: 'missing_id' })
      const c = await callDocById(id)
      if (!c) return out(404, { ok: false, error: 'missing' })
      if (c.from !== s.uid && c.to !== s.uid) return out(403, { ok: false, error: 'forbidden' })
      const since = num(body.since)
      const deadline = Date.now() + 5000
      let items = []
      while (true) {
        items = firstBatch(await api('/commands', {
          commands: [{
            find: 'callchunks',
            filter: { callId: id, fromUid: peer, seq: { $gt: since } },
            sort: { seq: 1 },
            limit: 40
          }]
        }))
        if (items.length > 0) break
        if (String(c.state) !== 'answered') break
        if (Date.now() >= deadline) break
        await new Promise((r2) => setTimeout(r2, 200))
      }
      return out(200, {
        ok: true,
        data: { items: items.map((x) => ({ seq: num(x.seq), d: x.d || '' })) }
      })
    }

    if (action === 'momentlist') {
      const size = Math.min(30, Math.max(5, Number(body.size) || 20))
      const skip = Math.max(0, Number(body.skip) || 0)
      const r = await api('/commands', {
        commands: [{
          find: 'submissions',
          filter: { kind: 'moment', status: 'published' },
          sort: { createdAt: -1 },
          limit: 500
        }]
      })
      let fwRows = []
      try {
        fwRows = firstBatch(await api('/commands', {
          commands: [{ find: 'forwards', filter: { vis: 'public' }, sort: { createdAt: -1 }, limit: 300 }]
        })).map((x) => ({ ...x, __fwd: true }))
      } catch (e) { fwRows = [] }
      const rows = firstBatch(r).concat(fwRows)
        .sort((p1, p2) => num(p2.createdAt) - num(p1.createdAt))
      const page = rows.slice(skip, skip + size)
      const ids = page.map((m) => (m.__fwd ? (m.mid || m._id) : m._id)).filter(Boolean)
      const callerMl = body.token ? await resolveCaller(clean(body.token, 120)) : { admin: false, user: null }
      const meMl = callerMl.user
      // 头像角标要身份：说说本身只存了作者昵称，role 每次按 uid 回查用户表
      const roleMl = {}
      const whoMl = Array.from(new Set(page.map((m) => m.uid).filter(Boolean)))
      if (whoMl.length) {
        try {
          const ur = firstBatch(await api('/commands', {
            commands: [{ find: 'users', filter: { _id: { $in: whoMl.slice(0, 200) } }, limit: 200 }]
          }))
          ur.forEach((u) => { roleMl[u._id] = u.role || 'user' })
        } catch (e) { /* 查不到就当普通读者 */ }
      }
      const likeN = {}, favN = {}, cmtN = {}, myL = {}, myF = {}
      if (ids.length) {
        try {
          const lr = firstBatch(await api('/commands', {
            commands: [{ find: 'mreact', filter: { mid: { $in: ids } }, limit: 1000 }]
          }))
          lr.forEach((x) => {
            const k = x.kind || 'like'
            if (k === 'like') {
              likeN[x.mid] = (likeN[x.mid] || 0) + 1
              if (meMl && x.uid === meMl._id) myL[x.mid] = true
            } else {
              favN[x.mid] = (favN[x.mid] || 0) + 1
              if (meMl && x.uid === meMl._id) myF[x.mid] = true
            }
          })
          const cr = firstBatch(await api('/commands', {
            commands: [{ find: 'momcomments', filter: { mid: { $in: ids } }, limit: 1000 }]
          }))
          cr.forEach((x) => { cmtN[x.mid] = (cmtN[x.mid] || 0) + 1 })
        } catch (e) { /* 集合还没建就按 0 算 */ }
      }
      const items = page.map((m) => {
        const key = m.__fwd ? (m.mid || m._id) : m._id
        if (m.__fwd) {
          return {
            id: m._id, mid: key, kind: 'forward',
            text: m.text || '', images: [], src: m.src || null,
            uid: m.uid || '', name: m.name || '读者', avatar: m.avatar || '',
            role: roleMl[m.uid] || 'user',
            vis: m.vis || 'public', createdAt: num(m.createdAt),
            likeCount: likeN[key] || 0, favCount: favN[key] || 0, commentCount: cmtN[key] || 0,
            myLike: !!myL[key], myFav: !!myF[key]
          }
        }
        return {
          id: m._id, mid: m._id, kind: 'moment',
          text: m.text || '', images: Array.isArray(m.images) ? m.images : [],
          uid: m.uid || '', name: m.name || '读者', avatar: m.avatar || '',
          role: roleMl[m.uid] || 'user',
          createdAt: num(m.createdAt), likes: likeN[m._id] || 0,
          likeCount: likeN[m._id] || 0, favCount: favN[m._id] || 0, commentCount: cmtN[m._id] || 0,
          myLike: !!myL[m._id], myFav: !!myF[m._id]
        }
      })
      return out(200, { ok: true, data: { items, total: rows.length, hasMore: skip + size < rows.length } })
    }

    if (action === 'momentdel') {
      const t = clean(body.token, 120)
      if (!t) return out(401, { ok: false, error: 'no_token' })
      const callerM = await resolveCaller(t)
      if (!callerM.user && !callerM.admin) return out(401, { ok: false, error: 'session_expired' })
      const id = clean(body.id, 60)
      if (!id) return out(400, { ok: false, error: 'missing_id' })
      const one = await api('/commands', { commands: [{ find: 'submissions', filter: { _id: id }, limit: 1 }] })
      const row = firstBatch(one)[0]
      if (!row) return out(404, { ok: false, error: 'missing' })
      if (!callerM.admin && row.uid !== (callerM.user && callerM.user._id)) return out(403, { ok: false, error: 'forbidden' })
      await api('/commands', { commands: [{ delete: 'submissions', deletes: [{ q: { _id: id }, limit: 1 }] }] })
      return out(200, { ok: true })
    }

    /* ---- 关注关系：一人一条，id 就是 a_b，天然去重 ---- */
    if (action === 'follow') {
      const t = clean(body.token, 120)
      if (!t) return out(401, { ok: false, error: 'no_token' })
      const s = await findSession(t)
      if (!s) return out(401, { ok: false, error: 'session_expired' })
      const me = await userById(s.uid)
      if (!me) return out(401, { ok: false, error: 'session_expired' })
      const uid = clean(body.uid, 60)
      if (!uid) return out(400, { ok: false, error: 'missing_user' })
      if (uid === me._id) return out(400, { ok: false, error: 'self_follow' })
      const target = await userById(uid)
      if (!target) return out(404, { ok: false, error: 'missing_user' })
      await ensureCollection('follows')
      const rid = me._id + '_' + uid
      const on = body.on !== false
      const exist = firstBatch(await api('/commands', {
        commands: [{ find: 'follows', filter: { _id: rid }, limit: 1 }]
      }))
      if (on && !exist.length) {
        await api('/collections/follows/documents', {
          data: [{ _id: rid, a: me._id, b: uid, createdAt: Date.now() }]
        })
        try {
          await ensureCollection('notices')
          await api('/collections/notices/documents', {
            data: [{
              uid, kind: 'follow', page: '',
              fromName: me.name || '', fromUid: me._id,
              excerpt: '关注了你', createdAt: Date.now(), read: false
            }]
          })
        } catch (e) { /* 通知失败不影响关注 */ }
      } else if (!on && exist.length) {
        await api('/commands', {
          commands: [{ delete: 'follows', deletes: [{ q: { _id: rid }, limit: 1 }] }]
        })
      }
      // 回给前端双向状态，按钮一次到位
      const others = firstBatch(await api('/commands', {
        commands: [{ find: 'follows', filter: { a: uid, b: me._id }, limit: 1 }]
      }))
      return out(200, { ok: true, data: { on, followedBy: others.length > 0, mutual: on && others.length > 0 } })
    }

    if (action === 'followlist') {
      const kind = body.kind === 'followers' ? 'followers' : 'following'
      const callerFl = body.token ? await resolveCaller(clean(body.token, 120)) : { admin: false, user: null }
      let who = clean(body.uid, 60)
      if (!who && callerFl.user) who = callerFl.user._id
      if (!who) return out(400, { ok: false, error: 'missing_user' })
      const filter = kind === 'followers' ? { b: who } : { a: who }
      let rel = []
      try {
        rel = firstBatch(await api('/commands', {
          commands: [{ find: 'follows', filter, sort: { createdAt: -1 }, limit: 300 }]
        }))
      } catch (e) { rel = [] }
      const ids = rel.map((x) => (kind === 'followers' ? x.a : x.b)).filter(Boolean)
      const users = []
      for (const id of ids.slice(0, 120)) {
        const u = await userById(id)
        if (u) users.push(u)
      }
      const meId = callerFl.user && callerFl.user._id
      let mine = [], theirs = []
      if (meId && users.length) {
        try {
          mine = firstBatch(await api('/commands', {
            commands: [{ find: 'follows', filter: { a: meId }, limit: 1000 }]
          })).map((x) => x.b)
          theirs = firstBatch(await api('/commands', {
            commands: [{ find: 'follows', filter: { b: meId }, limit: 1000 }]
          })).map((x) => x.a)
        } catch (e) { }
      }
      const items = users.map((u) => {
        const following = mine.indexOf(u._id) >= 0
        const followedBy = theirs.indexOf(u._id) >= 0
        return {
          uid: u._id, name: u.name || '读者', avatar: u.avatar || '',
          role: u.role || 'user', bio: u.bio || u.sign || '',
          createdAt: num(u.createdAt), self: meId === u._id,
          following, followedBy, mutual: following && followedBy
        }
      })
      return out(200, { ok: true, data: { kind, items } })
    }

    /* 个人主页：某个读者自己发过的文章（投稿已上线）和说说 */
    if (action === 'userpage') {
      const uid = clean(body.uid, 60)
      const name = clean(body.name, 40)
      if (!uid && !name) return out(400, { ok: false, error: 'missing_user' })
      let user = null
      if (uid) user = await userById(uid)
      if (!user && name) {
        const us = await findUsers({ name }, 1)
        user = us[0] || null
      }
      if (!user) return out(404, { ok: false, error: 'missing_user' })
      const r = await api('/commands', {
        commands: [{ find: 'submissions', filter: { uid: user._id, status: 'published' }, sort: { createdAt: -1 }, limit: 300 }]
      })
      const rows = firstBatch(r)
      const isMoment = (x) => (x.kind || 'post') === 'moment'
      const posts = rows.filter((x) => !isMoment(x)).map((x) => ({
        id: x._id, title: x.title || '', intro: x.intro || '',
        path: x.publishedPath || '', createdAt: num(x.createdAt)
      }))
      const moments = rows.filter(isMoment).map((x) => ({
        id: x._id, mid: x._id, kind: 'moment', text: x.text || '',
        images: Array.isArray(x.images) ? x.images : [],
        uid: x.uid || '', name: x.name || '', avatar: x.avatar || '',
        createdAt: num(x.createdAt), likes: num(x.likes)
      }))
      // 转发过 / 点赞过 / 收藏过 / 评论过的说说，都归到这个人主页的对应栏目
      const snapOf = (m) => ({
        id: m._id, mid: m.mid || m._id, kind: m.kind || 'moment',
        text: m.text || '', images: Array.isArray(m.images) ? m.images : [],
        uid: m.uid || '', name: m.name || '', avatar: m.avatar || '',
        createdAt: num(m.createdAt), likes: num(m.likes),
        src: m.src || null
      })
      const findMoments = async (ids) => {
        if (!ids.length) return []
        try {
          const rr = firstBatch(await api('/commands', {
            commands: [{ find: 'submissions', filter: { _id: { $in: ids.slice(0, 40) } }, limit: 40 }]
          }))
          const order = {}
          ids.forEach((x, i) => { order[x] = i })
          return rr.filter((x) => x && !(x.status && x.status !== 'published'))
            .sort((p1, p2) => (order[p1._id] || 0) - (order[p2._id] || 0))
            .map(snapOf)
        } catch (e) { return [] }
      }
      let forwardIds = [], likeIds = [], favIds = [], myComments = []
      try {
        forwardIds = []
        likeIds = firstBatch(await api('/commands', {
          commands: [{ find: 'mreact', filter: { uid: user._id, kind: 'like' }, sort: { createdAt: -1 }, limit: 30 }]
        })).map((x) => x.mid).filter(Boolean)
        favIds = firstBatch(await api('/commands', {
          commands: [{ find: 'mreact', filter: { uid: user._id, kind: 'fav' }, sort: { createdAt: -1 }, limit: 30 }]
        })).map((x) => x.mid).filter(Boolean)
        myComments = firstBatch(await api('/commands', {
          commands: [{ find: 'momcomments', filter: { uid: user._id }, sort: { createdAt: -1 }, limit: 30 }]
        }))
      } catch (e) { }
      let forwards = []
      try {
        forwards = firstBatch(await api('/commands', {
          commands: [{ find: 'forwards', filter: { uid: user._id }, sort: { createdAt: -1 }, limit: 30 }]
        })).map(snapOf)
      } catch (e) { forwards = [] }
      const likes = await findMoments(likeIds)
      const favs = await findMoments(favIds)
      // 头像角标：这几栏的作者身份统一回查一次用户表，别让编辑的星掉成普通人
      try {
        const whoUp = Array.from(new Set([]
          .concat(moments.map((x) => x.uid), forwards.map((x) => x.uid),
            likes.map((x) => x.uid), favs.map((x) => x.uid))
          .filter(Boolean)))
        const rmap = {}
        if (whoUp.length) {
          const ur = firstBatch(await api('/commands', {
            commands: [{ find: 'users', filter: { _id: { $in: whoUp.slice(0, 200) } }, limit: 200 }]
          }))
          ur.forEach((u) => { rmap[u._id] = u.role || 'user' })
        }
        const fixRole = (arr) => arr.forEach((x) => {
          x.role = rmap[x.uid] || (x.uid === user._id ? (user.role || 'user') : 'user')
        })
        fixRole(moments); fixRole(forwards); fixRole(likes); fixRole(favs)
      } catch (e) {
        [moments, forwards, likes, favs].forEach((arr) => arr.forEach((x) => {
          if (!x.role) x.role = x.uid === user._id ? (user.role || 'user') : 'user'
        }))
      }
      // 关注数 / 粉丝数：只数还存在的账号，删号留下的僵尸关注不算人头
      let followCount = 0, fansCount = 0
      try {
        const aliveCount = async (kind) => {
          const fl = firstBatch(await api('/commands', {
            commands: [{
              find: 'follows',
              filter: kind === 'followers' ? { b: user._id } : { a: user._id },
              limit: 500
            }]
          }))
          const ids = Array.from(new Set(fl.map((x) => (kind === 'followers' ? x.a : x.b)).filter(Boolean)))
          if (!ids.length) return 0
          const us = firstBatch(await api('/commands', {
            commands: [{ find: 'users', filter: { _id: { $in: ids.slice(0, 500) } }, limit: 500 }]
          }))
          return us.length
        }
        followCount = await aliveCount('following')
        fansCount = await aliveCount('followers')
      } catch (e) { /* 计数失败不影响主页 */ }
      // 评论栏要带上「被评的那条说说说了什么」
      const onIds = myComments.map((c) => c.mid).filter(Boolean)
      let onMap = {}
      if (onIds.length) {
        try {
          const rr = firstBatch(await api('/commands', {
            commands: [{ find: 'submissions', filter: { _id: { $in: onIds.slice(0, 40) } }, limit: 40 }]
          }))
          rr.forEach((x) => { onMap[x._id] = x })
        } catch (e) { }
      }
      const comments = myComments.map((c) => ({
        id: c._id, uid: c.uid || '', name: c.name || '读者', avatar: c.avatar || '',
        text: c.text || '', role: c.role || 'user', createdAt: num(c.createdAt),
        onText: (onMap[c.mid] && onMap[c.mid].text) || '', onName: (onMap[c.mid] && onMap[c.mid].name) || ''
      }))
      // 关注关系 + 隐私开关（App 个人主页头部和四个栏目开关都读这里）
      const callerUp = body.token ? await resolveCaller(clean(body.token, 120)) : { admin: false, user: null }
      const meUp = callerUp.user
      let following = false, followedBy = false
      if (meUp && meUp._id !== user._id) {
        try {
          following = firstBatch(await api('/commands', {
            commands: [{ find: 'follows', filter: { _id: meUp._id + '_' + user._id }, limit: 1 }]
          })).length > 0
          followedBy = firstBatch(await api('/commands', {
            commands: [{ find: 'follows', filter: { _id: user._id + '_' + meUp._id }, limit: 1 }]
          })).length > 0
        } catch (e) { }
      }
      const pv = user.privacy || {}
      return out(200, {
        ok: true,
        data: {
          user: {
            uid: user._id, name: user.name || '读者', avatar: user.avatar || '',
            bio: user.bio || user.sign || '', city: user.city || '',
            createdAt: num(user.createdAt), role: user.role || 'user',
            self: !!(meUp && meUp._id === user._id),
            isMe: !!(meUp && meUp._id === user._id),
            following, followedBy,
            mutual: following && followedBy,
            followCount, fansCount,
            privacy: {
              showForwards: pv.showForwards !== false,
              showLikes: pv.showLikes !== false,
              showFavs: pv.showFavs !== false,
              showComments: pv.showComments !== false
            }
          },
          posts, moments, forwards, likes, favs, comments
        }
      })
    }

    if (action === 'pin') {
      const callerPin = await resolveCaller(clean(body.token, 120))
      if (!callerPin.admin) return out(403, { ok: false, error: 'forbidden' })
      const id = clean(body.id, 60)
      if (!id) return out(400, { ok: false, error: 'missing_id' })
      const pinned = !!body.pinned
      await api('/commands', {
        commands: [{ update: 'comments', updates: [{ q: { _id: id }, u: { $set: { pinned } }, multi: false }] }]
      })
      return out(200, { ok: true, pinned })
    }

    if (action === 'delete') {
      const callerDel = await resolveCaller(clean(body.token, 120))
      const id = clean(body.id, 60)
      if (!id) return out(400, { ok: false, error: 'missing_id' })
      // 博主能删任何一条；普通读者只能删自己发的那条
      if (!callerDel.admin) {
        if (!callerDel.user) return out(403, { ok: false, error: 'forbidden' })
        let own = null
        try {
          const fr = await api('/commands', { commands: [{ find: 'comments', filter: { _id: id }, limit: 1 }] })
          own = firstBatch(fr)[0] || null
        } catch (e) { own = null }
        if (!own || String(own.uid || '') !== String(callerDel.user._id)) {
          return out(403, { ok: false, error: 'forbidden' })
        }
      }
      await api('/commands', {
        commands: [{ delete: 'comments', deletes: [{ q: { _id: id }, limit: 1 }] }]
      })
      // 评论删了，指向它的消息也没有意义：直接标成已读，列表里就不再有悬空提醒
      try {
        await api('/commands', {
          commands: [{ update: 'notices', updates: [{ q: { commentId: id }, u: { $set: { read: true, gone: true } }, multi: true }] }]
        })
      } catch (e) { /* notices 表可能不存在 */ }
      return out(200, { ok: true })
    }

    // ---------- 账号体系 ----------
    if (action === 'register') {
      const name = clean(body.name, 20)
      const email = clean(body.email, 80).toLowerCase()
      const password = String(body.password || '')
      if (name.length < 2) return out(400, { ok: false, error: 'bad_name' })
      if (!isEmail(email)) return out(400, { ok: false, error: 'bad_email' })
      if (password.length < 6 || password.length > 64) return out(400, { ok: false, error: 'bad_password' })
      if (body.hp) return out(200, { ok: true, data: null })

      await ensureCollection('users')
      await ensureCollection('sessions')

      const dup = await findUsers({ $or: [{ email }, { nameLower: name.toLowerCase() }] }, 1)
      if (dup.length) {
        const sameEmail = String(dup[0].email || '').toLowerCase() === email
        return out(409, { ok: false, error: sameEmail ? 'email_taken' : 'name_taken' })
      }

      const now = Date.now()
      const salt = crypto.randomBytes(8).toString('hex')
      const src = cleanSource(body)
      const doc = {
        name,
        nameLower: name.toLowerCase(),
        email,
        pass: hashPass(password, salt),
        createdAt: now,
        role: 'user',
        avatar: '',
        bio: '',
        regIp: src.clientIp || '',
        regCity: src.ipCity || '',
        regRegion: src.ipRegion || '',
        regCountry: src.ipCountry || '',
        regUa: src.ua || '',
        regTz: src.tz || '',
        regClient: src.client || '',
        lastLoginAt: now,
        lastIp: src.clientIp || '',
        lastCity: src.ipCity || '',
        lastRegion: src.ipRegion || '',
        lastCountry: src.ipCountry || '',
        lastUa: src.ua || '',
        lastTz: src.tz || '',
        lastClient: src.client || ''
      }
      let uid = ''
      try {
        const r = await api('/collections/users/documents', { data: [doc] })
        uid = (r.insertedIds || [])[0] || ''
      } catch (e) {
        // 并发注册同名/同邮箱时兜底
        return out(409, { ok: false, error: 'taken' })
      }
      const token = await createSession(uid)
      return out(200, { ok: true, data: { token, user: pubUser(Object.assign({ _id: uid }, doc)) } })
    }

    if (action === 'login') {
      const account = clean(body.account, 80).toLowerCase()
      const password = String(body.password || '')
      if (!account || !password) return out(400, { ok: false, error: 'missing_fields' })
      const users = await findUsers({ $or: [{ email: account }, { nameLower: account }] }, 1)
      const u = users[0]
      if (!u || !verifyPass(password, u.pass)) return out(401, { ok: false, error: 'bad_credentials' })
      const blk = await blockedOrNull(u)
      if (blk) return out(403, { ok: false, error: 'blocked', reason: blk.reason })
      const token = await createSession(u._id)
      const lsrc = cleanSource(body)
      try {
        await api('/commands', {
          commands: [{
            update: 'users',
            updates: [{
              q: { _id: u._id },
              u: {
                $set: {
                  lastLoginAt: Date.now(),
                  lastIp: lsrc.clientIp || '',
                  lastCity: lsrc.ipCity || '',
                  lastRegion: lsrc.ipRegion || '',
                  lastCountry: lsrc.ipCountry || '',
                  lastUa: lsrc.ua || '',
                  lastTz: lsrc.tz || '',
                  lastClient: lsrc.client || ''
                }
              },
              multi: false
            }]
          }]
        })
      } catch (e) { /* 登录记录失败不影响登录 */ }
      return out(200, { ok: true, data: { token, user: pubUser(u) } })
    }

    if (action === 'me') {
      const token = clean(body.token, 80)
      if (!token) return out(401, { ok: false, error: 'no_token' })
      const s = await findSession(token)
      if (!s) return out(401, { ok: false, error: 'session_expired' })
      const u = await userById(s.uid)
      if (!u) return out(401, { ok: false, error: 'session_expired' })
      return out(200, { ok: true, data: { user: selfUser(u) } })
    }

    if (action === 'profile') {
      const token = clean(body.token, 80)
      if (!token) return out(401, { ok: false, error: 'no_token' })
      const s = await findSession(token)
      if (!s) return out(401, { ok: false, error: 'session_expired' })
      const u = await userById(s.uid)
      if (!u) return out(401, { ok: false, error: 'session_expired' })

      const patch = {}
      if (typeof body.name === 'string') {
        const name = clean(body.name, 20)
        if (name.length < 2) return out(400, { ok: false, error: 'bad_name' })
        if (name !== u.name) {
          const dup = await findUsers({ nameLower: name.toLowerCase() }, 2)
          const other = dup.find((x) => String(x._id) !== String(u._id))
          if (other) return out(409, { ok: false, error: 'name_taken' })
          patch.name = name
          patch.nameLower = name.toLowerCase()
        }
      }
      if (typeof body.bio === 'string') patch.bio = clean(body.bio, 200)
      if (typeof body.avatar === 'string') {
        const avatar = String(body.avatar || '').trim()
        if (avatar && !/^data:image\//.test(avatar) && !/^https?:\/\//.test(avatar)) {
          return out(400, { ok: false, error: 'bad_avatar' })
        }
        if (avatar.length > 160000) return out(413, { ok: false, error: 'avatar_too_large' })
        patch.avatar = avatar
      }
      if (!Object.keys(patch).length) return out(200, { ok: true, data: { user: selfUser(u) } })
      patch.profileAt = Date.now()
      await api('/commands', {
        commands: [{ update: 'users', updates: [{ q: { _id: u._id }, u: { $set: patch }, multi: false }] }]
      })
      const fresh = await userById(u._id)
      return out(200, { ok: true, data: { user: selfUser(fresh) } })
    }

    if (action === 'logout') {
      const token = clean(body.token, 80)
      if (token) {
        try {
          await api('/commands', {
            commands: [{ delete: 'sessions', deletes: [{ q: { _id: token }, limit: 1 }] }]
          })
        } catch (e) { /* ignore */ }
      }
      return out(200, { ok: true })
    }

    if (action === 'password') {
      const token = clean(body.token, 80)
      const oldPass = String(body.oldPassword || '')
      const newPass = String(body.newPassword || '')
      if (!token) return out(401, { ok: false, error: 'no_token' })
      if (newPass.length < 6 || newPass.length > 64) return out(400, { ok: false, error: 'bad_password' })
      const s = await findSession(token)
      if (!s) return out(401, { ok: false, error: 'session_expired' })
      const u = await userById(s.uid)
      if (!u) return out(401, { ok: false, error: 'session_expired' })
      if (!verifyPass(oldPass, u.pass)) return out(403, { ok: false, error: 'bad_old_password' })
      const salt = crypto.randomBytes(8).toString('hex')
      await api('/commands', {
        commands: [{ update: 'users', updates: [{ q: { _id: u._id }, u: { $set: { pass: hashPass(newPass, salt) } }, multi: false }] }]
      })
      return out(200, { ok: true })
    }

    // ---------- 拉黑与删号（仅博主） ----------
    if (action === 'block') {
      const caller = await resolveCaller(clean(body.token, 120))
      if (!caller.admin) return out(403, { ok: false, error: 'forbidden' })
      const uid = clean(body.uid, 60)
      if (!uid) return out(400, { ok: false, error: 'missing_uid' })
      const u = await userById(uid)
      if (!u) return out(404, { ok: false, error: 'no_user' })
      if ((u.role || 'user') === 'admin') return out(403, { ok: false, error: 'cannot_block_admin' })
      await ensureCollection('blocks')
      const on = body.on !== false
      const email = String(u.email || '').toLowerCase()
      // blocks 里同一人多条历史也只保留一条有效记录：存在就改标记，不存在才插
      let existing = null
      try {
        const er = await api('/commands', {
          commands: [{ find: 'blocks', filter: { $or: [{ uid }, { email }] }, limit: 1 }]
        })
        existing = firstBatch(er)[0] || null
      } catch (e) { existing = null }
      const reason = clean(body.reason, 100)
      const now = Date.now()
      if (existing) {
        await api('/commands', {
          commands: [{
            update: 'blocks',
            updates: [{
              q: { _id: existing._id },
              u: { $set: { active: on, reason: on ? reason : '', at: now, uid, email } },
              multi: false
            }]
          }]
        })
      } else if (on) {
        await api('/collections/blocks/documents', {
          data: [{ uid, name: u.name || '', email, reason, at: now, active: true, by: (caller.user && caller.user.name) || '博主' }]
        })
      }
      if (on) {
        // 拉黑即踢下线
        try {
          await api('/commands', { commands: [{ delete: 'sessions', deletes: [{ q: { uid }, limit: 100 }] }] })
        } catch (e) { /* 忽略 */ }
      }
      return out(200, { ok: true, data: { uid, blocked: on } })
    }

    if (action === 'blocklist') {
      const caller = await resolveCaller(clean(body.token, 120))
      if (!caller.admin) return out(403, { ok: false, error: 'forbidden' })
      let rows = []
      try {
        const r = await api('/commands', { commands: [{ find: 'blocks', filter: { active: { $ne: false } }, sort: { at: -1 }, limit: 200 }] })
        rows = firstBatch(r)
      } catch (e) { rows = [] }
      return out(200, {
        ok: true,
        data: rows.map((b) => ({ uid: b.uid || '', name: b.name || '', email: b.email || '', reason: b.reason || '', at: num(b.at) }))
      })
    }

    // 单条私信软删除（博主专用）：数据库连接不支持 delete 命令，改打 gone 标记
    if (action === 'dmhide') {
      const callerH = await resolveCaller(clean(body.token, 120))
      if (!callerH.admin) return out(403, { ok: false, error: 'forbidden' })
      const ids = Array.isArray(body.ids) ? body.ids.map((x) => clean(x, 60)).filter(Boolean) : []
      if (!ids.length) return out(400, { ok: false, error: 'missing_id' })
      await api('/commands', {
        commands: [{ update: 'dms', updates: [{ q: { _id: { $in: ids } }, u: { $set: { gone: true } }, multi: true }] }]
      })
      return out(200, { ok: true, data: { hidden: ids.length } })
    }

    // 清掉与某个人的整段私信（博主专用）。
    // 注意：这个数据库连接的 delete 命令会 500（DATABASE_REQUEST_FAILED），
    // 所以这里是软删除——给消息打 gone 标记，各处查询过滤掉。
    if (action === 'dmwipe') {
      const callerW = await resolveCaller(clean(body.token, 120))
      if (!callerW.admin) return out(403, { ok: false, error: 'forbidden' })
      const peerUid = clean(body.uid, 60)
      if (!peerUid) return out(400, { ok: false, error: 'missing_uid' })
      const notes = []
      const pairs = [
        { fromUid: callerW.uid, toUid: peerUid },
        { fromUid: peerUid, toUid: callerW.uid }
      ]
      for (const q of pairs) {
        try {
          await api('/commands', {
            commands: [{ update: 'dms', updates: [{ q, u: { $set: { gone: true } }, multi: true }] }]
          })
          notes.push('ok')
        } catch (e) {
          notes.push('err:' + (e && e.message ? e.message : 'x'))
        }
      }
      return out(200, { ok: true, data: { notes } })
    }

    // ---------------- 群组：多人会话 ----------------
    if (action === 'groupcreate') {
      const t = clean(body.token, 120)
      const s0 = await findSession(t)
      if (!s0) return out(401, { ok: false, error: 'session_expired' })
      const me = await userById(s0.uid)
      if (!me) return out(401, { ok: false, error: 'session_expired' })
      const name = clean(body.name, 24) || (me.name || '我') + '的群'
      const raw = Array.isArray(body.uids) ? body.uids : []
      const uids = []
      for (const u of raw.slice(0, GROUP_MAX_MEMBERS - 1)) {
        const id = clean(String(u), 60)
        if (id && id !== me._id && uids.indexOf(id) < 0) uids.push(id)
      }
      const valid = []
      for (const id of uids) {
        const u = await userById(id)
        if (u) valid.push({ uid: id, name: u.name || '' })
      }
      const now = Date.now()
      const gidr = await api('/commands', {
        commands: [{
          insert: 'groups',
          documents: [{
            name, ownerUid: me._id, avatar: '',
            members: [me._id].concat(valid.map((x) => x.uid)),
            createdAt: now, updatedAt: now, lastAt: now
          }]
        }]
      })
      const gidOut = ((((gidr.list || [])[0] || [])[0] || {}).cursor || {}).insertedIds?.[0] || ''
      if (!gidOut) return out(500, { ok: false, error: 'create_failed' })
      const seats = [{ gid: gidOut, uid: me._id, name: me.name || '', joinedAt: now, lastRead: now, muted: false }]
      valid.forEach((x) => seats.push({ gid: gidOut, uid: x.uid, name: x.name, joinedAt: now, lastRead: 0, muted: false }))
      await api('/commands', { commands: [{ insert: 'groupusers', documents: seats }] })
      await api('/commands', {
        commands: [{
          insert: 'groupmsgs',
          documents: [{
            gid: gidOut, fromUid: me._id, fromName: me.name || '',
            content: encDm('[:sys:] ' + (me.name || '群主') + ' 建了群「' + name + '」'), enc: true,
            kind: 'sys', createdAt: now
          }]
        }]
      })
      return out(200, { ok: true, data: { gid: gidOut, name } })
    }

    if (action === 'grouplist') {
      const t = clean(body.token, 120)
      const s0 = await findSession(t)
      if (!s0) return out(401, { ok: false, error: 'session_expired' })
      const me = s0.uid
      const mine = await api('/commands', {
        commands: [{ find: 'groupusers', filter: { uid: me, gone: { $ne: true } }, limit: 200 }]
      })
      const seats = firstBatch(mine)
      if (!seats.length) return out(200, { ok: true, data: { items: [], unread: 0 } })
      const gids = seats.map((x) => x.gid).filter(Boolean)
      const gr = await api('/commands', {
        commands: [{ find: 'groups', filter: { _id: { $in: gids } }, limit: 200 }]
      })
      const groups = {}
      firstBatch(gr).forEach((g) => { groups[g._id] = g })
      const msgs = await api('/commands', {
        commands: [{ find: 'groupmsgs', filter: { gid: { $in: gids } }, sort: { createdAt: -1 }, limit: 400 }]
      })
      const last = {}
      const unread = {}
      firstBatch(msgs).forEach((m) => {
        if (!last[m.gid]) last[m.gid] = m
        const seat = seats.find((x) => x.gid === m.gid)
        const since = seat ? num(seat.lastRead) : 0
        if (m.fromUid !== me && num(m.createdAt) > since && (m.kind || 'text') !== 'sys') {
          unread[m.gid] = (unread[m.gid] || 0) + 1
        }
      })
      const items = gids.filter((gid) => groups[gid]).map((gid) => {
        const g = groups[gid]
        const lm = last[gid]
        const lmText = lm ? decDm(lm.content || '').replace(/^\[:sys:\]\s*/, '') : ''
        const lmSys = !!lm && (lm.kind || 'text') === 'sys'
        return {
          gid,
          name: g.name || '群聊',
          avatar: g.avatar || '',
          memberCount: (g.members || []).length,
          isOwner: (g.ownerUid || '') === me,
          last: lmText,
          lastFrom: lmSys ? '' : (lm.fromName || ''),
          lastKind: lm ? (lm.kind || 'text') : 'text',
          at: lm ? num(lm.createdAt) : num(g.createdAt),
          unread: unread[gid] || 0
        }
      })
      items.sort((a, b) => b.at - a.at)
      const total = items.reduce((n, x) => n + x.unread, 0)
      return out(200, { ok: true, data: { items, unread: total } })
    }

    if (action === 'groupthread') {
      const t = clean(body.token, 120)
      const s0 = await findSession(t)
      if (!s0) return out(401, { ok: false, error: 'session_expired' })
      const me = s0.uid
      const gid = clean(body.gid, 60)
      if (!gid) return out(400, { ok: false, error: 'missing_gid' })
      const g = await groupOf(gid)
      if (!g) return out(404, { ok: false, error: 'no_group' })
      const seat = await groupSeat(gid, me)
      if (!seat) return out(403, { ok: false, error: 'not_member' })
      const r = await api('/commands', {
        commands: [{ find: 'groupmsgs', filter: { gid }, sort: { createdAt: -1 }, limit: 200 }]
      })
      const rows = firstBatch(r).reverse()
      const now = Date.now()
      try {
        await api('/commands', {
          commands: [{ update: 'groupusers', updates: [{ q: { gid, uid: me }, u: { $set: { lastRead: now } }, multi: true }] }]
        })
      } catch (e) { /* 已读位置写失败不影响读 */ }
      const info = await groupPublic(gid, g, me, null)
      return out(200, {
        ok: true,
        data: {
          group: info,
          items: rows.map((m) => ({
            id: m._id,
            mine: m.fromUid === me,
            fromUid: m.fromUid || '',
            fromName: m.fromName || '',
            content: decDm(m.content || ''),
            createdAt: num(m.createdAt),
            kind: m.kind || 'text',
            fileId: m.fileId || '',
            fileName: m.fileName || '',
            fileSize: num(m.fileSize),
            lat: num(m.locLat),
            lng: num(m.locLng),
            place: m.locName || ''
          }))
        }
      })
    }

    if (action === 'groupsend') {
      const t = clean(body.token, 120)
      const s0 = await findSession(t)
      if (!s0) return out(401, { ok: false, error: 'session_expired' })
      const me = await userById(s0.uid)
      if (!me) return out(401, { ok: false, error: 'session_expired' })
      const blkMe = await blockedOrNull(me)
      if (blkMe) return out(403, { ok: false, error: 'blocked', reason: blkMe.reason })
      const gid = clean(body.gid, 60)
      if (!gid) return out(400, { ok: false, error: 'missing_gid' })
      const g = await groupOf(gid)
      if (!g) return out(404, { ok: false, error: 'no_group' })
      const seat = await groupSeat(gid, me._id)
      if (!seat) return out(403, { ok: false, error: 'not_member' })
      const kind = ['image', 'file', 'location', 'voice'].indexOf(String(body.kind || '')) >= 0 ? String(body.kind) : 'text'
      const content = clean(body.content, 1000)
      let fileName = clean(body.fileName, 120)
      let fileSize = num(body.fileSize)
      let dataUrl = ''
      const preFileId = clean(body.fileId, 60)
      if (kind === 'image' || kind === 'file' || kind === 'voice') {
        if (preFileId) {
          const pf = await api('/commands', { commands: [{ find: 'dmfiles', filter: { _id: preFileId }, limit: 1 }] })
          const pd = firstBatch(pf)[0]
          if (!pd || pd.fromUid !== me._id) return out(404, { ok: false, error: 'no_file' })
          fileName = pd.name || fileName
          fileSize = num(pd.size) || fileSize
        } else {
          const raw = String(body.data || '')
          if (!raw || raw.length > 900000) return out(413, { ok: false, error: 'file_too_large' })
          if (!/^data:[a-zA-Z0-9.+\/-]+;base64,/.test(raw)) return out(400, { ok: false, error: 'bad_file' })
          dataUrl = raw
        }
      }
      if (kind === 'text' && !content) return out(400, { ok: false, error: 'missing_content' })
      if (kind === 'location' && !content) return out(400, { ok: false, error: 'missing_content' })
      const now = Date.now()
      let fileId = preFileId || ''
      if (dataUrl) {
        const fr = await api('/collections/dmfiles/documents', {
          data: [{ fromUid: me._id, toUid: gid, name: fileName, size: fileSize, data: encDm(dataUrl), createdAt: now }]
        })
        fileId = (fr.insertedIds || [])[0] || ''
      }
      const label = kind === 'image' ? '[图片]' : kind === 'voice' ? '[语音]'
        : kind === 'file' ? ('[文件] ' + (fileName || '')) : content
      const doc = {
        gid, fromUid: me._id, fromName: me.name || '',
        content: encDm(label), enc: true, kind, createdAt: now
      }
      if (fileId) { doc.fileId = fileId; doc.fileName = fileName; doc.fileSize = fileSize }
      if (kind === 'location') {
        doc.locLat = num(body.lat); doc.locLng = num(body.lng); doc.locName = clean(body.place, 120)
      }
      const r = await api('/commands', { commands: [{ insert: 'groupmsgs', documents: [doc] }] })
      try {
        await api('/commands', {
          commands: [{ update: 'groups', updates: [{ q: { _id: gid }, u: { $set: { lastAt: now, updatedAt: now } }, multi: false }] }]
        })
      } catch (e) { /* 群时间戳更新失败不影响发送 */ }
      const id = ((r.list || [])[0] || [])[0] && ((r.list[0])[0].cursor || {}).insertedIds
      return out(200, { ok: true, data: { id: (id && id[0]) || '', createdAt: now } })
    }

    if (action === 'groupinfo') {
      const t = clean(body.token, 120)
      const s0 = await findSession(t)
      if (!s0) return out(401, { ok: false, error: 'session_expired' })
      const gid = clean(body.gid, 60)
      const g = await groupOf(gid)
      if (!g) return out(404, { ok: false, error: 'no_group' })
      const seat = await groupSeat(gid, s0.uid)
      if (!seat) return out(403, { ok: false, error: 'not_member' })
      return out(200, { ok: true, data: await groupPublic(gid, g, s0.uid, null) })
    }

    if (action === 'groupadd') {
      const t = clean(body.token, 120)
      const s0 = await findSession(t)
      if (!s0) return out(401, { ok: false, error: 'session_expired' })
      const gid = clean(body.gid, 60)
      const g = await groupOf(gid)
      if (!g) return out(404, { ok: false, error: 'no_group' })
      if ((g.ownerUid || '') !== s0.uid) return out(403, { ok: false, error: 'not_owner' })
      const members = g.members || []
      const raw = Array.isArray(body.uids) ? body.uids : []
      const added = []
      for (const u of raw) {
        if (members.length + added.length >= GROUP_MAX_MEMBERS) break
        const id = clean(String(u), 60)
        if (!id || members.indexOf(id) >= 0 || added.indexOf(id) >= 0) continue
        const uu = await userById(id)
        if (!uu) continue
        added.push(id)
        const seat = await groupSeat(gid, id)
        if (seat) {
          await api('/commands', {
            commands: [{ update: 'groupusers', updates: [{ q: { gid, uid: id }, u: { $set: { gone: false, lastRead: 0 } }, multi: true }] }]
          })
        } else {
          await api('/commands', {
            commands: [{ insert: 'groupusers', documents: [{ gid, uid: id, name: uu.name || '', joinedAt: Date.now(), lastRead: 0, muted: false }] }]
          })
        }
        await api('/commands', {
          commands: [{
            insert: 'groupmsgs',
            documents: [{
              gid, fromUid: s0.uid, fromName: '', kind: 'sys', createdAt: Date.now(),
              content: encDm('[:sys:] ' + (uu.name || '有人') + ' 加入了群聊'), enc: true
            }]
          }]
        })
      }
      if (added.length) {
        await api('/commands', {
          commands: [{ update: 'groups', updates: [{ q: { _id: gid }, u: { $set: { members: members.concat(added), updatedAt: Date.now() } }, multi: false }] }]
        })
      }
      return out(200, { ok: true, data: { added } })
    }

    if (action === 'groupkick') {
      const t = clean(body.token, 120)
      const s0 = await findSession(t)
      if (!s0) return out(401, { ok: false, error: 'session_expired' })
      const gid = clean(body.gid, 60)
      const g = await groupOf(gid)
      if (!g) return out(404, { ok: false, error: 'no_group' })
      if ((g.ownerUid || '') !== s0.uid) return out(403, { ok: false, error: 'not_owner' })
      const uid = clean(body.uid, 60)
      if (!uid || uid === s0.uid) return out(400, { ok: false, error: 'bad_uid' })
      await api('/commands', {
        commands: [{ update: 'groupusers', updates: [{ q: { gid, uid }, u: { $set: { gone: true } }, multi: true }] }]
      })
      const members = (g.members || []).filter((x) => x !== uid)
      await api('/commands', {
        commands: [{ update: 'groups', updates: [{ q: { _id: gid }, u: { $set: { members, updatedAt: Date.now() } }, multi: false }] }]
      })
      return out(200, { ok: true })
    }

    if (action === 'groupquit') {
      const t = clean(body.token, 120)
      const s0 = await findSession(t)
      if (!s0) return out(401, { ok: false, error: 'session_expired' })
      const gid = clean(body.gid, 60)
      const g = await groupOf(gid)
      if (!g) return out(404, { ok: false, error: 'no_group' })
      if ((g.ownerUid || '') === s0.uid) return out(403, { ok: false, error: 'owner_quit' })
      await api('/commands', {
        commands: [{ update: 'groupusers', updates: [{ q: { gid, uid: s0.uid }, u: { $set: { gone: true } }, multi: true }] }]
      })
      const members = (g.members || []).filter((x) => x !== s0.uid)
      await api('/commands', {
        commands: [{ update: 'groups', updates: [{ q: { _id: gid }, u: { $set: { members, updatedAt: Date.now() } }, multi: false }] }]
      })
      return out(200, { ok: true })
    }

    if (action === 'grouprename') {
      const t = clean(body.token, 120)
      const s0 = await findSession(t)
      if (!s0) return out(401, { ok: false, error: 'session_expired' })
      const gid = clean(body.gid, 60)
      const g = await groupOf(gid)
      if (!g) return out(404, { ok: false, error: 'no_group' })
      if ((g.ownerUid || '') !== s0.uid) return out(403, { ok: false, error: 'not_owner' })
      const name = clean(body.name, 24)
      if (!name) return out(400, { ok: false, error: 'missing_name' })
      await api('/commands', {
        commands: [{ update: 'groups', updates: [{ q: { _id: gid }, u: { $set: { name, updatedAt: Date.now() } }, multi: false }] }]
      })
      return out(200, { ok: true })
    }

    if (action === 'groupdel') {
      const t = clean(body.token, 120)
      const s0 = await findSession(t)
      if (!s0) return out(401, { ok: false, error: 'session_expired' })
      const gid = clean(body.gid, 60)
      const g = await groupOf(gid)
      if (!g) return out(404, { ok: false, error: 'no_group' })
      if ((g.ownerUid || '') !== s0.uid) return out(403, { ok: false, error: 'not_owner' })
      await api('/commands', { commands: [{ delete: 'groups', deletes: [{ q: { _id: gid }, multi: false }] }] })
      await api('/commands', { commands: [{ delete: 'groupusers', deletes: [{ q: { gid }, multi: true }] }] })
      await api('/commands', { commands: [{ delete: 'groupmsgs', deletes: [{ q: { gid }, multi: true }] }] })
      return out(200, { ok: true })
    }

    if (action === 'userdel') {
      const caller = await resolveCaller(clean(body.token, 120))
      if (!caller.admin) return out(403, { ok: false, error: 'forbidden' })
      const uid = clean(body.uid, 60)
      if (!uid) return out(400, { ok: false, error: 'missing_uid' })
      const u = await userById(uid)
      if (!u) return out(404, { ok: false, error: 'no_user' })
      if ((u.role || 'user') === 'admin') return out(403, { ok: false, error: 'cannot_delete_admin' })
      const email = String(u.email || '').toLowerCase()
      const jobs = [
        { delete: 'users', deletes: [{ q: { _id: uid }, limit: 1 }] },
        { delete: 'sessions', deletes: [{ q: { uid }, limit: 200 }] },
        { delete: 'comments', deletes: [{ q: { uid }, limit: 1000 }] },
        { delete: 'dms', deletes: [{ q: { fromUid: uid }, limit: 1000 }] },
        { delete: 'dms', deletes: [{ q: { toUid: uid }, limit: 1000 }] },
        { delete: 'dmfiles', deletes: [{ q: { fromUid: uid }, limit: 1000 }] },
        { delete: 'dmchunks', deletes: [{ q: { fromUid: uid }, limit: 1000 }] },
        { delete: 'submissions', deletes: [{ q: { uid }, limit: 200 }] },
        { delete: 'blocks', deletes: [{ q: { uid }, limit: 20 }] },
        { update: 'blocks', updates: [{ q: { uid }, u: { $set: { active: false } }, multi: true }] }
      ]
      for (const job of jobs) {
        try { await api('/commands', { commands: [job] }) } catch (e) { /* 表可能不存在 */ }
      }
      if (email) {
        try { await api('/commands', { commands: [{ delete: 'comments', deletes: [{ q: { email }, limit: 1000 }] }] }) } catch (e) { /* 忽略 */ }
      }
      return out(200, { ok: true, data: { uid, email } })
    }

    if (action === 'users') {
      const caller = await resolveCaller(clean(body.token, 120))
      if (!caller.admin) return out(403, { ok: false, error: 'forbidden' })
      // 注册用户 = 真正注册过（有密码）的账号；匿名的一律拆到 anon 里
      const allUsers = await findUsers({}, 200)
      const users = allUsers.filter((u) => !isAnonUser(u))
      let blockRows = []
      try {
        const br = await api('/commands', { commands: [{ find: 'blocks', filter: { active: { $ne: false } }, limit: 200 }] })
        blockRows = firstBatch(br)
      } catch (e) { blockRows = [] }
      const blockSet = {}
      blockRows.forEach((b) => { blockSet[String(b.uid || '')] = b })
      const cr = await api('/commands', {
        commands: [{ find: 'comments', filter: {}, limit: 1000 }]
      })
      const comments = firstBatch(cr)
      const byUid = {}
      const byEmail = {}
      comments.forEach((c) => {
        if (c.uid) byUid[c.uid] = (byUid[c.uid] || 0) + 1
        const e = String(c.email || '').toLowerCase()
        if (e) byEmail[e] = (byEmail[e] || 0) + 1
      })
      return out(200, {
        ok: true,
        data: users.map((u) => ({
          uid: u._id,
          name: u.name,
          email: u.email,
          role: u.role || 'user',
          createdAt: num(u.createdAt),
          lastLoginAt: num(u.lastLoginAt),
          comments: byUid[u._id] || byEmail[String(u.email || '').toLowerCase()] || 0,
          avatar: u.avatar || '',
          bio: u.bio || '',
          regIp: u.regIp || '',
          regCity: u.regCity || '',
          regRegion: u.regRegion || '',
          regCountry: u.regCountry || '',
          regClient: u.regClient || '',
          regTz: u.regTz || '',
          lastIp: u.lastIp || '',
          lastCity: u.lastCity || '',
          lastRegion: u.lastRegion || '',
          lastCountry: u.lastCountry || '',
          lastClient: u.lastClient || '',
          lastTz: u.lastTz || '',
          blocked: !!blockSet[String(u._id)],
          blockReason: (blockSet[String(u._id)] || {}).reason || ''
        })).sort((a, b) => (b.blocked ? 1 : 0) - (a.blocked ? 1 : 0) || b.comments - a.comments),
        anon: buildAnonRows(allUsers.filter(isAnonUser), comments, byUid, blockSet)
      })
    }

    // ---------- 友链：公开列表 / 博主加删 ----------
    if (action === 'friendlist') {
      var flist = []
      try {
        var fr = await api('/commands', { commands: [{ find: 'friends', filter: {}, sort: { createdAt: 1 }, limit: 200 }] })
        flist = firstBatch(fr)
      } catch (e) { flist = [] }
      return out(200, {
        ok: true,
        data: flist.map(function (f) {
          return {
            id: f._id,
            url: f.url || '',
            name: f.name || '',
            desc: f.desc || '',
            avatar: f.avatar || '',
            createdAt: num(f.createdAt)
          }
        })
      })
    }

    if (action === 'friendadd') {
      var fCaller = await resolveCaller(clean(body.token, 120))
      if (!fCaller.admin) return out(403, { ok: false, error: 'forbidden' })
      var fUrl = normUrl(body.url)
      if (!fUrl) return out(400, { ok: false, error: 'bad_url' })
      await ensureCollection('friends')
      var fDup = await api('/commands', { commands: [{ find: 'friends', filter: { url: fUrl }, limit: 1 }] })
      if (firstBatch(fDup).length) return out(409, { ok: false, error: 'exists' })
      var meta = { url: fUrl, name: '', desc: '', avatar: '' }
      try { meta = await fetchSiteMeta(fUrl) } catch (e) { meta.url = fUrl }
      var fName = clean(body.name, 30) || meta.name || fUrl.replace(/^https?:\/\//, '').replace(/\/$/, '')
      var fDesc = clean(body.desc, 80) || meta.desc || ''
      var fAv = clean(body.avatar, 500) || meta.avatar || ''
      var fDoc = {
        url: meta.url || fUrl,
        name: fName,
        desc: fDesc,
        avatar: fAv,
        createdAt: Date.now()
      }
      var fIns = await api('/collections/friends/documents', { data: [fDoc] })
      var fId = (fIns.insertedIds || [])[0] || ''
      return out(200, { ok: true, data: { id: fId, url: fDoc.url, name: fName, desc: fDesc, avatar: fAv } })
    }

    if (action === 'frienddel') {
      var dCaller = await resolveCaller(clean(body.token, 120))
      if (!dCaller.admin) return out(403, { ok: false, error: 'forbidden' })
      var fDelId = clean(body.id, 60)
      if (!fDelId) return out(400, { ok: false, error: 'missing_id' })
      await api('/commands', {
        commands: [{ delete: 'friends', deletes: [{ q: { _id: fDelId }, limit: 1 }] }]
      })
      return out(200, { ok: true })
    }

    /* ---------------- 浏览量：全站 + 每篇文章 ---------------- */
    if (action === 'view') {
      var vPath = normViewPath(body.path)
      if (!vPath) return out(400, { ok: false, error: 'missing_path' })
      await ensureCollection('views')
      var vOne = 0, vAll = 0
      try { vOne = await bumpView(vPath) } catch (e) { vOne = 0 }
      try { vAll = await bumpView('__all') } catch (e) { vAll = 0 }
      return out(200, { ok: true, data: { path: vPath, count: vOne, total: vAll } })
    }

    if (action === 'viewstat') {
      var vRows = []
      try {
        await ensureCollection('views')
        var vr = await api('/commands', { commands: [{ find: 'views', filter: {}, limit: 1000 }] })
        vRows = firstBatch(vr)
      } catch (e) { vRows = [] }
      var vTotal = 0
      var vPages = {}
      vRows.forEach(function (d) {
        if (d.path === '__all') vTotal = num(d.count)
        else vPages[d.path] = num(d.count)
      })
      if (!vTotal) vTotal = Object.keys(vPages).reduce(function (a, k) { return a + vPages[k] }, 0)
      return out(200, { ok: true, data: { total: vTotal, pages: vPages } })
    }

    if (action === 'stats') {
      const caller = await resolveCaller(clean(body.token, 120))
      if (!caller.admin) return out(403, { ok: false, error: 'forbidden' })
      const cr = await api('/commands', {
        commands: [{ find: 'comments', filter: {}, limit: 1000 }]
      })
      const rows = firstBatch(cr)
      const startOfDay = new Date()
      startOfDay.setHours(0, 0, 0, 0)
      const dayMs = startOfDay.getTime()
      const pages = {}
      const people = {}
      const cities = {}
      let today = 0
      let pinned = 0
      rows.forEach((c) => {
        pages[c.page] = (pages[c.page] || 0) + 1
        const who = c.uid || String(c.email || '').toLowerCase()
          || ('anon:' + String(c.name || '').trim().toLowerCase())
        if (who && who !== 'anon:') people[who] = 1
        if (num(c.createdAt) >= dayMs) today++
        if (c.pinned) pinned++
        if (c.ipCity) cities[c.ipCity] = (cities[c.ipCity] || 0) + 1
      })
      const top = (obj, n) => Object.keys(obj)
        .map((k) => ({ key: k, count: obj[k] }))
        .sort((a, b) => b.count - a.count)
        .slice(0, n || 5)
      const ur = await api('/commands', {
        commands: [{ find: 'users', filter: {}, limit: 500 }]
      })
      const users = firstBatch(ur)
      const realUsers = users.filter((u) => !isAnonUser(u))
      const anonPeople = {}
      rows.forEach((c) => {
        if (!c.anon || c.uid) return
        const k = String(c.name || '').trim().toLowerCase()
        if (k) anonPeople[k] = 1
      })
      return out(200, {
        ok: true,
        data: {
          total: rows.length,
          today,
          pinned,
          pages: Object.keys(pages).length,
          people: Object.keys(people).length,
          accounts: realUsers.length,
          anonPeople: Object.keys(anonPeople).length,
          admins: realUsers.filter((u) => (u.role || 'user') === 'admin').length,
          topPages: top(pages, 5),
          topCities: top(cities, 5)
        }
      })
    }

    // 站点活跃度：近 14 天每天的新增互动（评论、说说、说说评论、赞藏、转发、私信）
    if (action === 'activity') {
      const caller = await resolveCaller(clean(body.token, 120))
      if (!caller.admin) return out(403, { ok: false, error: 'forbidden' })
      const DAYS = 14
      const dayMs = 86400000
      // 一律按北京时间（UTC+8）切天：Deno 里 new Date() 是本机时区，不一定是 +8
      const TZ = 8 * 3600000
      const pad2 = (n) => (n < 10 ? '0' + n : String(n))
      const bj = (ms) => new Date(ms + TZ)
      const dayStart = (ms) => {
        const d = new Date(ms + TZ)
        d.setUTCHours(0, 0, 0, 0)
        return d.getTime() - TZ
      }
      const from = dayStart(Date.now()) - (DAYS - 1) * dayMs
      const keyOf = (t) => {
        const d = bj(t)
        return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate())
      }
      const series = []
      const at = {}
      for (let i = 0; i < DAYS; i++) {
        const t = from + i * dayMs
        const d = bj(t)
        const k = keyOf(t)
        at[k] = i
        series.push({ date: k, label: (d.getUTCMonth() + 1) + '/' + d.getUTCDate(), events: 0 })
      }
      const colls = ['comments', 'submissions', 'momcomments', 'mreact', 'forwards', 'dms']
      for (const coll of colls) {
        try {
          await ensureCollection(coll)
          const r = await api('/commands', {
            commands: [{ find: coll, filter: { createdAt: { $gte: from } }, sort: { createdAt: 1 }, limit: 5000 }]
          })
          firstBatch(r).forEach((d) => {
            const t = num(d.createdAt)
            if (!t || t < from) return
            const i = at[keyOf(t)]
            if (i === undefined) return
            series[i].events++
          })
        } catch (e) { /* 这个集合还没建或查询失败就跳过 */ }
      }
      const vals = series.map((p) => p.events)
      const total = vals.reduce((a, b) => a + b, 0)
      const limit = 2000
      const warn = 1500
      const today = vals[DAYS - 1] || 0
      return out(200, {
        ok: true,
        data: {
          days: series,
          today,
          peak: Math.max.apply(null, vals.concat([0])),
          avg: Math.round((total / DAYS) * 10) / 10,
          limit,
          warn,
          over: today >= limit,
          near: today >= warn,
          note: '评论、说说、说说评论、赞藏、转发、私信'
        }
      })
    }

    // 授予/收回管理权限：博主令牌或 admin 账号都行
    if (action === 'grant') {
      const caller = await resolveCaller(clean(body.token, 120))
      if (!caller.admin) return out(403, { ok: false, error: 'forbidden' })
      const email = clean(body.email, 80).toLowerCase()
      const role = body.role === 'admin' ? 'admin' : 'user'
      if (!email) return out(400, { ok: false, error: 'missing_email' })
      const users = await findUsers({ email }, 1)
      if (!users.length) return out(404, { ok: false, error: 'no_user' })
      await api('/commands', {
        commands: [{ update: 'users', updates: [{ q: { _id: users[0]._id }, u: { $set: { role } }, multi: false }] }]
      })
      return out(200, { ok: true, data: { email, role, name: users[0].name } })
    }

    return out(400, { ok: false, error: 'unknown_action' })
  } catch (e) {
    console.error(e)
    return out(500, { ok: false, error: 'server_error', message: String((e && e.message) || e) })
  }
}

// 探活：App 的后端仪表盘用它判断这套后端还在不在
const serve = async (req) => {
  // 204 不能带 body：传空字符串会让 Deno 直接抛错，浏览器预检就 500 了
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  let body = {}
  try { body = await req.json() } catch (e) { body = {} }
  if (!body || !body.action) {
    const sp = new URL(req.url).searchParams
    const q = sp.get('action')
    if (q) body.action = q
    if (q) {
      const idq = sp.get('id')
      if (idq) body.id = idq
    }
  }
  if (body.action === 'ping') {
    return new Response(JSON.stringify({ ok: true, pong: Date.now(), backend: 'supabase' }),
      { status: 200, headers: CORS })
  }
  if (!body || !Object.keys(body).length) {
    return new Response(JSON.stringify({ ok: true, backend: 'supabase' }), { status: 200, headers: CORS })
  }
  const r = await main(body)
  if (r && r.raw) {
    return new Response(r.raw, {
      status: 200,
      headers: {
        'Content-Type': r.mime || 'image/jpeg',
        'Cache-Control': 'public, max-age=31536000, immutable',
        'Access-Control-Allow-Origin': '*'
      }
    })
  }
  return new Response(r.body || '', { status: r.statusCode || 200, headers: CORS })
}

Deno.serve(serve)
