/* 升卿 · 动态（说说）与个人主页
 * 两页共用一个脚本：/moments/ 是动态流 + 发布框，/user/?uid=xxx 是读者主页。
 * 说说是投稿的一种：提交后进审稿台，通过才出现在这里。
 */
(function () {
  'use strict'

  var API = 'https://tfbnqvhtevkaimsewnbt.supabase.co/functions/v1/comments'
  var TOKEN_KEY = 'sqc_user_token'
  var USER_KEY = 'sqc_user'
  var state = { token: '', user: null, skip: 0, total: 0, busy: false, moments: [] }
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
  function avatar(name, url, size) {
    var cls = 'sqc-mom-av' + (size ? ' sqc-mom-av-lg' : '')
    if (url && /^(https?:\/\/|data:image\/)/.test(url)) {
      return '<img class="' + cls + ' sqc-mom-av-img" src="' + esc(url) + '" alt="">'
    }
    var ch = (name || '读').trim().slice(0, 1) || '读'
    return '<span class="' + cls + '">' + esc(ch) + '</span>'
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
  function card(m, canDel) {
    var imgs = (m.images || []).map(function (u) {
      return '<a class="sqc-mom-fig" href="' + esc(u) + '" target="_blank" rel="noopener">' +
        '<img src="' + esc(u) + '" alt="说说配图" loading="lazy"></a>'
    }).join('')
    return '<article class="sqc-mom-card" data-id="' + esc(m.id) + '">' +
      '<header class="sqc-mom-head">' +
        '<a class="sqc-mom-who" href="' + userLink(m.uid, m.name) + '">' +
          avatar(m.name, m.avatar) +
          '<span class="sqc-mom-name">' + esc(m.name || '读者') + '</span>' +
        '</a>' +
        '<span class="sqc-mom-time">' + esc(when(m.createdAt)) + '</span>' +
        (canDel ? '<button type="button" class="sqc-mom-del" data-del="' + esc(m.id) + '">删除</button>' : '') +
      '</header>' +
      (m.text ? '<p class="sqc-mom-text">' + esc(m.text).replace(/\n/g, '<br>') + '</p>' : '') +
      (imgs ? '<div class="sqc-mom-figs' + ((m.images || []).length === 1 ? ' is-one' : '') + '">' + imgs + '</div>' : '') +
      '</article>'
  }

  function loadMoments(more) {
    var list = el('mom-list')
    if (!list || state.busy) return
    state.busy = true
    if (!more) {
      state.skip = 0
      list.innerHTML = '<p class="sqc-empty-desc">正在读取动态…</p>'
    }
    post({ action: 'momentlist', skip: state.skip, size: 20 }).then(function (res) {
      state.busy = false
      var d = (res && res.data) || { items: [], total: 0, hasMore: false }
      state.total = d.total || 0
      var isAdmin = !!(state.user && state.user.role === 'admin')
      var html = (d.items || []).map(function (m) {
        // 动态流里只有博主能给删除按钮；读者自己的说说回个人主页去删
        return card(m, isAdmin)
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
    }).catch(function () {
      state.busy = false
      list.innerHTML = '<p class="sqc-empty-desc">读取失败，网络好像不太顺，刷新再试。</p>'
    })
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
        return post({ action: 'momentadd', token: state.token, text: content, imageIds: ids })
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
    document.addEventListener('click', function (e) {
      var del = e.target.closest('[data-del]')
      if (!del) return
      var id = del.getAttribute('data-del')
      if (!window.confirm('删掉这条说说？')) return
      post({ action: 'momentdel', token: state.token, id: id }).then(function (res) {
        if (res && res.ok) loadMoments(false)
        else window.alert('删除失败：' + ((res && res.error) || 'unknown'))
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

  function momentRow(m, canDel) {
    var imgs = (m.images || []).map(function (u) {
      return '<a class="sqc-mom-fig" href="' + esc(u) + '" target="_blank" rel="noopener">' +
        '<img src="' + esc(u) + '" alt="" loading="lazy"></a>'
    }).join('')
    return '<article class="sqc-mom-card sqc-mom-card-flat">' +
      (m.text ? '<p class="sqc-mom-text">' + esc(m.text).replace(/\n/g, '<br>') + '</p>' : '') +
      (imgs ? '<div class="sqc-mom-figs' + ((m.images || []).length === 1 ? ' is-one' : '') + '">' + imgs + '</div>' : '') +
      '<footer class="sqc-mom-foot">' +
        '<span class="sqc-mom-time">' + esc(when(m.createdAt)) + '</span>' +
        (canDel ? '<button type="button" class="sqc-mom-del" data-del="' + esc(m.id) + '">删除</button>' : '') +
      '</footer>' +
      '</article>'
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
    post({ action: 'userpage', uid: uid, name: name }).then(function (res) {
      if (!res || !res.ok) {
        list.innerHTML = '<p class="sqc-empty-desc">没找到这位读者：' + esc((res && res.error) || 'unknown') + '</p>'
        return
      }
      var d = res.data
      var u = d.user
      var upAv = el('up-av')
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
      var tabP = el('up-tab-posts')
      var tabM = el('up-tab-moments')
      tabP.innerHTML = '文章 <b>' + d.posts.length + '</b>'
      tabM.innerHTML = '说说 <b>' + d.moments.length + '</b>'

      var isAdmin = !!(state.user && state.user.role === 'admin')
      var isSelf = !!(state.user && u.uid && state.user.uid === u.uid)
      var canDel = isAdmin || isSelf

      function paint(posts) {
        tabP.classList.toggle('is-on', posts)
        tabM.classList.toggle('is-on', !posts)
        if (posts) {
          list.innerHTML = d.posts.length
            ? d.posts.map(postRow).join('')
            : '<p class="sqc-empty-desc">还没有上线的文章。文章要带标题和正文，过审后才挂在这里。</p>'
        } else {
          list.innerHTML = d.moments.length
            ? d.moments.map(function (m) { return momentRow(m, canDel) }).join('')
            : '<p class="sqc-empty-desc">还没有上线的说说。</p>'
        }
      }
      list.addEventListener('click', function (e) {
        var del = e.target.closest('[data-del]')
        if (!del) return
        if (!window.confirm('删掉这条说说？')) return
        post({ action: 'momentdel', token: state.token, id: del.getAttribute('data-del') }).then(function (res) {
          if (res && res.ok) location.reload()
          else window.alert('删除失败：' + ((res && res.error) || 'unknown'))
        })
      })
      paint(true)
      tabP.addEventListener('click', function () { paint(true) })
      tabM.addEventListener('click', function () { paint(false) })
    }).catch(function () {
      list.innerHTML = '<p class="sqc-empty-desc">读取失败，刷新再试。</p>'
    })
  }

  function boot() {
    readAuth()
    bindCompose()
    bindUserPage()
    hydrateAuth()
    if (el('mom-list')) loadMoments(false)
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot)
  else boot()
})()
