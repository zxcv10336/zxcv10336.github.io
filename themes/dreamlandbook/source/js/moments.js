/* 升卿 · 动态（说说）与个人主页
 * 两页共用一个脚本：/moments/ 是动态流 + 发布框，/user/?uid=xxx 是读者主页。
 * 说说是投稿的一种：提交后进审稿台，通过才出现在这里。
 */
(function () {
  'use strict'

  var API = 'https://tfbnqvhtevkaimsewnbt.supabase.co/functions/v1/comments'
  var TOKEN_KEY = 'sqc_user_token'
  var USER_KEY = 'sqc_user'
  var state = { token: '', user: null, skip: 0, total: 0, busy: false, moments: [], vis: 'public' }
  var files = []

  function el(id) { return document.getElementById(id) }
  function apiUrl() { return API + '?_t=' + Date.now() + Math.floor(Math.random() * 10000) }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    })
  }
  function post(body) {
    return fetch(apiUrl(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).then(function (r) { return r.json() })
  }
  function when(ts) {
    if (!ts) return ''
    var d = Math.floor((Date.now() - ts) / 1000)
    if (d < 60) return '刚刚'
    if (d < 3600) return Math.floor(d / 60) + ' 分钟前'
    if (d < 86400) return Math.floor(d / 3600) + ' 小时前'
    if (d < 2592000) return Math.floor(d / 86400) + ' 天前'
    return new Date(ts).toLocaleDateString('zh-CN')
  }
  function day(ts) {
    if (!ts) return ''
    var d = new Date(ts)
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2)
  }
  function avatar(name, url, size, role) {
    var cls = 'sqc-mom-av' + (size ? ' sqc-mom-av-lg' : '')
    var inner
    if (url && /^(https?:\/\/|data:image\/)/.test(url)) {
      inner = '<img class="' + cls + ' sqc-mom-av-img" src="' + esc(url) + '" alt="">'
    } else {
      var ch = (name || '读').trim().slice(0, 1) || '读'
      inner = '<span class="' + cls + '">' + esc(ch) + '</span>'
    }
    // 博主金★、编辑紫★：和 App 端同一套角标
    var badge = role === 'admin' ? ' is-admin' : (role === 'editor' ? ' is-editor' : '')
    if (!badge) return inner
    return '<span class="sqc-av-wrap' + badge + '">' + inner + '</span>'
  }
  function canManage() {
    return !!(state.user && (state.user.role === 'admin' || state.user.role === 'editor'))
  }
  function userLink(uid, name) {
    if (!uid) return '/moments/'
    return '/user/?uid=' + encodeURIComponent(uid) + '&name=' + encodeURIComponent(name || '')
  }

  /* ---------------- 登录态 ---------------- */
  function readAuth() {
    try {
      state.token = localStorage.getItem(TOKEN_KEY) || ''
      state.user = JSON.parse(localStorage.getItem(USER_KEY) || 'null')
    } catch (e) { state.token = ''; state.user = null }
  }

  /* ---------------- 动态流 ---------------- */
  function visLabel(v) {
    if (v === 'friends') return '仅好友'
    if (v === 'self') return '仅自己'
    return ''
  }
  function num(n) { return n > 0 ? ' ' + n : '' }
  function actsBar(m) {
    if (!m.mid) return ''
    return '<footer class="sqc-mom-acts">' +
      '<button type="button" data-act="like" data-mid="' + esc(m.mid) + '"' +
        (m.myLike ? ' class="is-on"' : '') + '>赞' + num(m.likeCount) + '</button>' +
      '<button type="button" data-act="cmt" data-mid="' + esc(m.mid) + '">评论' + num(m.commentCount) + '</button>' +
      '<button type="button" data-act="fav" data-mid="' + esc(m.mid) + '"' +
        (m.myFav ? ' class="is-on"' : '') + '>收藏' + num(m.favCount) + '</button>' +
      '<button type="button" data-act="share" data-mid="' + esc(m.mid) + '">转发' + num(m.forwardCount) + '</button>' +
      '</footer>'
  }

  /* 正文里的链接：转成可点的，首个链接再出一条长方形预览卡 */
  function linkify(html) {
    return html.replace(/(https?:\/\/[^\s<，。！？、）】」〉》]+)/g, function (all) {
      var tail = ''
      var m = all.match(/[.,;:!?)]+$/)
      if (m) { tail = m[0]; all = all.slice(0, -tail.length) }
      return '<a class="sqc-mom-link" href="' + all + '" target="_blank" rel="noopener">' + all + '</a>' + tail
    })
  }

  function hostOf(url) {
    try { return new URL(url).hostname.replace(/^www\./, '') } catch (e) { return url }
  }

  function pickLink(text) {
    if (!text) return null
    var m = text.match(/(https?:\/\/[^\s，。！？、）】」〉》]+)/)
    if (!m) return null
    var url = m[0].replace(/[.,;:!?)]+$/, '')
    if (url.length < 10) return null
    var head = text.slice(Math.max(0, m.index - 90), m.index)
    var t = head.match(/《([^》]{1,60})》/g)
    var title = t && t.length ? t[t.length - 1].replace(/[《》]/g, '') : hostOf(url)
    return { url: url, title: title, host: hostOf(url) }
  }

  function linkCard(text) {
    var lk = pickLink(text)
    if (!lk) return ''
    var own = lk.title && lk.title !== lk.host
    return '<a class="sqc-mom-linkcard" href="' + esc(lk.url) + '" data-lk="' + esc(lk.url) + '" target="_blank" rel="noopener">' +
      '<span class="lk-main">' +
        '<span class="lk-t">' + esc(lk.title) + '</span>' +
        '<span class="lk-h">' + esc(lk.host) + '</span>' +
        (own ? '' : '<span class="lk-d">正在读取页面信息…</span>') +
      '</span>' +
      '<span class="lk-go">打开 ›</span>' +
      '</a>'
  }

  /* ---------------- 链接卡：后端代抓标题 / 简介 / 缩略图 ---------------- */
  var LINK_CACHE_KEY = 'sqc_link_cache_v1'
  // 主后端若还是旧版（没 linkpreview），改走 CloudBase 这套，它 CORS 放开
  var LINK_API = 'https://blog-comments-d2gksh59ma1ca2251-1302066905.ap-shanghai.app.tcloudbase.com/comments'

  function linkPreview(url) {
    return post({ action: 'linkpreview', url: url }).then(function (res) {
      if (res && res.ok) return res
      return fetch(LINK_API + '?_t=' + Date.now() + Math.floor(Math.random() * 1000), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'linkpreview', url: url })
      }).then(function (r) { return r.json() })
    }).catch(function () { return null })
  }

  function linkCache() {
    try { return JSON.parse(localStorage.getItem(LINK_CACHE_KEY) || '{}') } catch (e) { return {} }
  }

  function linkCachePut(url, meta) {
    try {
      var c = linkCache()
      c[url] = { title: meta.title, desc: meta.desc, image: meta.image, host: meta.host, at: Date.now() }
      var keys = Object.keys(c)
      if (keys.length > 150) for (var i = 0; i < keys.length - 150; i++) delete c[keys[i]]
      localStorage.setItem(LINK_CACHE_KEY, JSON.stringify(c))
    } catch (e) { /* 隐私模式写不进就只能每次现抓 */ }
  }

  function sameSite(url) {
    try { return new URL(url, location.href).host === location.host } catch (e) { return false }
  }

  // 站内文章同源，浏览器自己就能读到 og 信息，不用后端
  function localMeta(url) {
    return fetch(url, { credentials: 'omit' }).then(function (r) {
      if (!r.ok) throw new Error('bad')
      return r.text()
    }).then(function (html) {
      var doc = new DOMParser().parseFromString(html, 'text/html')
      function pick(sel) {
        var n = doc.querySelector(sel)
        return n ? (n.getAttribute('content') || '') : ''
      }
      var title = pick('meta[property="og:title"]') || pick('meta[name="twitter:title"]')
      if (!title) {
        var tt = doc.querySelector('title')
        title = tt ? tt.textContent : ''
      }
      var desc = pick('meta[property="og:description"]') || pick('meta[name="description"]') || pick('meta[name="twitter:description"]')
      var img = pick('meta[property="og:image"]') || pick('meta[name="twitter:image"]')
      if (img) {
        try { img = new URL(img, url).toString() } catch (e) { img = '' }
      }
      return {
        title: String(title || '').trim().slice(0, 80),
        desc: String(desc || '').trim().slice(0, 140),
        image: img,
        host: hostOf(url)
      }
    })
  }

  // 抓不到任何信息时，至少把对方的小图标放到域名旁边
  function paintFavicon(a, url) {
    if (!a || a.querySelector('.lk-fav')) return
    var h = a.querySelector('.lk-h')
    if (!h) return
    var origin = ''
    try { origin = new URL(url, location.href).origin } catch (e) { return }
    var img = document.createElement('img')
    img.className = 'lk-fav'
    img.alt = ''
    img.loading = 'lazy'
    img.referrerPolicy = 'no-referrer'
    img.onerror = function () { if (img.parentNode) img.parentNode.removeChild(img) }
    img.src = origin + '/favicon.ico'
    h.insertBefore(img, h.firstChild)
  }

  function paintLink(a, meta) {
    if (!a || !meta) return
    var t = a.querySelector('.lk-t')
    var h = a.querySelector('.lk-h')
    if (t && meta.title) t.textContent = meta.title
    if (h && meta.host) h.textContent = meta.host
    var d = a.querySelector('.lk-d')
    if (meta.desc) {
      if (!d) {
        d = document.createElement('span')
        d.className = 'lk-d'
        ;(a.querySelector('.lk-main') || a).appendChild(d)
      }
      if (d.textContent !== meta.desc) d.textContent = meta.desc
    } else if (d) {
      d.parentNode.removeChild(d)
    }
    if (meta.image) {
      var box = a.querySelector('.lk-thumb')
      if (!box) {
        box = document.createElement('span')
        box.className = 'lk-thumb'
        var img = document.createElement('img')
        img.alt = ''
        img.loading = 'lazy'
        img.referrerPolicy = 'no-referrer'
        img.onerror = function () { if (box && box.parentNode) box.parentNode.removeChild(box) }
        box.appendChild(img)
        var go = a.querySelector('.lk-go')
        a.insertBefore(box, go || null)
      }
      var im = box.querySelector('img')
      if (im && im.getAttribute('src') !== meta.image) im.src = meta.image
      a.classList.add('has-thumb')
    }
  }

  function enhanceLinks(root) {
    var nodes = (root || document).querySelectorAll('[data-lk]:not([data-lk-done])')
    if (!nodes.length) return
    var cache = linkCache()
    Array.prototype.forEach.call(nodes, function (a) {
      a.setAttribute('data-lk-done', '1')
      var url = a.getAttribute('data-lk')
      if (!url) return
      var c = cache[url]
      if (c && c.title) { paintLink(a, c); return }
      var t = a.querySelector('.lk-t')
      var own = t ? t.textContent : ''
      var host = hostOf(url)
      var keepOwn = !!own && own !== host
      if (keepOwn) {
        // 说说里写了《标题》，标题就按作者写的来，只补简介和图
        paintLink(a, { title: own, host: host, desc: '', image: '' })
      }

      function settle(meta) {
        if (!meta) { paintFavicon(a, url); return }
        var merged = {
          title: keepOwn ? own : (meta.title || host),
          desc: meta.desc || '',
          image: meta.image || '',
          host: meta.host || host
        }
        linkCachePut(url, merged)
        paintLink(a, merged)
        if (!merged.image) paintFavicon(a, url)
      }

      if (sameSite(url)) {
        // 站内文章：同源直接读页面，标题/简介/封面都能拿到
        localMeta(url).then(settle).catch(function () { paintFavicon(a, url) })
        return
      }

      linkPreview(url).then(function (res) {
        var d = res && res.data
        if (!d || !d.title) { paintFavicon(a, url); return }
        settle(d)
      }).catch(function () { paintFavicon(a, url) })
    })
  }

  function bootLinkCards() {
    enhanceLinks(document)
    if (window.MutationObserver) {
      var mo = new MutationObserver(function () { enhanceLinks(document) })
      mo.observe(document.body, { childList: true, subtree: true })
    }
  }

  /* ---------------- 写作小工具：插链接 / 引用文章 ---------------- */
  function insertText(ta, str) {
    if (!ta) return
    var st = typeof ta.selectionStart === 'number' ? ta.selectionStart : ta.value.length
    var en = typeof ta.selectionEnd === 'number' ? ta.selectionEnd : st
    ta.value = ta.value.slice(0, st) + str + ta.value.slice(en)
    ta.selectionStart = ta.selectionEnd = st + str.length
    ta.dispatchEvent(new Event('input'))
    ta.focus()
  }

  function askLink(ta, msg) {
    var raw = window.prompt('粘贴链接，自动补 https://', '')
    if (!raw) return
    var u = String(raw).trim()
    if (/^www\./i.test(u)) u = 'https://' + u
    if (!/^https?:\/\//i.test(u)) {
      if (msg) msg.textContent = '这不像一个网址，要以 http 开头'
      return
    }
    insertText(ta, (ta.value && !/\s$/.test(ta.value) ? ' ' : '') + u + ' ')
    if (msg) msg.textContent = '链接加好了，发出去就是可点的'
  }

  function askArticle(ta, msg) {
    fetch('/atom.xml?t=' + Date.now()).then(function (r) { return r.text() }).then(function (xml) {
      var doc = new DOMParser().parseFromString(xml, 'text/xml')
      var entries = doc.getElementsByTagName('entry')
      var items = []
      for (var i = 0; i < entries.length && items.length < 30; i++) {
        var tt = entries[i].getElementsByTagName('title')[0]
        var lk = entries[i].getElementsByTagName('link')[0]
        var href = lk ? (lk.getAttribute('href') || lk.textContent) : ''
        if (tt && href) items.push({ title: tt.textContent.trim(), url: href })
      }
      if (!items.length) {
        if (msg) msg.textContent = '没读到文章列表，稍后再试'
        return
      }
      showArticlePick(items, ta, msg)
    }).catch(function () {
      if (msg) msg.textContent = '读文章列表失败'
    })
  }

  function showArticlePick(items, ta, msg) {
    var mask = document.createElement('div')
    mask.className = 'sqc-lkpick-mask'
    var box = document.createElement('div')
    box.className = 'sqc-lkpick'
    box.innerHTML = '<div class="sqc-lkpick-head"><b>引用哪一篇</b><button type="button" class="sqc-lkpick-x">×</button></div>' +
      '<div class="sqc-lkpick-list">' +
      items.map(function (it, i) {
        return '<button type="button" data-i="' + i + '"><b>' + esc(it.title) + '</b><span>' + esc(hostOf(it.url)) + '</span></button>'
      }).join('') +
      '</div>'
    mask.appendChild(box)
    document.body.appendChild(mask)
    function close() { if (mask.parentNode) mask.parentNode.removeChild(mask) }
    mask.addEventListener('click', function (e) { if (e.target === mask) close() })
    box.querySelector('.sqc-lkpick-x').addEventListener('click', close)
    box.querySelector('.sqc-lkpick-list').addEventListener('click', function (e) {
      var b = e.target.closest('[data-i]')
      if (!b) return
      var it = items[Number(b.getAttribute('data-i'))]
      close()
      insertText(ta, (ta.value && !/\s$/.test(ta.value) ? ' ' : '') + '《' + it.title + '》 ' + it.url + ' ')
      if (msg) msg.textContent = '引用加好了，卡片会自动读取文章标题'
    })
  }

  function card(m, canDel) {
    var imgs = (m.images || []).map(function (u) {
      return '<a class="sqc-mom-fig" href="' + esc(u) + '" target="_blank" rel="noopener">' +
        '<img src="' + esc(u) + '" alt="说说配图" loading="lazy"></a>'
    }).join('')
    var vis = visLabel(m.vis)
    var quote = ''
    if (m.kind === 'forward') {
      var src = m.src || {}
      var q = src.text ? linkify(esc(src.text).replace(/\n/g, '<br>')) : '（原说说没有文字）'
      quote = '<div class="sqc-mom-quote"><b>' + esc(src.name || '读者') + '</b><p>' + q + '</p></div>'
    }
    return '<article class="sqc-mom-card" data-id="' + esc(m.id) + '" data-mid="' + esc(m.mid || m.id) + '">' +
      '<header class="sqc-mom-head">' +
        '<a class="sqc-mom-who" href="' + userLink(m.uid, m.name) + '">' +
          avatar(m.name, m.avatar, 0, m.role) +
          '<span class="sqc-mom-name">' + esc(m.name || '读者') + '</span>' +
        '</a>' +
        (vis ? '<span class="sqc-mom-vis">' + esc(vis) + '</span>' : '') +
        '<span class="sqc-mom-time">' + esc(when(m.createdAt)) + '</span>' +
        (canDel ? '<button type="button" class="sqc-mom-del" data-del="' + esc(m.id) + '" data-kind="' + esc(m.kind || 'moment') + '">删除</button>' : '') +
      '</header>' +
      (m.text ? '<p class="sqc-mom-text">' + linkify(esc(m.text).replace(/\n/g, '<br>')) + '</p>' : '') +
      linkCard(m.text) +
      quote +
      (imgs ? '<div class="sqc-mom-figs' + ((m.images || []).length === 1 ? ' is-one' : '') + '">' + imgs + '</div>' : '') +
      actsBar(m) +
      '</article>'
  }

  /* ---------------- 互动：赞 / 评论 / 收藏 / 转发 ---------------- */
  function needLogin(msg) {
    if (state.token) return false
    window.alert(msg || '先登录再操作，回 /admin/ 登录一下')
    return true
  }

  function react(act, mid, on, btn) {
    if (needLogin()) return
    var label = act === 'momlike' ? '赞' : '收藏'
    // 先动界面再发请求：点下去当场变红、数字跟着走，失败了再退回来
    var oldText = btn.textContent
    var oldOn = btn.classList.contains('is-on')
    var n = parseInt((oldText.match(/\d+/) || [0])[0], 10) || 0
    btn.textContent = label + Math.max(0, n + (on ? 1 : -1))
    btn.classList.toggle('is-on', on)
    post({ action: act, token: state.token, id: mid, on: on }).then(function (res) {
      if (!res || !res.ok) {
        btn.textContent = oldText
        btn.classList.toggle('is-on', oldOn)
        window.alert('操作失败：' + ((res && res.error) || 'unknown'))
        return
      }
      var d = res.data || {}
      btn.textContent = label + num(d.count)
      btn.classList.toggle('is-on', !!d.on)
    })
  }

  function modal(html) {
    var mask = document.createElement('div')
    mask.className = 'sqc-modal-mask'
    mask.innerHTML = '<div class="sqc-modal">' + html + '</div>'
    document.body.appendChild(mask)
    mask.addEventListener('click', function (e) {
      if (e.target === mask || e.target.closest('[data-close]')) mask.remove()
    })
    return mask
  }

  function openComments(mid) {
    var mask = modal(
      '<header class="sqc-modal-head"><b>评论</b>' +
      '<button type="button" class="sqc-modal-x" data-close>关闭</button></header>' +
      '<div class="sqc-cmt-list" id="cmt-list"><p class="sqc-empty-desc">读取中…</p></div>' +
      '<div class="sqc-cmt-form">' +
        '<input type="text" id="cmt-input" maxlength="400" placeholder="说点什么…">' +
        '<button type="button" id="cmt-send">发送</button>' +
      '</div>')
    var list = mask.querySelector('#cmt-list')
    function load() {
      post({ action: 'momcomments', id: mid }).then(function (res) {
        var items = (res && res.data && res.data.items) || []
        if (!items.length) { list.innerHTML = '<p class="sqc-empty-desc">还没有评论，说第一句。</p>'; return }
        list.innerHTML = items.map(function (c) {
          var mine = state.user && c.uid && state.user.uid === c.uid
          var canDel = state.user && (canManage() || mine)
          return '<div class="sqc-cmt" data-cid="' + esc(c.id) + '">' +
            '<div class="sqc-cmt-head"><b>' + esc(c.name || '读者') + '</b>' +
            '<span>' + esc(when(c.createdAt)) + '</span>' +
            (canDel ? '<button type="button" class="sqc-cmt-del" data-cdel="' + esc(c.id) + '">删除</button>' : '') +
            '</div><p>' + esc(c.text) + '</p></div>'
        }).join('')
      })
    }
    load()
    mask.querySelector('#cmt-send').addEventListener('click', function () {
      var input = mask.querySelector('#cmt-input')
      var text = (input.value || '').trim()
      if (!text) return
      if (needLogin('先登录再评论')) return
      post({ action: 'momcommentadd', token: state.token, id: mid, text: text }).then(function (res) {
        if (!res || !res.ok) { window.alert('评论失败：' + ((res && res.error) || 'unknown')); return }
        input.value = ''
        load()
        var cardEl = document.querySelector('[data-mid="' + mid + '"]')
        var btn = cardEl && cardEl.querySelector('[data-act="cmt"]')
        if (btn) {
          var n = parseInt((btn.textContent.match(/\d+/) || [0])[0], 10) + 1
          btn.textContent = '评论 ' + n
        }
      })
    })
    mask.addEventListener('click', function (e) {
      var del = e.target.closest('[data-cdel]')
      if (!del) return
      post({ action: 'momcommentdel', token: state.token, id: del.getAttribute('data-cdel') }).then(function (res) {
        if (res && res.ok) load()
        else window.alert('删除失败')
      })
    })
  }

  function openForward(mid) {
    if (needLogin('先登录再转发')) return
    var picked = 'public'
    var mask = modal(
      '<header class="sqc-modal-head"><b>转发这条说说</b>' +
      '<button type="button" class="sqc-modal-x" data-close>关闭</button></header>' +
      '<textarea id="fwd-text" rows="3" maxlength="300" placeholder="说一句再转发（可以不写）"></textarea>' +
      '<div class="sqc-vis-row">' +
        '<button type="button" class="sqc-vis-chip is-on" data-vis="public">公开</button>' +
        '<button type="button" class="sqc-vis-chip" data-vis="friends">仅好友</button>' +
        '<button type="button" class="sqc-vis-chip" data-vis="self">仅自己</button>' +
      '</div>' +
      '<button type="button" class="sqc-modal-primary" id="fwd-send">转发</button>')
    mask.addEventListener('click', function (e) {
      var chip = e.target.closest('.sqc-vis-chip')
      if (!chip) return
      picked = chip.getAttribute('data-vis')
      mask.querySelectorAll('.sqc-vis-chip').forEach(function (b) {
        b.classList.toggle('is-on', b === chip)
      })
    })
    mask.querySelector('#fwd-send').addEventListener('click', function () {
      var text = (mask.querySelector('#fwd-text').value || '').trim()
      post({ action: 'momforward', token: state.token, id: mid, text: text, vis: picked }).then(function (res) {
        if (!res || !res.ok) { window.alert('转发失败：' + ((res && res.error) || 'unknown')); return }
        mask.remove()
        loadMoments(false)
      })
    })
  }

  function loadMoments(more) {
    var list = el('mom-list')
    if (!list || state.busy) return
    state.busy = true
    if (!more) {
      state.skip = 0
      list.innerHTML = '<p class="sqc-empty-desc">正在读取动态…</p>'
    }
    var req = { action: 'momentlist', skip: state.skip, size: 20 }
    if (state.token) req.token = state.token
    post(req).then(function (res) {
      state.busy = false
      var d = (res && res.data) || { items: [], total: 0, hasMore: false }
      state.total = d.total || 0
      var manage = canManage()
      var html = (d.items || []).map(function (m) {
        // 动态流里只有博主与编辑能给删除按钮；读者自己的说说回个人主页去删
        return card(m, manage)
      }).join('')
      if (!more) list.innerHTML = ''
      if (!html && !more) {
        list.innerHTML = '<p class="sqc-empty-desc">还没有人发说说。登录后写下第一句，就出现在这里。</p>'
      } else {
        list.insertAdjacentHTML('beforeend', html)
      }
      state.skip += (d.items || []).length
      var c = el('mom-count')
      if (c) c.textContent = state.total
      var wrap = el('mom-more-wrap')
      if (wrap) wrap.hidden = !d.hasMore
      if (!more) focusTarget()
    }).catch(function () {
      state.busy = false
      list.innerHTML = '<p class="sqc-empty-desc">读取失败，网络好像不太顺，刷新再试。</p>'
    })
  }

  /**
   * 从别处点进来的单条链接（/moments/?mid=…）：滚到那条、亮一下边框。
   * 动态流一次只取最近二十条，旧链接找不到就明说，不装没事。
   */
  function focusTarget() {
    var mid = new URLSearchParams(location.search).get('mid')
    if (!mid) return
    var list = el('mom-list')
    if (!list) return
    var hit = null
    Array.prototype.forEach.call(list.querySelectorAll('.sqc-mom-card'), function (c) {
      if (c.getAttribute('data-mid') === mid || c.getAttribute('data-id') === mid) hit = c
    })
    if (!hit) {
      list.insertAdjacentHTML('afterbegin',
        '<p class="sqc-empty-desc sqc-target-miss">这条说说不在最近的动态里，往下翻还没看到的话，回 <a href="/moments/">全部动态</a> 从头看。</p>')
      return
    }
    hit.classList.add('is-target')
    if (hit.scrollIntoView) {
      try { hit.scrollIntoView({ behavior: 'smooth', block: 'center' }) } catch (e) { hit.scrollIntoView() }
    }
  }

  /* ---------------- 图片：压缩后切片上传 ---------------- */
  function shrinkImage(file, max, quality) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader()
      reader.onload = function () {
        var img = new Image()
        img.onload = function () {
          var scale = Math.min(1, max / Math.max(img.width, img.height))
          var w = Math.round(img.width * scale)
          var h = Math.round(img.height * scale)
          var canvas = document.createElement('canvas')
          canvas.width = w
          canvas.height = h
          canvas.getContext('2d').drawImage(img, 0, 0, w, h)
          var dataUrl = canvas.toDataURL('image/jpeg', quality)
          resolve(dataUrl.split(',')[1] || '')
        }
        img.onerror = reject
        img.src = reader.result
      }
      reader.onerror = reject
      reader.readAsDataURL(file)
    })
  }

  function uploadImage(file) {
    return shrinkImage(file, 1600, 0.84).then(function (b64) {
      var size = Math.floor(b64.length * 0.75)
      return post({
        action: 'momentimgbegin', token: state.token, mime: 'image/jpeg', size: size
      }).then(function (res) {
        var id = res && res.data && res.data.fileId
        if (!id) throw new Error('图床没有返回文件号')
        var step = 380000
        var idx = 0
        var chain = Promise.resolve()
        for (var at = 0; at < b64.length; at += step) {
          (function (part, i) {
            chain = chain.then(function () {
              return post({ action: 'momentimgchunk', token: state.token, fileId: id, idx: i, data: part })
            })
          })(b64.slice(at, Math.min(b64.length, at + step)), idx++)
        }
        return chain.then(function () { return id })
      })
    })
  }

  function renderPreview() {
    var box = el('mom-preview')
    if (!box) return
    box.innerHTML = files.map(function (f, i) {
      return '<button type="button" class="sqc-mom-thumb" data-i="' + i + '" title="移除">' +
        '<img src="' + f.url + '" alt="">' +
        '<i class="ri-close-line"></i></button>'
    }).join('')
  }

  /** 发布框顶部那句身份提示：有登录态就显示是谁，没有才引导去登录。 */
  function paintWho() {
    var who = el('mom-who')
    if (!who) return
    if (state.user && state.user.name) {
      who.innerHTML = '以 <b>' + esc(state.user.name) + '</b> 的身份发'
    } else if (state.token) {
      who.innerHTML = '以你登录的账号发'
    } else {
      who.innerHTML = '先 <a href="/admin/">登录</a>才能发说说，读者账号就行'
    }
  }

  /** 只存了 token、没存账号时，去后端问一次是谁。 */
  function hydrateAuth() {
    if (!state.token || (state.user && state.user.name)) return Promise.resolve()
    return post({ action: 'me', token: state.token }).then(function (res) {
      if (res && res.ok && res.data && res.data.user) {
        state.user = res.data.user
        try { localStorage.setItem(USER_KEY, JSON.stringify(state.user)) } catch (e) {}
        paintWho()
        // 认出了是谁，重画一遍：自己发的那条现在该有「删除」了
        if (el('mom-list')) loadMoments(false)
      } else if (res && (res.error === 'session_expired' || res.error === 'no_token')) {
        state.token = ''
        state.user = null
        try { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(USER_KEY) } catch (e) {}
        paintWho()
      }
      return null
    }).catch(function () { return null })
  }

  function bindCompose() {
    // 可见范围 chips
    var visBox = el('mom-vis')
    if (visBox) {
      visBox.addEventListener('click', function (e) {
        var chip = e.target.closest('.sqc-vis-chip')
        if (!chip) return
        state.vis = chip.getAttribute('data-vis')
        visBox.querySelectorAll('.sqc-vis-chip').forEach(function (b) {
          b.classList.toggle('is-on', b === chip)
        })
      })
    }
    document.addEventListener('click', function (e) {
      var act = e.target.closest('[data-act]')
      if (act) {
        var mid = act.getAttribute('data-mid')
        var kind = act.getAttribute('data-act')
        if (kind === 'like') react('momlike', mid, !act.classList.contains('is-on'), act)
        else if (kind === 'fav') react('momfav', mid, !act.classList.contains('is-on'), act)
        else if (kind === 'cmt') openComments(mid)
        else if (kind === 'share') openForward(mid)
        return
      }
      var del = e.target.closest('[data-del]')
      if (!del) return
      var id = del.getAttribute('data-del')
      var isFwd = del.getAttribute('data-kind') === 'forward'
      if (!window.confirm(isFwd ? '删掉这条转发？' : '删掉这条说说？')) return
      post({ action: isFwd ? 'fwddel' : 'momentdel', token: state.token, id: id }).then(function (res) {
        if (res && res.ok) loadMoments(false)
        else window.alert('删除失败：' + ((res && res.error) || 'unknown'))
      })
    })
    var who = el('mom-who')
    var text = el('mom-text')
    var send = el('mom-send')
    var msg = el('mom-msg')
    var len = el('mom-len')
    if (!send) return
    paintWho()
    text.addEventListener('input', function () {
      if (len) len.textContent = text.value.length
    })
    var linkBtn = el('mom-link')
    var refBtn = el('mom-ref')
    if (linkBtn) linkBtn.addEventListener('click', function () { askLink(text, msg) })
    if (refBtn) refBtn.addEventListener('click', function () { askArticle(text, msg) })
    el('mom-file').addEventListener('change', function (e) {
      var picked = Array.prototype.slice.call(e.target.files || [])
      for (var i = 0; i < picked.length; i++) {
        if (files.length >= 4) { msg.textContent = '最多 4 张图'; break }
        files.push({ file: picked[i], url: URL.createObjectURL(picked[i]) })
      }
      e.target.value = ''
      renderPreview()
    })
    el('mom-preview').addEventListener('click', function (e) {
      var b = e.target.closest('[data-i]')
      if (!b) return
      files.splice(Number(b.getAttribute('data-i')), 1)
      renderPreview()
    })
    send.addEventListener('click', function () {
      if (state.busy) return
      var content = (text.value || '').trim()
      if (!state.token) { msg.textContent = '先登录吧，登录完再回来发'; return }
      if (content.length < 2) { msg.textContent = '写两句再发吧'; return }
      if (content.length > 800) { msg.textContent = '最多 800 字'; return }
      state.busy = true
      send.disabled = true
      send.textContent = '上传中…'
      msg.textContent = files.length ? '正在上传 ' + files.length + ' 张图…' : ''
      var ids = []
      var chain = Promise.resolve()
      files.forEach(function (f, i) {
        chain = chain.then(function () {
          msg.textContent = '正在上传图片 ' + (i + 1) + '/' + files.length + '…'
          return uploadImage(f.file).then(function (id) { ids.push(id) })
        })
      })
      chain.then(function () {
        send.textContent = '提交中…'
        return post({ action: 'momentadd', token: state.token, text: content, vis: state.vis, imageIds: ids })
      }).then(function (res) {
        state.busy = false
        send.disabled = false
        send.textContent = '提交审核'
        if (!res || !res.ok) {
          var err = (res && res.error) || 'unknown'
          msg.textContent = err === 'too_many_pending' ? '你还有没审完的说说，等博主看完再发'
            : err === 'too_short' ? '太短了，写两句吧'
            : err === 'too_long' ? '最多 800 字'
            : err === 'no_token' || err === 'session_expired' ? '登录过期了，回后台重新登录一下'
            : '提交失败：' + err
          return
        }
        text.value = ''
        if (len) len.textContent = '0'
        files = []
        renderPreview()
        msg.textContent = '已提交，博主看过后就上线。'
        loadMoments(false)
      }).catch(function (e) {
        state.busy = false
        send.disabled = false
        send.textContent = '提交审核'
        msg.textContent = '提交失败：' + (e && e.message ? e.message : '网络错误')
      })
    })
    var more = el('mom-more')
    if (more) more.addEventListener('click', function () { loadMoments(true) })
  }

  /* ---------------- 个人主页 ---------------- */
  function postRow(p) {
    var href = p.path ? (p.path.indexOf('http') === 0 ? p.path : p.path) : '/'
    return '<a class="sqc-up-post" href="' + esc(href) + '">' +
      '<b>' + esc(p.title || '无标题') + '</b>' +
      (p.intro ? '<span>' + esc(p.intro) + '</span>' : '') +
      '<em>' + esc(day(p.createdAt)) + '</em>' +
      '</a>'
  }

