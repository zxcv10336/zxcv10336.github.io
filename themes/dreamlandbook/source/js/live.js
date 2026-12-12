/* 云上驿 · 动态交互层
 * 命令面板(⌘K) / 点赞 / 收藏 / 分享 / 二维码 / 海报 / 阅读次数 / 字号 / 朗读
 * 评论（giscus） / 最近读过 / 随便看看 / 时段问候
 * 个人数据全部存在浏览器本地，不上传服务器
 */
(function () {
  'use strict'

  var store = {
    get: function (k, d) {
      try { var v = localStorage.getItem('ysy:' + k); return v === null ? d : JSON.parse(v) }
      catch (e) { return d }
    },
    set: function (k, v) {
      try { localStorage.setItem('ysy:' + k, JSON.stringify(v)) } catch (e) { }
    }
  }

  function toast(msg, icon) {
    try { dlf.toast(msg, 'default', icon || 'ri-check-line') } catch (e) { }
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]
    })
  }

  function postKey() {
    return location.pathname.replace(/\/+$/, '') || '/'
  }

  function fmtTime(ts) {
    var d = Math.floor((Date.now() - ts) / 1000)
    if (d < 60) return '刚刚'
    if (d < 3600) return Math.floor(d / 60) + ' 分钟前'
    if (d < 86400) return Math.floor(d / 3600) + ' 小时前'
    if (d < 2592000) return Math.floor(d / 86400) + ' 天前'
    return new Date(ts).toLocaleDateString('zh-CN')
  }

  /* ---------------- 索引 ---------------- */
  var indexCache = null
  function loadIndex() {
    if (!indexCache) {
      indexCache = fetch('/search.json', { cache: 'no-cache' })
        .then(function (r) { return r.ok ? r.json() : [] })
        .catch(function () { return [] })
    }
    return indexCache
  }

  /* ---------------- 命令面板 ---------------- */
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
      '  <div class="cmd-input-row"><i class="ri-search-line"></i>' +
      '    <input id="cmd-input" type="text" autocomplete="off" spellcheck="false" placeholder="搜文章、标签，回车直达…">' +
      '    <kbd>Esc</kbd></div>' +
      '  <div class="cmd-list" id="cmd-list"></div>' +
      '  <div class="cmd-foot"><span><kbd>↑</kbd><kbd>↓</kbd> 选择</span><span><kbd>↵</kbd> 打开</span><span><kbd>⌘</kbd><kbd>K</kbd> 唤起</span></div>' +
      '</div>'
    document.body.appendChild(palette)

    var input = palette.querySelector('#cmd-input')
    input.addEventListener('input', function () { renderList(input.value) })
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); moveCursor(1) }
      else if (e.key === 'ArrowUp') { e.preventDefault(); moveCursor(-1) }
      else if (e.key === 'Enter') {
        var item = results[cursor]
        if (item) { location.href = item.url; closePalette() }
      }
    })
    palette.addEventListener('click', function (e) {
      if (e.target.closest('[data-cmd-close]')) closePalette()
    })
    return palette
  }

  function moveCursor(step) {
    if (!results.length) return
    cursor = (cursor + step + results.length) % results.length
    var list = palette.querySelector('#cmd-list')
    Array.prototype.forEach.call(list.children, function (el, i) {
      el.classList.toggle('is-active', i === cursor)
    })
    var active = list.children[cursor]
    if (active && active.scrollIntoView) active.scrollIntoView({ block: 'nearest' })
  }

  function renderList(q) {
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
    renderList('')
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
      if (e.key === 'Escape') { closePalette(); closeModal(); return }
      if (e.key === '/' && !typing) { e.preventDefault(); openPalette() }
    })
  }

  /* ---------------- 通用弹层 ---------------- */
  var modalEl = null
  function openModal(inner, cls) {
    closeModal()
    modalEl = document.createElement('div')
    modalEl.className = 'ysy-modal' + (cls ? ' ' + cls : '')
    modalEl.innerHTML = '<div class="ysy-modal-mask" data-modal-close></div><div class="ysy-modal-panel">' +
      '<button class="ysy-modal-close" data-modal-close aria-label="关闭"><i class="ri-close-line"></i></button>' + inner + '</div>'
    document.body.appendChild(modalEl)
    document.body.classList.add('cmd-lock')
    modalEl.addEventListener('click', function (e) {
      if (e.target.closest('[data-modal-close]')) closeModal()
    })
    return modalEl
  }

  function closeModal() {
    if (!modalEl) return
    modalEl.remove()
    modalEl = null
    document.body.classList.remove('cmd-lock')
  }

  /* ---------------- 二维码 ---------------- */
  var qrLoading = null
  function loadQrLib() {
    if (window.qrcode) return Promise.resolve(window.qrcode)
    if (qrLoading) return qrLoading
    qrLoading = new Promise(function (resolve, reject) {
      var s = document.createElement('script')
      s.src = '/js/vendor/qrcode.min.js'
      s.onload = function () { resolve(window.qrcode) }
      s.onerror = reject
      document.head.appendChild(s)
    })
    return qrLoading
  }

  function qrSvg(url, size) {
    var qr = qrcode(0, 'M')
    qr.addData(url)
    qr.make()
    var n = qr.getModuleCount()
    var cell = (size || 220) / n
    var rects = ''
    for (var r = 0; r < n; r++) {
      for (var c = 0; c < n; c++) {
        if (qr.isDark(r, c)) {
          rects += '<rect x="' + (c * cell).toFixed(2) + '" y="' + (r * cell).toFixed(2) +
            '" width="' + cell.toFixed(2) + '" height="' + cell.toFixed(2) + '"/>'
        }
      }
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + size + '" height="' + size +
      '" viewBox="0 0 ' + size + ' ' + size + '" shape-rendering="crispEdges">' +
      '<rect width="100%" height="100%" fill="#fff"/><g fill="#111">' + rects + '</g></svg>'
  }

  function showQr(url, title) {
    loadQrLib().then(function () {
      var svg = qrSvg(url, 240)
      openModal(
        '<p class="ysy-modal-title">扫码阅读</p>' +
        '<p class="ysy-modal-sub">' + esc(title || '') + '</p>' +
        '<div class="qr-box">' + svg + '</div>' +
        '<p class="ysy-modal-tip">' + esc(url) + '</p>',
        'is-qr'
      )
    }).catch(function () { toast('二维码组件加载失败', 'ri-error-warning-line') })
  }

  /* ---------------- 海报 ---------------- */
  function wrapText(ctx, text, maxWidth, maxLines) {
    var lines = []
    var line = ''
    for (var i = 0; i < text.length; i++) {
      var ch = text[i]
      if (ctx.measureText(line + ch).width > maxWidth && line) {
        lines.push(line)
        line = ch
        if (lines.length >= maxLines) return lines
      } else {
        line += ch
      }
    }
    if (line) lines.push(line)
    return lines
  }

  function buildPosterCanvas(title, meta, url) {
    var W = 1080, H = 1440
    var c = document.createElement('canvas')
    c.width = W
    c.height = H
    var x = c.getContext('2d')

    x.fillStyle = '#f7f9fe'
    x.fillRect(0, 0, W, H)
    x.fillStyle = '#18181b'
    x.fillRect(0, 0, W, 12)

    x.fillStyle = '#18181b'
    x.font = '600 56px "Long Cang", "Songti SC", "Noto Serif SC", serif'
    x.fillText('云上驿', 80, 150)

    x.fillStyle = '#a0a0a0'
    x.font = '22px -apple-system, "PingFang SC", sans-serif'
    x.fillText('写代码，也写故事', 80, 196)

    x.strokeStyle = 'rgba(0,0,0,.08)'
    x.lineWidth = 1
    x.beginPath()
    x.moveTo(80, 250)
    x.lineTo(W - 80, 250)
    x.stroke()

    x.fillStyle = '#1f1f22'
    x.font = '700 62px "Songti SC", "Noto Serif SC", serif'
    var lines = wrapText(x, title || '', W - 160, 4)
    var y = 360
    lines.forEach(function (l) { x.fillText(l, 80, y); y += 92 })

    x.fillStyle = '#8a8a8a'
    x.font = '26px -apple-system, "PingFang SC", sans-serif'
    x.fillText(meta || '', 80, y + 26)

    // 二维码
    try {
      var svg = qrSvg(url, 240)
      var img = new Image()
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
      img.onload = function () {
        x.fillStyle = '#fff'
        x.fillRect(W - 340, H - 400, 260, 260)
        x.drawImage(img, W - 330, H - 390, 240, 240)
        x.fillStyle = '#9a9a9a'
        x.font = '20px -apple-system, "PingFang SC", sans-serif'
        x.fillText('扫码阅读全文', W - 340, H - 120)
      }
    } catch (e) { }

    x.fillStyle = '#1f1f22'
    x.font = '600 26px -apple-system, "PingFang SC", sans-serif'
    x.fillText('云上驿', 80, H - 140)
    x.fillStyle = '#a0a0a0'
    x.font = '20px -apple-system, "PingFang SC", sans-serif'
    x.fillText('zxcv10336.github.io', 80, H - 106)

    return c
  }

  function showPoster(title, meta, url) {
    var canvas = buildPosterCanvas(title, meta, url)
    // 二维码是异步绘制的，等一拍再导出
    setTimeout(function () {
      canvas.toBlob(function (blob) {
        if (!blob) { toast('海报生成失败', 'ri-error-warning-line'); return }
        var obj = URL.createObjectURL(blob)
        openModal(
          '<p class="ysy-modal-title">文章海报</p>' +
          '<div class="poster-box"><img id="poster-img" src="' + obj + '" alt="文章海报"></div>' +
          '<div class="ysy-modal-actions">' +
          '<button type="button" data-poster-download>保存图片</button>' +
          '<button type="button" data-poster-share>分享海报</button>' +
          '</div>',
          'is-poster'
        )
        var name = (title || '云上驿').slice(0, 24).replace(/[\\/:*?"<>|]/g, '_') + '.png'
        modalEl.addEventListener('click', function (e) {
          if (e.target.closest('[data-poster-download]')) {
            var a = document.createElement('a')
            a.href = obj
            a.download = name
            a.click()
            toast('已保存到下载目录', 'ri-download-line')
          }
          if (e.target.closest('[data-poster-share]')) {
            var file = new File([blob], name, { type: 'image/png' })
            if (navigator.canShare && navigator.canShare({ files: [file] })) {
              navigator.share({ files: [file], title: title, text: meta }).catch(function () { })
            } else {
              toast('当前浏览器不支持分享图片，请长按保存', 'ri-information-line')
            }
          }
        })
      }, 'image/png', 0.92)
    }, 260)
  }


  /* ---------------- 打赏 ---------------- */
  function showReward(wechat, alipay) {
    var html = '<p class="ysy-modal-title">打赏</p>' +
      '<p class="ysy-modal-sub">如果这篇内容帮到你，可以请我喝杯咖啡</p>' +
      '<div class="reward-tabs">' +
      '<button type="button" class="reward-tab is-active" data-tab="wechat"><i class="ri-wechat-line"></i>微信</button>' +
      '<button type="button" class="reward-tab" data-tab="alipay"><i class="ri-alipay-line"></i>支付宝</button>' +
      '</div>' +
      '<div class="reward-pane" data-pane="wechat"><img src="' + wechat + '" alt="微信赞赏码" loading="lazy"></div>' +
      '<div class="reward-pane is-hidden" data-pane="alipay"><img src="' + alipay + '" alt="支付宝赞赏码" loading="lazy"></div>' +
      '<p class="ysy-modal-tip">长按图片保存，或用另一台设备扫码</p>'
    openModal(html, 'is-reward')
    modalEl.querySelector('.reward-tabs').addEventListener('click', function (e) {
      var tab = e.target.closest('[data-tab]')
      if (!tab) return
      Array.prototype.forEach.call(modalEl.querySelectorAll('.reward-tab'), function (b) {
        b.classList.toggle('is-active', b === tab)
      })
      Array.prototype.forEach.call(modalEl.querySelectorAll('.reward-pane'), function (pane) {
        pane.classList.toggle('is-hidden', pane.dataset.pane !== tab.dataset.tab)
      })
    })
  }

  /* ---------------- 文章工具栏 ---------------- */
  function registerToolbar() {
    var bar = document.getElementById('post-share')
    var titleEl = document.getElementById('article-title')
    if (!bar || !titleEl) return

    var key = postKey()
    var title = titleEl.textContent.trim()
    var url = bar.dataset.url || location.href

    // 阅读次数：同一标签页只记一次
    var views = store.get('views', {})
    try {
      var seenFlag = 'ysy:seen:' + key
      if (!sessionStorage.getItem(seenFlag)) {
        views[key] = (views[key] || 0) + 1
        store.set('views', views)
        sessionStorage.setItem(seenFlag, '1')
      }
    } catch (e) { views[key] = (views[key] || 0) + 1; store.set('views', views) }

    // 点赞状态
    var likes = store.get('likes', {})
    var liked = store.get('liked', [])
    var isLiked = liked.indexOf(key) > -1
    var likeBtn = bar.querySelector('[data-act=like]')
    if (isLiked) likeBtn.classList.add('is-on')
    likeBtn.querySelector('i').className = isLiked ? 'ri-heart-3-fill' : 'ri-heart-3-line'
    likeBtn.querySelector('.pt-like-count').textContent = likes[key] ? ' ' + likes[key] : ''

    // 收藏状态
    var collects = store.get('collect', [])
    var isCollected = collects.some(function (i) { return i.url === key })
    var colBtn = bar.querySelector('[data-act=collect]')
    if (isCollected) colBtn.classList.add('is-on')
    colBtn.querySelector('i').className = isCollected ? 'ri-bookmark-fill' : 'ri-bookmark-line'

    // 补充阅读量/字号/朗读行
    var tuning = document.createElement('div')
    tuning.className = 'post-tuning'
    tuning.innerHTML =
      '<span class="pt-stat"><i class="ri-eye-line"></i>' + (views[key] || 1) + ' 次阅读</span>' +
      '<span class="pt-divider"></span>' +
      '<button type="button" data-tune="font-down" class="tune-btn" title="字号小一点">A-</button>' +
      '<button type="button" data-tune="font-up" class="tune-btn" title="字号大一点">A+</button>' +
      '<button type="button" data-tune="speak" class="tune-btn"><i class="ri-volume-up-line"></i>朗读</button>'
    bar.parentNode.insertBefore(tuning, bar.nextSibling)
    applyFont(store.get('font', 1))

    bar.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-act]')
      if (!btn) return
      var act = btn.dataset.act

      if (act === 'like') {
        var cur = store.get('likes', {})
        var list = store.get('liked', [])
        var on = list.indexOf(key) > -1
        if (on) {
          list = list.filter(function (i) { return i !== key })
          cur[key] = Math.max(0, (cur[key] || 1) - 1)
        } else {
          list.push(key)
          cur[key] = (cur[key] || 0) + 1
        }
        store.set('liked', list)
        store.set('likes', cur)
        btn.classList.toggle('is-on', !on)
        btn.querySelector('i').className = on ? 'ri-heart-3-line' : 'ri-heart-3-fill'
        btn.querySelector('.pt-like-count').textContent = cur[key] ? ' ' + cur[key] : ''
        if (!on) {
          btn.classList.remove('pop')
          void btn.offsetWidth
          btn.classList.add('pop')
          toast('感谢点赞', 'ri-heart-3-fill')
        }
        return
      }

      if (act === 'collect') {
        var all = store.get('collect', [])
        var has = all.some(function (i) { return i.url === key })
        if (has) {
          all = all.filter(function (i) { return i.url !== key })
          toast('已取消收藏', 'ri-bookmark-line')
        } else {
          all.unshift({ url: key, title: title, time: Date.now() })
          toast('已收藏，可在首页看到', 'ri-bookmark-fill')
        }
        store.set('collect', all.slice(0, 30))
        btn.classList.toggle('is-on', !has)
        btn.querySelector('i').className = has ? 'ri-bookmark-line' : 'ri-bookmark-fill'
        renderCollectCard()
        return
      }

      if (act === 'reward') {
        showReward(btn.dataset.wechat, btn.dataset.alipay)
        return
      }
      if (act === 'qr') { showQr(url, title); return }
      if (act === 'poster') {
        var dateEl = document.querySelector('header time')
        var meta = [(dateEl ? dateEl.textContent.trim() : ''), '云上驿'].filter(Boolean).join(' · ')
        showPoster(title, meta, url)
        return
      }
      // share 由 main.js 处理
    })

    tuning.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-tune]')
      if (!btn) return
      var act = btn.dataset.tune
      if (act === 'speak') { toggleSpeak(btn); return }
      var scales = [0.92, 1, 1.08, 1.16]
      var v = store.get('font', 1)
      var i = scales.indexOf(v)
      if (i < 0) i = 1
      i = act === 'font-up' ? Math.min(scales.length - 1, i + 1) : Math.max(0, i - 1)
      v = scales[i]
      store.set('font', v)
      applyFont(v)
      toast(v === 1 ? '字号已重置' : '正文字号 ' + Math.round(v * 100) + '%', 'ri-font-size')
    })

    rememberVisit(title)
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

  function rememberVisit(title) {
    var list = store.get('recent', [])
    var url = postKey()
    list = list.filter(function (i) { return i.url !== url })
    list.unshift({ url: url, title: title, time: Date.now() })
    store.set('recent', list.slice(0, 6))
  }

  /* ---------------- 评论 giscus ---------------- */
  function registerGiscus() {
    var wrap = document.getElementById('giscus-wrap')
    if (!wrap) return
    var loaded = false

    var placeholder = document.createElement('p')
    placeholder.className = 'giscus-placeholder'
    placeholder.textContent = '评论加载中…'
    wrap.appendChild(placeholder)

    window.addEventListener('message', function (e) {
      if (!e.origin || e.origin.indexOf('giscus.app') < 0) return
      if (e.data && e.data.giscus) wrap.classList.add('is-ready')
    })

    var load = function () {
      if (loaded) return
      loaded = true
      var dark = document.documentElement.classList.contains('dark')
      var s = document.createElement('script')
      s.src = 'https://giscus.app/client.js'
      s.async = true
      s.crossOrigin = 'anonymous'
      s.setAttribute('data-repo', wrap.dataset.repo)
      s.setAttribute('data-repo-id', wrap.dataset.repoId)
      s.setAttribute('data-category', wrap.dataset.category)
      s.setAttribute('data-category-id', wrap.dataset.categoryId)
      s.setAttribute('data-mapping', 'pathname')
      s.setAttribute('data-strict', '0')
      s.setAttribute('data-reactions-enabled', '1')
      s.setAttribute('data-emit-metadata', '0')
      s.setAttribute('data-input-position', 'top')
      s.setAttribute('data-theme', dark ? 'dark_dimmed' : 'light')
      s.setAttribute('data-lang', 'zh-CN')
      s.setAttribute('data-loading', 'lazy')
      wrap.appendChild(s)
    }

    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) { if (en.isIntersecting) { load(); io.disconnect() } })
      }, { rootMargin: '600px 0px' })
      io.observe(wrap)
    } else {
      load()
    }

    // 跟随暗色切换
    new MutationObserver(function () {
      var iframe = document.querySelector('iframe.giscus-frame')
      if (!iframe) return
      iframe.contentWindow.postMessage({
        giscus: { setConfig: { theme: document.documentElement.classList.contains('dark') ? 'dark_dimmed' : 'light' } }
      }, 'https://giscus.app')
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
  }

  /* ---------------- 首页 ---------------- */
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
    actions.innerHTML =
      '<button type="button" class="quick-btn" data-random><i class="ri-shuffle-line"></i>随便看看</button>' +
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
    renderCollectCard()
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
    side.appendChild(card)
  }

  function renderCollectCard() {
    var side = document.querySelector('.home-side')
    if (!side) return
    var old = document.getElementById('side-collect')
    if (old) old.remove()

    var list = store.get('collect', [])
    if (!list.length) return

    var card = document.createElement('div')
    card.id = 'side-collect'
    card.className = 'side-card side-recent'
    var items = list.slice(0, 4).map(function (i) {
      return '<a class="side-recent-item" href="' + esc(i.url) + '">' +
        '<span class="side-recent-title">' + esc(i.title) + '</span>' +
        '<span class="side-recent-time">' + fmtTime(i.time) + '</span></a>'
    }).join('')
    card.innerHTML = '<p class="side-card-title"><i class="ri-bookmark-line"></i>我的收藏</p><div class="side-recent-list">' + items + '</div>'
    var recent = side.querySelector('.side-recent')
    if (recent) side.insertBefore(card, recent)
    else side.appendChild(card)
  }

  /* ---------------- 启动 ---------------- */
  function boot() {
    registerPalette()
    registerToolbar()
    registerGiscus()
    registerHome()
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot)
  else boot()
})()
