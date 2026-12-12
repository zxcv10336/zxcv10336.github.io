/* 云上驿 · 动态交互层
 * 命令面板(⌘K) / 文章点赞 / 阅读次数 / 正文字号 / 朗读 / 最近阅读 / 随便看看
 * 数据全部存在浏览器本地，不上传任何服务器
 */
(function () {
  'use strict'

  var store = {
    get: function (k, d) {
      try {
        var v = localStorage.getItem('ysy:' + k)
        return v === null ? d : JSON.parse(v)
      } catch (e) { return d }
    },
    set: function (k, v) {
      try { localStorage.setItem('ysy:' + k, JSON.stringify(v)) } catch (e) { }
    }
  }

  function toast(msg, icon) {
    try { dlf.toast(msg, 'default', icon || 'ri-check-line') } catch (e) { }
  }

  function postKey() {
    return location.pathname.replace(/\/+$/, '') || '/'
  }

  /* ---------------- 命令面板 ---------------- */
  var indexCache = null
  function loadIndex() {
    if (!indexCache) {
      indexCache = fetch('/search.json', { cache: 'no-cache' })
        .then(function (r) { return r.ok ? r.json() : [] })
        .catch(function () { return [] })
    }
    return indexCache
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]
    })
  }

  function highlight(text, q) {
    if (!q) return esc(text)
    var i = text.toLowerCase().indexOf(q)
    if (i < 0) return esc(text)
    return esc(text.slice(0, i)) + '<mark>' + esc(text.slice(i, i + q.length)) + '</mark>' + esc(text.slice(i + q.length))
  }

  var palette = null
  var results = []
  var cursor = 0

  function buildPalette() {
    palette = document.createElement('div')
    palette.id = 'cmd-palette'
    palette.className = 'cmd-palette'
    palette.innerHTML =
      '<div class="cmd-backdrop" data-cmd-close></div>' +
      '<div class="cmd-panel" role="dialog" aria-modal="true" aria-label="站内跳转">' +
      '  <div class="cmd-input-row">' +
      '    <i class="ri-search-line"></i>' +
      '    <input id="cmd-input" type="text" autocomplete="off" spellcheck="false" placeholder="搜文章、标签，回车直达…">' +
      '    <kbd>Esc</kbd>' +
      '  </div>' +
      '  <div class="cmd-list" id="cmd-list"></div>' +
      '  <div class="cmd-foot"><span><kbd>↑</kbd><kbd>↓</kbd> 选择</span><span><kbd>↵</kbd> 打开</span><span><kbd>⌘</kbd><kbd>K</kbd> 唤起</span></div>' +
      '</div>'
    document.body.appendChild(palette)

    var input = palette.querySelector('#cmd-input')
    input.addEventListener('input', function () { render(input.value) })
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); move(1) }
      else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1) }
      else if (e.key === 'Enter') {
        var item = results[cursor]
        if (item) { location.href = item.url; closePalette() }
      }
    })
    palette.addEventListener('click', function (e) {
      if (e.target.closest('[data-cmd-close]')) closePalette()
      var hit = e.target.closest('[data-cmd-url]')
      if (hit) location.href = hit.getAttribute('data-cmd-url')
    })
    return palette
  }

  function move(step) {
    if (!results.length) return
    cursor = (cursor + step + results.length) % results.length
    paint()
  }

  function paint() {
    var list = palette.querySelector('#cmd-list')
    Array.prototype.forEach.call(list.children, function (el, i) {
      el.classList.toggle('is-active', i === cursor)
    })
    var active = list.children[cursor]
    if (active && active.scrollIntoView) active.scrollIntoView({ block: 'nearest' })
  }

  function render(q) {
    q = (q || '').trim().toLowerCase()
    var list = palette.querySelector('#cmd-list')
    cursor = 0
    loadIndex().then(function (all) {
      results = all.filter(function (p) {
        if (!q) return true
        return (p.title + ' ' + p.tags.join(' ') + ' ' + p.categories.join(' '))
          .toLowerCase().indexOf(q) >= 0
      }).slice(0, 8)

      if (!results.length) {
        list.innerHTML = '<p class="cmd-empty">没找到，试试别的词</p>'
        return
      }
      list.innerHTML = results.map(function (p, i) {
        var meta = [p.date].concat(p.tags).filter(Boolean).join(' · ')
        return '<a class="cmd-item' + (i === 0 ? ' is-active' : '') + '" data-cmd-url="' + p.url + '" href="' + p.url + '">' +
          '<span class="cmd-item-title">' + highlight(p.title, q) + '</span>' +
          '<span class="cmd-item-meta">' + esc(meta) + '</span></a>'
      }).join('')
    })
  }

  function openPalette() {
    if (!palette) buildPalette()
    palette.classList.add('is-open')
    document.body.classList.add('cmd-lock')
    var input = palette.querySelector('#cmd-input')
    input.value = ''
    render('')
    setTimeout(function () { input.focus() }, 20)
  }

  function closePalette() {
    if (!palette) return
    palette.classList.remove('is-open')
    document.body.classList.remove('cmd-lock')
  }

  function registerPalette() {
    document.addEventListener('keydown', function (e) {
      var tag = (e.target.tagName || '').toLowerCase()
      var typing = tag === 'input' || tag === 'textarea' || e.target.isContentEditable
      if ((e.metaKey || e.ctrlKey) && String(e.key).toLowerCase() === 'k') {
        e.preventDefault()
        palette && palette.classList.contains('is-open') ? closePalette() : openPalette()
        return
      }
      if (e.key === 'Escape') { closePalette(); return }
      if (e.key === '/' && !typing) { e.preventDefault(); openPalette() }
    })
  }

  /* ---------------- 文章互动 ---------------- */
  function fmtTime(ts) {
    var d = Math.floor((Date.now() - ts) / 1000)
    if (d < 60) return '刚刚'
    if (d < 3600) return Math.floor(d / 60) + ' 分钟前'
    if (d < 86400) return Math.floor(d / 3600) + ' 小时前'
    if (d < 2592000) return Math.floor(d / 86400) + ' 天前'
    return new Date(ts).toLocaleDateString('zh-CN')
  }

  function rememberVisit(title) {
    var list = store.get('recent', [])
    var url = postKey()
    list = list.filter(function (i) { return i.url !== url })
    list.unshift({ url: url, title: title, time: Date.now() })
    store.set('recent', list.slice(0, 6))
  }

  function registerPostActions() {
    var share = document.getElementById('post-share')
    var titleEl = document.getElementById('article-title')
    if (!share || !titleEl) return

    var key = postKey()
    var title = titleEl.textContent.trim()

    // 阅读次数：同一标签页只记一次
    var views = store.get('views', {})
    var seenFlag = 'ysy:seen:' + key
    try {
      if (!sessionStorage.getItem(seenFlag)) {
        views[key] = (views[key] || 0) + 1
        store.set('views', views)
        sessionStorage.setItem(seenFlag, '1')
      }
    } catch (e) { views[key] = (views[key] || 0) + 1; store.set('views', views) }

    var likes = store.get('likes', {})
    var liked = store.get('liked', [])
    var isLiked = liked.indexOf(key) > -1

    var bar = document.createElement('div')
    bar.className = 'post-actions'
    bar.innerHTML =
      '<button type="button" class="pa-btn pa-like' + (isLiked ? ' is-liked' : '') + '" data-pa="like">' +
      '<i class="' + (isLiked ? 'ri-heart-3-fill' : 'ri-heart-3-line') + '"></i><span class="pa-like-count">' + (likes[key] || 0) + '</span>' +
      '</button>' +
      '<span class="pa-stat" title="本地阅读次数"><i class="ri-eye-line"></i>' + (views[key] || 1) + '</span>' +
      '<span class="pa-divider"></span>' +
      '<button type="button" class="pa-btn" data-pa="font-down" title="字号小一点">A-</button>' +
      '<button type="button" class="pa-btn" data-pa="font-up" title="字号大一点">A+</button>' +
      '<button type="button" class="pa-btn pa-speak" data-pa="speak" title="朗读全文"><i class="ri-volume-up-line"></i>朗读</button>'

    share.parentNode.insertBefore(bar, share.nextSibling)
    rememberVisit(title)

    bar.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-pa]')
      if (!btn) return
      var act = btn.getAttribute('data-pa')

      if (act === 'like') {
        var cur = store.get('likes', {})
        var likedList = store.get('liked', [])
        var on = likedList.indexOf(key) > -1
        if (on) {
          likedList = likedList.filter(function (i) { return i !== key })
          cur[key] = Math.max(0, (cur[key] || 1) - 1)
        } else {
          likedList.push(key)
          cur[key] = (cur[key] || 0) + 1
        }
        store.set('liked', likedList)
        store.set('likes', cur)
        btn.classList.toggle('is-liked', !on)
        btn.querySelector('i').className = on ? 'ri-heart-3-line' : 'ri-heart-3-fill'
        btn.querySelector('.pa-like-count').textContent = cur[key] || 0
        if (!on) {
          btn.classList.remove('pop')
          void btn.offsetWidth
          btn.classList.add('pop')
        }
        return
      }

      if (act === 'font-up' || act === 'font-down') {
        var scales = [0.92, 1, 1.08, 1.16]
        var cur2 = store.get('font', 1)
        var i = scales.indexOf(cur2)
        if (i < 0) i = 1
        i = act === 'font-up' ? Math.min(scales.length - 1, i + 1) : Math.max(0, i - 1)
        var v = scales[i]
        store.set('font', v)
        applyFont(v)
        toast(v === 1 ? '字号已重置' : '正文字号 ' + Math.round(v * 100) + '%', 'ri-font-size')
        return
      }

      if (act === 'speak') {
        toggleSpeak(btn)
      }
    })

    applyFont(store.get('font', 1))
  }

  function applyFont(scale) {
    var body = document.querySelector('.post-content')
    if (!body) return
    body.style.fontSize = (1.125 * scale).toFixed(3) + 'rem'
  }

  var speaking = false
  function toggleSpeak(btn) {
    if (!('speechSynthesis' in window)) { toast('当前浏览器不支持朗读', 'ri-error-warning-line'); return }
    if (speaking) {
      window.speechSynthesis.cancel()
      speaking = false
      btn.classList.remove('is-on')
      btn.innerHTML = '<i class="ri-volume-up-line"></i>朗读'
      return
    }
    var body = document.querySelector('.post-content')
    if (!body) return
    var text = body.innerText.replace(/\s+/g, ' ').slice(0, 20000)
    var u = new SpeechSynthesisUtterance(text)
    u.lang = 'zh-CN'
    u.rate = 1
    u.onend = function () {
      speaking = false
      btn.classList.remove('is-on')
      btn.innerHTML = '<i class="ri-volume-up-line"></i>朗读'
    }
    speaking = true
    btn.classList.add('is-on')
    btn.innerHTML = '<i class="ri-stop-circle-line"></i>停止'
    window.speechSynthesis.speak(u)
  }

  /* ---------------- 首页动态 ---------------- */
  function greeting() {
    var h = new Date().getHours()
    if (h < 5) return '夜深了'
    if (h < 11) return '早上好'
    if (h < 13) return '中午好'
    if (h < 18) return '下午好'
    if (h < 23) return '晚上好'
    return '夜深了'
  }

  function registerHome() {
    var hero = document.querySelector('.home-hero')
    if (!hero) return

    var line = document.createElement('p')
    line.className = 'home-greeting'
    line.textContent = greeting() + '，欢迎来到云上驿'
    hero.appendChild(line)

    var actions = document.createElement('div')
    actions.className = 'home-quick'
    actions.innerHTML = '<button type="button" class="quick-btn" data-random><i class="ri-shuffle-line"></i>随便看看</button>' +
      '<button type="button" class="quick-btn" data-cmd-open><i class="ri-command-line"></i>快速跳转<kbd>⌘K</kbd></button>'
    hero.appendChild(actions)

    actions.addEventListener('click', function (e) {
      if (e.target.closest('[data-cmd-open]')) { openPalette(); return }
      if (!e.target.closest('[data-random]')) return
      loadIndex().then(function (all) {
        if (!all.length) return
        var url = postKey()
        var pool = all.filter(function (p) { return p.url.replace(/\/+$/, '') !== url })
        var pick = (pool.length ? pool : all)[Math.floor(Math.random() * (pool.length || all.length))]
        location.href = pick.url
      })
    })

    renderRecent()
  }

  function renderRecent() {
    var side = document.querySelector('.home-side')
    var list = store.get('recent', []).filter(function (i) {
      return i.url.replace(/\/+$/, '') !== postKey()
    })
    if (!side || !list.length) return

    var card = document.createElement('div')
    card.className = 'side-card side-recent'
    var items = list.slice(0, 4).map(function (i) {
      return '<a class="side-recent-item" href="' + esc(i.url) + '">' +
        '<span class="side-recent-title">' + esc(i.title) + '</span>' +
        '<span class="side-recent-time">' + fmtTime(i.time) + '</span></a>'
    }).join('')
    card.innerHTML = '<p class="side-card-title"><i class="ri-history-line"></i>最近读过</p><div class="side-recent-list">' + items + '</div>'
    var friends = side.parentNode.querySelector('.home-friends')
    if (friends) side.appendChild(card)
    else side.appendChild(card)
  }

  /* ---------------- 启动 ---------------- */
  function boot() {
    registerPalette()
    registerPostActions()
    registerHome()
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot)
  else boot()
})()