function bindUserPage() {
    var list = el('up-list')
    if (!list) return
    var q = new URLSearchParams(location.search)
    var uid = q.get('uid') || ''
    var name = q.get('name') || ''
    if (!uid && !name) {
      list.innerHTML = '<p class="sqc-empty-desc">这个链接没带读者信息，回 <a href="/moments/">动态</a> 点一个头像试试。</p>'
      return
    }
    var body = { action: 'userpage', uid: uid, name: name }
    if (state.token) body.token = state.token
    post(body).then(function (res) {
      if (!res || !res.ok) {
        list.innerHTML = '<p class="sqc-empty-desc">没找到这位读者：' + esc((res && res.error) || 'unknown') + '</p>'
        return
      }
      var d = res.data
      var u = d.user
      var upAv = el('up-av')
      var upWrap = upAv.parentNode
      if (upWrap && upWrap.classList) {
        upWrap.classList.remove('is-admin', 'is-editor')
        if (u.role === 'admin') upWrap.classList.add('is-admin')
        else if (u.role === 'editor') upWrap.classList.add('is-editor')
      }
      if (u.avatar && /^(https?:\/\/|data:image\/)/.test(u.avatar)) {
        upAv.outerHTML = '<img class="sqc-up-av sqc-up-av-img" id="up-av" src="' + esc(u.avatar) + '" alt="">'
      } else {
        upAv.textContent = (u.name || '读').slice(0, 1)
      }
      el('up-name').textContent = u.name || '读者'
      document.title = (u.name || '读者') + ' · 个人主页 · 升卿'
      var days = u.createdAt ? Math.max(1, Math.floor((Date.now() - u.createdAt) / 86400000) + 1) : 0
      var bits = []
      if (u.role === 'admin') bits.push('博主')
      else if (u.role === 'editor') bits.push('编辑')
      if (days) bits.push('加入第 ' + days + ' 天')
      if (u.createdAt) bits.push(day(u.createdAt) + ' 注册')
      bits.push('文章 ' + d.posts.length + ' 篇')
      bits.push('说说 ' + d.moments.length + ' 条')
      el('up-meta').textContent = bits.join(' · ')
      if (u.bio) {
        var bio = el('up-bio')
        bio.textContent = u.bio
        bio.hidden = false
      }

      // 关注按钮：自己的主页不显示，登录了才能点
      var follow = el('up-follow')
      if (follow) {
        if (!u.isMe && u.uid) {
          follow.hidden = false
          paintFollow()
          follow.addEventListener('click', function () {
            if (!state.token) { window.alert('登录后才能关注'); return }
            if (u.following && !window.confirm('不再关注 TA？')) return
            var on = !u.following
            var wasOn = u.following
            var wasMutual = u.mutual
            u.following = on
            u.mutual = !!(on && u.followedBy)
            paintFollow()
            post({ action: 'follow', token: state.token, uid: u.uid, on: on }).then(function (r) {
              if (!r || !r.ok) {
                u.following = wasOn
                u.mutual = wasMutual
                paintFollow()
                window.alert('操作失败')
                return
              }
              u.following = on
              u.mutual = !!(on && r.data && r.data.mutual)
              paintFollow()
            })
          })
        } else {
          follow.hidden = true
        }
      }
      function paintFollow() {
        follow.textContent = u.following ? (u.mutual ? '已互关' : '已关注') : (u.followedBy ? '回关' : '关注')
        follow.classList.toggle('is-on', !!u.following)
      }

      // 关注 / 粉丝：数字入口 + 点开就是名单，名单里可以直接关注或回关
      var statF = el('up-stat-following')
      var statN = el('up-stat-fans')
      if (statF && statN && u.uid) {
        statF.innerHTML = '关注 <b>' + (u.followCount || 0) + '</b>'
        statN.innerHTML = '粉丝 <b>' + (u.fansCount || 0) + '</b>'
        el('up-stats').hidden = false
        statF.addEventListener('click', function () { paintFollowList('following') })
        statN.addEventListener('click', function () { paintFollowList('followers') })
      }

      function paintFollowList(kind) {
        list.innerHTML = '<p class="sqc-empty-desc">正在读取…</p>'
        post({ action: 'followlist', uid: u.uid, kind: kind, token: state.token || '' }).then(function (r) {
          if (!r || !r.ok) {
            list.innerHTML = '<p class="sqc-empty-desc">名单读取失败，过一会再试。</p>'
            return
          }
          var items = (r.data && r.data.items) || []
          if (!items.length) {
            list.innerHTML = '<p class="sqc-empty-desc">' + (kind === 'followers' ? '还没有粉丝。' : '还没有关注任何人。') + '</p>'
            return
          }
          list.innerHTML = items.map(function (f) {
            var av = f.avatar && /^(https?:\/\/|data:image\/)/.test(f.avatar)
              ? '<img class="sqc-fl-av-img" src="' + esc(f.avatar) + '" alt="">'
              : '<span class="sqc-fl-av">' + esc((f.name || '读').slice(0, 1)) + '</span>'
            var rel = f.mutual ? '互关' : (f.following ? '已关注' : (f.followedBy ? '回关' : '关注'))
            var btn = (!f.self && state.token)
              ? '<button type="button" class="sqc-up-follow sqc-fl-btn' + (f.following ? ' is-on' : '') +
                '" data-uid="' + esc(f.uid) + '" data-on="' + (f.following ? '1' : '0') +
                '" data-back="' + (f.followedBy ? '1' : '0') + '">' + rel + '</button>'
              : ''
            return '<article class="sqc-mom-card sqc-mom-card-flat sqc-fl-row">' +
              '<a class="sqc-fl-id" href="/user/?uid=' + encodeURIComponent(f.uid) + '">' + av +
              '<span class="sqc-fl-col"><b>' + esc(f.name || '读者') + '</b><em>' +
              esc(f.bio || (f.mutual ? '互相关注' : '')) + '</em></span></a>' + btn + '</article>'
          }).join('')
          Array.prototype.forEach.call(list.querySelectorAll('.sqc-fl-btn'), function (b) {
            b.addEventListener('click', function () {
              var on = b.getAttribute('data-on') !== '1'
              b.disabled = true
              post({ action: 'follow', token: state.token, uid: b.getAttribute('data-uid'), on: on }).then(function (rr) {
                b.disabled = false
                if (!rr || !rr.ok) { window.alert('操作失败，请重试'); return }
                var back = b.getAttribute('data-back') === '1'
                b.setAttribute('data-on', on ? '1' : '0')
                b.textContent = on ? (back ? '互关' : '已关注') : (back ? '回关' : '关注')
                b.classList.toggle('is-on', on)
                if (on) u.followCount = (u.followCount || 0) + 1
                else u.followCount = Math.max(0, (u.followCount || 0) - 1)
                statF.innerHTML = '关注 <b>' + u.followCount + '</b>'
              })
            })
          })
        })
      }

      var tabs = [
        { key: 'posts', el: 'up-tab-posts', label: '文章', n: d.posts.length, show: true },
        { key: 'moments', el: 'up-tab-moments', label: '说说', n: d.moments.length, show: true },
        { key: 'forwards', el: 'up-tab-forwards', label: '转发', n: d.forwards.length, show: u.privacy.showForwards },
        { key: 'likes', el: 'up-tab-likes', label: '点赞', n: d.likes.length, show: u.privacy.showLikes },
        { key: 'comments', el: 'up-tab-comments', label: '评论', n: d.comments.length, show: u.privacy.showComments },
        { key: 'favs', el: 'up-tab-favs', label: '收藏', n: d.favs.length, show: u.privacy.showFavs }
      ]
      var isAdmin = !!(state.user && state.user.role === 'admin')
      var isSelf = !!(state.user && u.uid && state.user.uid === u.uid)
      var canDel = canManage() || isSelf

      tabs.forEach(function (t) {
        var btn = el(t.el)
        if (!btn) return
        btn.hidden = !t.show
        btn.innerHTML = t.label + ' <b>' + t.n + '</b>'
        btn.addEventListener('click', function () { paint(t.key) })
      })

      function emptyOf(key) {
        return key === 'posts' ? '还没有上线的文章。文章要带标题和正文，过审后才挂在这里。'
          : key === 'moments' ? '还没有上线的说说。'
          : key === 'forwards' ? '还没有转发过说说。'
          : key === 'likes' ? '还没有点过赞。'
          : key === 'comments' ? '还没有评论过别人的说说。'
          : '还没有收藏过说说。'
      }

      function paint(key) {
        tabs.forEach(function (t) {
          var btn = el(t.el)
          if (btn) btn.classList.toggle('is-on', t.key === key && t.show)
        })
        if (key === 'posts') {
          list.innerHTML = d.posts.length ? d.posts.map(postRow).join('') : '<p class="sqc-empty-desc">' + emptyOf(key) + '</p>'
          return
        }
        if (key === 'comments') {
          list.innerHTML = d.comments.length ? d.comments.map(function (c) {
            return '<article class="sqc-mom-card sqc-mom-card-flat">' +
              '<p class="sqc-mom-text">' + esc(c.text) + '</p>' +
              (c.onText ? '<p class="sqc-mom-quote-tip">原说说：' + esc(c.onText) + '</p>' : '') +
              '<footer class="sqc-mom-foot"><span class="sqc-mom-time">' + esc(when(c.createdAt)) + '</span></footer>' +
              '</article>'
          }).join('') : '<p class="sqc-empty-desc">' + emptyOf(key) + '</p>'
          return
        }
        var rows = d[key] || []
        list.innerHTML = rows.length ? rows.map(function (m) {
          var extra = ''
          if (key === 'forwards') {
            var src = m.src || {}
            extra = '<div class="sqc-mom-quote"><b>' + esc(src.name || '读者') + '</b><p>' +
              (src.text ? esc(src.text) : '（原说说没有文字）') + '</p></div>'
          } else if (key === 'likes' || key === 'favs') {
            extra = '<p class="sqc-mom-quote-tip">来自 ' + esc(m.name || '读者') + '</p>'
          }
          var imgs = (m.images || []).map(function (u) {
            return '<a class="sqc-mom-fig" href="' + esc(u) + '" target="_blank" rel="noopener">' +
              '<img src="' + esc(u) + '" alt="" loading="lazy"></a>'
          }).join('')
          var del = ''
          if (key === 'forwards' && canDel) {
            del = '<button type="button" class="sqc-mom-del" data-del="' + esc(m.id) + '" data-kind="forward">删除</button>'
          } else if (key === 'moments' && canDel) {
            del = '<button type="button" class="sqc-mom-del" data-del="' + esc(m.id) + '" data-kind="moment">删除</button>'
          }
          return '<article class="sqc-mom-card sqc-mom-card-flat">' +
            (m.text ? '<p class="sqc-mom-text">' + esc(m.text).replace(/\n/g, '<br>') + '</p>' : '') +
            extra +
            (imgs ? '<div class="sqc-mom-figs' + ((m.images || []).length === 1 ? ' is-one' : '') + '">' + imgs + '</div>' : '') +
            '<footer class="sqc-mom-foot"><span class="sqc-mom-time">' + esc(when(m.createdAt)) + '</span>' + del + '</footer>' +
            '</article>'
        }).join('') : '<p class="sqc-empty-desc">' + emptyOf(key) + '</p>'
      }

      list.addEventListener('click', function (e) {
        var del = e.target.closest('[data-del]')
        if (!del) return
        var isFwd = del.getAttribute('data-kind') === 'forward'
        if (!window.confirm(isFwd ? '删掉这条转发？' : '删掉这条说说？')) return
        post({ action: isFwd ? 'fwddel' : 'momentdel', token: state.token, id: del.getAttribute('data-del') }).then(function (r) {
          if (r && r.ok) location.reload()
          else window.alert('删除失败：' + ((r && r.error) || 'unknown'))
        })
      })
      paint('posts')
    }).catch(function () {
      list.innerHTML = '<p class="sqc-empty-desc">读取失败，刷新再试。</p>'
    })
  }

  function boot() {
    readAuth()
    bindCompose()
    bindUserPage()
    hydrateAuth()
    bootLinkCards()
    if (el('mom-list')) loadMoments(false)
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot)
  else boot()
})()
