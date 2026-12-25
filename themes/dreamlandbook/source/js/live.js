/* 升卿 · 动态交互层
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

  /* 记录「最近读过」：只在文章页写，同址去重提到最前，保留 30 天内 12 条 */
  function rememberVisit(title) {
    try {
      if (!title) return
      if (!document.querySelector('.post-content')) return
      var url = postKey()
      if (url === '/' || /^\/(archives|tags|categories|page|moments|featured|theme|admin)/.test(url)) return
      var list = store.get('recent', [])
      if (!Array.isArray(list)) list = []
      list = list.filter(function (i) {
        return i && i.url && i.url.replace(/\/+$/, '') !== url
      })
      list.unshift({ title: String(title).slice(0, 80), url: url + '/', time: Date.now() })
      var cut = Date.now() - 30 * 86400000
      store.set('recent', list.filter(function (i) { return (i.time || 0) > cut }).slice(0, 12))
    } catch (e) { }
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
    Array.prototype.forEach.call(document.querySelectorAll('.ysy-modal'), function (m) { m.remove() })
    modalEl = document.createElement('div')
    modalEl.className = 'ysy-modal' + (cls ? ' ' + cls : '')
    modalEl.innerHTML = '<div class="ysy-modal-mask" data-modal-close></div><div class="ysy-modal-panel">' +
      '<button class="ysy-modal-close" data-modal-close aria-label="关闭"><i class="ri-close-line"></i></button>' + inner + '</div>'
    document.body.appendChild(modalEl)
    document.body.classList.add('cmd-lock')
    requestAnimationFrame(function () {
      if (modalEl) modalEl.classList.add('is-open')
    })
    modalEl.addEventListener('click', function (e) {
      if (e.target.closest('[data-modal-close]')) closeModal()
    })
    return modalEl
  }

  function closeModal() {
    var el = modalEl
    if (!el) return
    modalEl = null
    document.body.classList.remove('cmd-lock')
    el.classList.remove('is-open')
    el.classList.add('is-closing')
    setTimeout(function () { if (el.parentNode) el.remove() }, 300)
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

  /* ---------------- 海报（随机模板） ---------------- */
  var POSTER_BG = [
    { src: '/images/poster/bg1.jpg', ink: '#20201f', sub: '#6f6a63', accent: '#8b2b24', veil: 'light' },
    { src: '/images/poster/bg2.jpg', ink: '#f4efe8', sub: '#b3aca2', accent: '#d1605a', veil: 'dark' },
    { src: '/images/poster/bg3.jpg', ink: '#1e2a35', sub: '#6b7a86', accent: '#35617f', veil: 'light' },
    { src: '/images/poster/bg4.jpg', ink: '#201f1e', sub: '#6d675f', accent: '#4a3b2c', veil: 'light' },
    { src: '/images/poster/bg5.jpg', ink: '#22303a', sub: '#647c80', accent: '#2f6f6a', veil: 'light' },
    { src: '/images/poster/bg6.jpg', ink: '#3a2a1c', sub: '#7b6450', accent: '#8a5a2b', veil: 'warm' }
  ]
  var imagePool = {}
  function loadImage(src) {
    if (imagePool[src]) return imagePool[src]
    imagePool[src] = new Promise(function (resolve, reject) {
      var img = new Image()
      img.onload = function () { resolve(img) }
      img.onerror = reject
      img.src = src
    })
    return imagePool[src]
  }

  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)] }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath()
    ctx.moveTo(x + r, y)
    ctx.arcTo(x + w, y, x + w, y + h, r)
    ctx.arcTo(x + w, y + h, x, y + h, r)
    ctx.arcTo(x, y + h, x, y, r)
    ctx.arcTo(x, y, x + w, y, r)
    ctx.closePath()
  }

  function drawCover(ctx, img, W, H) {
    var r = Math.max(W / img.width, H / img.height)
    var w = img.width * r
    var h = img.height * r
    ctx.drawImage(img, (W - w) / 2, (H - h) / 2, w, h)
  }

  function drawSpaced(ctx, text, x, y, spacing, align) {
    var total = 0
    for (var i = 0; i < text.length; i++) total += ctx.measureText(text[i]).width + spacing
    total -= spacing
    var cx = align === 'right' ? x - total : (align === 'center' ? x - total / 2 : x)
    for (var j = 0; j < text.length; j++) {
      var ch = text[j]
      ctx.fillText(ch, cx, y)
      cx += ctx.measureText(ch).width + spacing
    }
    return total
  }

  function wrapLines(ctx, text, maxWidth, maxLines) {
    var lines = []
    var line = ''
    for (var i = 0; i < text.length; i++) {
      var ch = text[i]
      if (ch === '\n') { lines.push(line); line = ''; continue }
      if (ctx.measureText(line + ch).width > maxWidth && line) {
        lines.push(line)
        line = ch
        if (lines.length >= maxLines) return lines
      } else {
        line += ch
      }
    }
    if (line) lines.push(line)
    return lines.slice(0, maxLines)
  }

  function softScrim(ctx, cx, cy, radius, dark) {
    var g = ctx.createRadialGradient(cx, cy, radius * 0.15, cx, cy, radius)
    if (dark) {
      g.addColorStop(0, 'rgba(10,10,12,.62)')
      g.addColorStop(.62, 'rgba(10,10,12,.34)')
      g.addColorStop(1, 'rgba(10,10,12,0)')
    } else {
      g.addColorStop(0, 'rgba(255,255,255,.78)')
      g.addColorStop(.62, 'rgba(255,255,255,.46)')
      g.addColorStop(1, 'rgba(255,255,255,0)')
    }
    ctx.fillStyle = g
    ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2)
  }

  function drawQr(ctx, img, x, y, size, pad) {
    pad = pad == null ? 18 : pad
    ctx.save()
    ctx.shadowColor = 'rgba(0,0,0,.16)'
    ctx.shadowBlur = 30
    ctx.shadowOffsetY = 10
    ctx.fillStyle = '#ffffff'
    roundRect(ctx, x - pad, y - pad, size + pad * 2, size + pad * 2, 26)
    ctx.fill()
    ctx.restore()
    ctx.drawImage(img, x, y, size, size)
  }

  function qrToImage(url, size) {
    return loadQrLib().then(function () {
      var svg = qrSvg(url, size)
      return loadImage('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg))
    })
  }

  var SERIF = '"Songti SC", "Noto Serif SC", "Source Han Serif SC", serif'
  var SANS = '-apple-system, "PingFang SC", "Noto Sans SC", sans-serif'

  function composePoster(title, dateText, tags, url, cover) {
    var W = 1080, H = 1440, PAD = 96
    var bg = pick(POSTER_BG)
    var layout = pick(['left', 'center', 'bottom'])
    var sizeBase = pick([58, 64, 70])
    var canvas = document.createElement('canvas')
    canvas.width = W
    canvas.height = H
    var ctx = canvas.getContext('2d')

    return Promise.all([loadImage(bg.src), qrToImage(url, 240)]).then(function (res) {
      var bgImg = res[0], qrImg = res[1]

      drawCover(ctx, bgImg, W, H)

      // 遮罩：深色图压暗顶部，浅色图轻铺一层白纱保证文字对比
      if (bg.veil === 'dark') {
        var gd = ctx.createLinearGradient(0, 0, 0, H)
        gd.addColorStop(0, 'rgba(12,12,14,.55)')
        gd.addColorStop(.55, 'rgba(12,12,14,.32)')
        gd.addColorStop(1, 'rgba(12,12,14,.62)')
        ctx.fillStyle = gd
        ctx.fillRect(0, 0, W, H)
      } else if (bg.veil === 'warm') {
        ctx.fillStyle = 'rgba(255,255,255,.38)'
        ctx.fillRect(0, 0, W, H)
      } else {
        ctx.fillStyle = 'rgba(255,255,255,.22)'
        ctx.fillRect(0, 0, W, H)
      }

      // 顶部：站名 + 日期
      ctx.fillStyle = bg.ink
      ctx.font = '600 30px ' + SERIF
      ctx.fillText('升卿', PAD, 150)
      ctx.font = '15px ' + SANS
      ctx.fillStyle = bg.sub
      drawSpaced(ctx, 'SHENGQING', PAD + 76, 148, 3, 'left')
      if (dateText) {
        ctx.textAlign = 'right'
        ctx.font = '18px ' + SANS
        ctx.fillStyle = bg.sub
        ctx.fillText(dateText, W - PAD, 148)
        ctx.textAlign = 'left'
      }

      // 正文标题区
      ctx.fillStyle = bg.ink

      if (layout === 'left') {
        ctx.font = '700 ' + sizeBase + 'px ' + SERIF
        var lineH = sizeBase * 1.34
        var lines = wrapLines(ctx, title || '', W - PAD * 2, 4)
        var y = 470
        softScrim(ctx, W / 2, y + (lines.length - 1) * lineH / 2 - sizeBase * 0.3, 560, bg.veil === 'dark')
        ctx.fillStyle = bg.ink
        lines.forEach(function (l) { ctx.fillText(l, PAD, y); y += lineH })

        // 强调短线
        ctx.fillStyle = bg.accent
        ctx.fillRect(PAD, y - lineH + 46, 72, 4)

        // 标签
        if (tags && tags.length) {
          ctx.fillStyle = bg.sub
          ctx.font = '20px ' + SANS
          ctx.fillText(tags.join(' · '), PAD, y + 46)
        }

        // 底部站点信息
        ctx.fillStyle = bg.ink
        ctx.font = '600 22px ' + SANS
        ctx.fillText('写代码，也写故事', PAD, H - 116)
        ctx.fillStyle = bg.sub
        ctx.font = '17px ' + SANS
        ctx.fillText('zxcv10336.github.io', PAD, H - 86)

        drawQr(ctx, qrImg, W - PAD - 216, H - PAD - 216 - 24, 216)
      }

      if (layout === 'center') {
        ctx.textAlign = 'center'
        ctx.font = '700 ' + (sizeBase - 2) + 'px ' + SERIF
        var linesC = wrapLines(ctx, title || '', W - PAD * 2.2, 4)
        var yc = 560
        softScrim(ctx, W / 2, yc + (linesC.length - 1) * sizeBase * 1.36 / 2, 540, bg.veil === 'dark')
        ctx.fillStyle = bg.ink
        linesC.forEach(function (l) { ctx.fillText(l, W / 2, yc); yc += sizeBase * 1.36 })

        ctx.fillStyle = bg.accent
        ctx.fillRect(W / 2 - 34, yc - sizeBase + 40, 68, 3)

        if (tags && tags.length) {
          ctx.fillStyle = bg.sub
          ctx.font = '20px ' + SANS
          ctx.fillText(tags.join(' · '), W / 2, yc + 40)
        }

        ctx.fillStyle = bg.sub
        ctx.font = '17px ' + SANS
        ctx.fillText('zxcv10336.github.io', W / 2, H - 92)

        drawQr(ctx, qrImg, W / 2 - 104, H - 420, 208)
        ctx.textAlign = 'left'
      }

      if (layout === 'bottom') {
        ctx.font = '700 ' + (sizeBase - 4) + 'px ' + SERIF
        var linesB = wrapLines(ctx, title || '', W - PAD * 2 - 60, 3)
        var yb = H - 430
        softScrim(ctx, W / 2, yb + (linesB.length - 1) * sizeBase * 1.32 / 2, 520, bg.veil === 'dark')
        ctx.fillStyle = bg.ink
        linesB.forEach(function (l) { ctx.fillText(l, PAD, yb); yb += sizeBase * 1.32 })

        if (tags && tags.length) {
          ctx.fillStyle = bg.accent
          ctx.font = '20px ' + SANS
          ctx.fillText(tags.join(' · '), PAD, yb + 24)
        }

        ctx.fillStyle = bg.sub
        ctx.font = '17px ' + SANS
        ctx.fillText('zxcv10336.github.io', PAD, H - 72)

        drawQr(ctx, qrImg, W - PAD - 168, 220, 168, 14)
      }

      return { canvas: canvas, layout: layout, bg: bg }
    })
  }

  function showPoster(title, dateText, tags, url) {
    toast('正在生成海报…', 'ri-image-line')
    composePoster(title, dateText, tags, url).then(function (out) {
      out.canvas.toBlob(function (blob) {
        if (!blob) { toast('海报生成失败', 'ri-error-warning-line'); return }
        renderPosterModal(blob, title, dateText, tags, url)
      }, 'image/png', 0.92)
    }).catch(function () { toast('海报生成失败，请重试', 'ri-error-warning-line') })
  }

  function renderPosterModal(blob, title, dateText, tags, url) {
    var obj = URL.createObjectURL(blob)
    var name = (title || '升卿').slice(0, 24).replace(/[\\/:*?"<>|]/g, '_') + '.png'

    openModal(
      '<p class="ysy-modal-title">文章海报</p>' +
      '<p class="ysy-modal-sub">自动随机配色与版式，每次点都不一样</p>' +
      '<div class="poster-box"><img id="poster-img" src="' + obj + '" alt="文章海报"></div>' +
      '<div class="ysy-modal-actions">' +
      '<button type="button" data-poster-regen><i class="ri-refresh-line"></i> 换一张</button>' +
      '<button type="button" data-poster-download>保存</button>' +
      '<button type="button" data-poster-share>分享</button>' +
      '</div>',
      'is-poster'
    )

    modalEl.addEventListener('click', function (e) {
      if (e.target.closest('[data-poster-regen]')) {
        var box = document.querySelector('.poster-box')
        if (box) box.classList.add('is-loading')
        composePoster(title, dateText, tags, url).then(function (out) {
          out.canvas.toBlob(function (nb) {
            if (!nb) { if (box) box.classList.remove('is-loading'); return }
            var nu = URL.createObjectURL(nb)
            var im = document.getElementById('poster-img')
            if (im) im.src = nu
            URL.revokeObjectURL(obj)
            obj = nu
            blob = nb
            if (box) box.classList.remove('is-loading')
          }, 'image/png', 0.92)
        }).catch(function () { if (box) box.classList.remove('is-loading') })
        return
      }
      if (e.target.closest('[data-poster-download]')) {
        var a = document.createElement('a')
        a.href = obj
        a.download = name
        a.click()
        toast('已保存到下载目录', 'ri-download-line')
        return
      }
      if (e.target.closest('[data-poster-share]')) {
        var file = new File([blob], name, { type: 'image/png' })
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          navigator.share({ files: [file], title: title }).catch(function () { })
        } else {
          toast('当前浏览器不支持分享图片，请长按保存', 'ri-information-line')
        }
      }
    })
  }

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
        var dateText = dateEl ? dateEl.textContent.trim() : ''
        var tagList = Array.prototype.map.call(document.querySelectorAll('.post-content ~ * a[href*="/tags/"], a[href*="/tags/"]'), function (a) { return a.textContent.trim() })
        tagList = tagList.filter(function (t, i, arr) { return t && arr.indexOf(t) === i }).slice(0, 3)
        showPoster(title, dateText, tagList, url)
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

  /*
   * 朗读：按段落排队合成，长文不会一次性塞给浏览器（一次性 feed 两万字在手机上会直接哑掉）。
   * 中途点「停止」记住读到第几段，再点一次从那段接着读。
   */
  var speak = { queue: [], at: 0, on: false, btn: null, rate: 1 }

  function speakChunks(text) {
    var out = []
    text.split(/\n+/).forEach(function (line) {
      line = line.trim()
      if (!line) return
      while (line.length > 220) {
        var cut = -1
        for (var i = 220; i > 120; i--) {
          if ('。！？；.!?'.indexOf(line.charAt(i - 1)) > -1) { cut = i; break }
        }
        if (cut < 0) cut = 220
        out.push(line.slice(0, cut).trim())
        line = line.slice(cut).trim()
      }
      if (line) out.push(line)
    })
    return out
  }

  function speakLabel() {
    if (!speak.btn) return
    if (!speak.on) {
      speak.btn.classList.remove('is-on')
      speak.btn.innerHTML = '<i class="ri-volume-up-line"></i>' +
        (speak.at > 0 && speak.at < speak.queue.length ? '继续' : '朗读')
      return
    }
    speak.btn.classList.add('is-on')
    speak.btn.innerHTML = '<i class="ri-stop-circle-line"></i>停止 ' + (speak.at + 1) + '/' + speak.queue.length
  }

  function speakNext() {
    if (!speak.on) return
    if (speak.at >= speak.queue.length) {
      speak.on = false
      speak.at = 0
      speakLabel()
      return
    }
    speakLabel()
    var u = new SpeechSynthesisUtterance(speak.queue[speak.at])
    u.lang = 'zh-CN'
    u.rate = speak.rate
    u.onend = function () {
      if (!speak.on) return
      speak.at++
      speakNext()
    }
    u.onerror = function () { speak.on = false; speakLabel() }
    window.speechSynthesis.speak(u)
  }

  function toggleSpeak(btn) {
    if (!('speechSynthesis' in window)) { toast('当前浏览器不支持朗读', 'ri-error-warning-line'); return }
    speak.btn = btn
    if (speak.on) {
      speak.on = false
      window.speechSynthesis.cancel()
      speakLabel()
      return
    }
    if (!speak.queue.length || speak.at >= speak.queue.length) {
      var body = document.querySelector('.post-content')
      if (!body) return
      speak.queue = speakChunks(body.innerText || '')
      speak.at = 0
    }
    if (!speak.queue.length) { toast('这篇没有可朗读的正文', 'ri-error-warning-line'); return }
    speak.on = true
    speakNext()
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
    line.textContent = greeting() + '，欢迎来到升卿'
    var dlSlot = hero.querySelector('.home-hero-dl')
    if (dlSlot) hero.insertBefore(line, dlSlot)
    else hero.appendChild(line)

    var actions = document.createElement('div')
    actions.className = 'home-quick'
    actions.innerHTML =
      '<button type="button" class="quick-btn" data-random><i class="ri-shuffle-line"></i>随便看看</button>' +
      '<button type="button" class="quick-btn" data-cmd-open><i class="ri-command-line"></i>快速跳转<kbd>⌘K</kbd></button>'
    if (dlSlot) hero.insertBefore(actions, dlSlot)
    else hero.appendChild(actions)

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

  /* ---------------- 首屏 ---------------- */
  var INTRO_KEY = 'ysy:intro'

  function registerIntro() {
    var cover = document.getElementById('intro-cover')
    if (!cover) return

    var seen = false
    try { seen = sessionStorage.getItem(INTRO_KEY) === '1' } catch (e) { }

    if (seen) {
      cover.remove()
      document.body.classList.add('ysy-in')
      return
    }

    document.documentElement.classList.add('intro-lock')
    cover.classList.add('is-ready')

    var closed = false
    var startX = 0, startY = 0, tracking = false

    function close(dir) {
      if (closed) return
      closed = true
      try { sessionStorage.setItem(INTRO_KEY, '1') } catch (e) { }
      cover.classList.add('is-out')
      if (dir && dir !== 'up') cover.classList.add('dir-' + dir)
      document.documentElement.classList.remove('intro-lock')
      document.body.classList.add('ysy-in')
      setTimeout(function () { if (cover.parentNode) cover.remove() }, 640)
    }

    var axis = 'y'

    cover.addEventListener('touchstart', function (e) {
      if (e.target.closest('a')) return
      var t = e.touches[0]
      startX = t.clientX
      startY = t.clientY
      tracking = true
    }, { passive: true })

    cover.addEventListener('touchmove', function (e) {
      if (!tracking) return
      var t = e.touches[0]
      var dx = t.clientX - startX
      var dy = t.clientY - startY
      axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
      var d = axis === 'x' ? dx : dy
      cover.classList.add('is-dragging')
      cover.style.setProperty('--drag-inner', (d * -0.06).toFixed(1) + 'px')
      cover.style.transform = axis === 'x'
        ? 'translateX(' + (d * 0.9) + 'px)'
        : 'translateY(' + (d * 0.9) + 'px)'
      cover.style.opacity = String(Math.max(.4, 1 - Math.abs(d) / 780))
    }, { passive: true })

    cover.addEventListener('touchend', function (e) {
      if (!tracking) return
      tracking = false
      var t = e.changedTouches[0]
      var dx = t.clientX - startX
      var dy = t.clientY - startY
      var d = axis === 'x' ? dx : dy
      if (Math.abs(d) < 64) {
        cover.classList.remove('is-dragging')
        cover.style.transform = ''
        cover.style.opacity = ''
        return
      }
      cover.classList.remove('is-dragging')
      cover.style.transform = axis === 'x'
        ? 'translateX(' + (d > 0 ? 100 : -100) + '%)'
        : 'translateY(' + (d > 0 ? 100 : -100) + '%)'
      cover.style.opacity = '0'
      setTimeout(function () { if (cover.parentNode) cover.remove() }, 340)
      try { sessionStorage.setItem(INTRO_KEY, '1') } catch (err) { }
      closed = true
      document.documentElement.classList.remove('intro-lock')
      document.body.classList.add('ysy-in')
    }, { passive: true })

    cover.addEventListener('wheel', function (e) {
      if (Math.abs(e.deltaX) < 6 && Math.abs(e.deltaY) < 6) return
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) close(e.deltaX > 0 ? 'right' : 'left')
      else close(e.deltaY > 0 ? 'down' : 'up')
    }, { passive: true })

    cover.addEventListener('click', function (e) {
      if (e.target.closest('a')) return
      close('up')
    })

    document.addEventListener('keydown', function (e) {
      if (closed) return
      if (e.metaKey || e.ctrlKey || e.altKey || e.key === 'Tab' || e.key === 'Shift') return
      var map = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }
      close(map[e.key] || 'up')
    })
  }

  /* ---------------- 背景音乐 ---------------- */
  var MUSIC_KEY = 'ysy:music'

  function fmtSec(v) {
    if (!isFinite(v) || v < 0) v = 0
    var m = Math.floor(v / 60)
    var s = Math.floor(v % 60)
    return m + ':' + (s < 10 ? '0' + s : s)
  }

  function registerMusic() {
    var cfg = window.__YSY_MUSIC__ || {}
    var tracks = cfg.tracks || []
    var panel = document.getElementById('music-panel')
    var btn = document.getElementById('toggle-music')
    if (!panel || !btn) return
    if (!cfg.enable || !tracks.length) { panel.remove(); btn.style.display = 'none'; return }

    var cover = document.getElementById('ym-cover')
    var titleEl = document.getElementById('ym-title')
    var artistEl = document.getElementById('ym-artist')
    var bar = document.getElementById('ym-bar')
    var nowEl = document.getElementById('ym-now')
    var durEl = document.getElementById('ym-dur')
    var prog = document.getElementById('ym-progress')
    var playBtn = document.getElementById('ym-play')
    var prevBtn = document.getElementById('ym-prev')
    var nextBtn = document.getElementById('ym-next')
    var listBtn = document.getElementById('ym-list-btn')
    var listEl = document.getElementById('ym-list')
    var closeBtn = document.getElementById('ym-close')
    var icon = document.getElementById('music-icon')

    var audio = new Audio()
    audio.preload = 'none'
    audio.volume = typeof cfg.volume === 'number' ? cfg.volume : 0.7

    var state = { i: 0, loaded: false, playing: false, t: 0 }
    try {
      var saved = JSON.parse(localStorage.getItem(MUSIC_KEY) || 'null')
      if (saved && typeof saved.i === 'number' && tracks[saved.i]) {
        state.i = saved.i
        state.t = saved.t || 0
      }
    } catch (e) { }

    var pendingSeek = 0

    function save() {
      try { localStorage.setItem(MUSIC_KEY, JSON.stringify({ i: state.i, t: audio.currentTime || 0 })) } catch (e) { }
    }

    function srcOf(t) { return 'https://music.163.com/song/media/outer/url?id=' + t.id + '.mp3' }

    function paint() {
      var t = tracks[state.i] || {}
      titleEl.textContent = t.name || '未知曲目'
      artistEl.textContent = t.artist || ''
      if (t.cover) { cover.src = t.cover; cover.style.visibility = 'visible' } else { cover.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'; cover.style.visibility = 'hidden' }
      for (var i = 0; i < listEl.children.length; i++) {
        listEl.children[i].classList.toggle('is-current', i === state.i)
      }
      playBtn.innerHTML = '<i class="' + (state.playing ? 'ri-pause-fill' : 'ri-play-fill') + '"></i>'
      playBtn.setAttribute('aria-label', state.playing ? '暂停' : '播放')
      btn.classList.toggle('is-playing', state.playing)
      if (icon) icon.className = state.playing ? 'ri-music-fill' : 'ri-music-2-line'
    }

    function mediaMeta() {
      if (!('mediaSession' in navigator) || !window.MediaMetadata) return
      var t = tracks[state.i] || {}
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: t.name || '',
          artist: t.artist || '',
          album: '升卿',
          artwork: t.cover ? [{ src: t.cover, sizes: '500x500', type: 'image/jpeg' }] : []
        })
      } catch (e) { }
    }

    function bindMedia() {
      if (!('mediaSession' in navigator)) return
      try {
        navigator.mediaSession.setActionHandler('play', function () { play() })
        navigator.mediaSession.setActionHandler('pause', function () { audio.pause() })
        navigator.mediaSession.setActionHandler('nexttrack', function () { step(1, true) })
        navigator.mediaSession.setActionHandler('previoustrack', function () { step(-1, true) })
      } catch (e) { }
    }

    function load(autoplay) {
      audio.preload = 'auto'
      audio.src = srcOf(tracks[state.i])
      state.loaded = true
      pendingSeek = state.t || 0
      paint()
      mediaMeta()
      if (autoplay) play()
    }

    function play() {
      if (!state.loaded) { load(true); return }
      var pr = audio.play()
      if (pr && pr.catch) pr.catch(function () { toast('再点一次播放，浏览器要求手动触发', 'ri-music-2-line') })
    }

    function step(dir, autoplay) {
      state.i = (state.i + dir + tracks.length) % tracks.length
      state.t = 0
      audio.pause()
      load(autoplay !== false)
      if (autoplay !== false) save()
    }

    audio.addEventListener('loadedmetadata', function () {
      durEl.textContent = fmtSec(audio.duration)
      if (pendingSeek > 0 && pendingSeek < audio.duration - 1) audio.currentTime = pendingSeek
      pendingSeek = 0
    })

    audio.addEventListener('timeupdate', function () {
      var p = audio.duration ? (audio.currentTime / audio.duration) * 100 : 0
      bar.style.width = p.toFixed(2) + '%'
      nowEl.textContent = fmtSec(audio.currentTime)
    })

    audio.addEventListener('play', function () { state.playing = true; paint(); bindMedia() })
    audio.addEventListener('pause', function () { state.playing = false; paint(); save() })
    audio.addEventListener('ended', function () { step(1, true) })
    audio.addEventListener('error', function () {
      if (!state.loaded) return
      toast('这首暂时放不了，换下一首', 'ri-error-warning-line')
      step(1, state.playing)
    })

    // 曲目列表
    listEl.innerHTML = tracks.map(function (t, i) {
      return '<li><button type="button" data-track="' + i + '">' +
        '<span class="ym-idx">' + (i + 1) + '</span>' +
        '<span class="ym-name">' + esc(t.name || '') + '</span>' +
        '<span class="ym-art">' + esc(t.artist || '') + '</span>' +
        '</button></li>'
    }).join('')

    listEl.addEventListener('click', function (e) {
      var b = e.target.closest('[data-track]')
      if (!b) return
      state.i = Number(b.getAttribute('data-track'))
      state.t = 0
      audio.pause()
      load(true)
      save()
    })

    btn.addEventListener('click', function (e) {
      e.stopPropagation()
      var open = panel.classList.toggle('is-open')
      btn.classList.toggle('is-open', open)
    })

    panel.addEventListener('click', function (e) { e.stopPropagation() })

    closeBtn.addEventListener('click', function () { panel.classList.remove('is-open') })

    document.addEventListener('click', function () {
      if (panel.classList.contains('is-open')) panel.classList.remove('is-open')
    })

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && panel.classList.contains('is-open')) panel.classList.remove('is-open')
    })

    playBtn.addEventListener('click', function () {
      if (!state.loaded) { load(true); return }
      if (audio.paused) play(); else audio.pause()
    })

    prevBtn.addEventListener('click', function () { step(-1, state.playing) })
    nextBtn.addEventListener('click', function () { step(1, state.playing) })

    listBtn.addEventListener('click', function () {
      var open = listEl.classList.toggle('is-open')
      listBtn.classList.toggle('is-on', open)
    })

    prog.addEventListener('click', function (e) {
      if (!audio.duration) return
      var r = prog.getBoundingClientRect()
      var ratio = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))
      audio.currentTime = ratio * audio.duration
    })

    window.addEventListener('pagehide', save)

    paint()
    titleEl.textContent = tracks[state.i].name
    artistEl.textContent = tracks[state.i].artist + (state.t ? ' · 上次听到 ' + fmtSec(state.t) : '')
    nowEl.textContent = fmtSec(state.t)
    durEl.textContent = state.t ? '--:--' : '0:00'
  }

  /* ---------------- 全站动效 ---------------- */
  function registerMotion() {
    if (!document.getElementById('intro-cover')) document.body.classList.add('ysy-in')

    var hdr = document.getElementById('blog-header')
    if (!hdr) return
    var lastY = window.scrollY || 0
    var ticking = false

    window.addEventListener('scroll', function () {
      if (ticking) return
      ticking = true
      requestAnimationFrame(function () {
        var y = window.scrollY || 0
        hdr.classList.toggle('is-scrolled', y > 80)
        if (y < 90) hdr.classList.remove('is-hidden')
        else if (y > lastY + 6) hdr.classList.add('is-hidden')
        else if (y < lastY - 6) hdr.classList.remove('is-hidden')
        lastY = y
        ticking = false
      })
    }, { passive: true })
  }

  /* ---------------- 友链：接口动态渲染（/links 流动带 + 首页三张卡） ---------------- */
  function registerFriends() {
    var band = document.getElementById('sqc-friends')
    var grid = document.getElementById('home-friends-grid')
    if (!band && !grid) return

    var API = 'https://tfbnqvhtevkaimsewnbt.supabase.co/functions/v1/comments'
    var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
    function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ESC[c] }) }
    function pickAvatar(f) {
      if (f.avatar) return f.avatar
      try { return new URL('/favicon.ico', f.url).toString() } catch (e) { return '/images/brand/avatar.jpg' }
    }

    function cardHtml(f) {
      return '<a class="sqc-lcard" href="' + esc(f.url) + '" target="_blank" rel="noopener noreferrer" title="' + esc(f.desc || f.name) + '">'
        + '<img class="sqc-lav" src="' + esc(pickAvatar(f)) + '" alt="' + esc(f.name) + '" loading="lazy" onerror="this.src=\'/images/brand/avatar.jpg\'">'
        + '<span class="sqc-ltext"><b>' + esc(f.name) + '</b>' + (f.desc ? '<em>' + esc(f.desc) + '</em>' : '') + '</span>'
        + '<svg class="sqc-go" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7"/><path d="M9 7h8v8"/></svg>'
        + '</a>'
    }

    var APPLY = '<a class="sqc-lcard sqc-lcard-add" href="mailto:1370773709@qq.com?subject=%E7%94%B3%E8%AF%B7%E5%8F%8B%E9%93%BE" title="发邮件申请交换友链">'
      + '<span class="sqc-lav sqc-lav-add"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></span>'
      + '<span class="sqc-ltext"><b>申请友链</b><em>写信告诉我你的站点</em></span>'
      + '<svg class="sqc-go" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7"/><path d="M9 7h8v8"/></svg>'
      + '</a>'

    function rowHtml(list, reverse, dur) {
      var items = reverse ? list.slice().reverse() : list
      var cycle = items.map(cardHtml).join('') + APPLY
      var reps = Math.max(1, Math.ceil(70 / (items.length * 19)))
      var set = ''
      for (var r = 0; r < reps; r++) set += '<span class="sqc-repgroup">' + cycle + '</span>'
      return '<div class="sqc-flow sqc-flow-friends' + (reverse ? ' sqc-flow-rev sqc-flow-alt' : '') + '" style="--dur:' + dur + 's">'
        + '<div class="sqc-flow-track">'
        + '<div class="sqc-flow-set">' + set + '</div>'
        + '<div class="sqc-flow-set sqc-dup" aria-hidden="true">' + set + '</div>'
        + '</div></div>'
    }

    function renderBand(list) {
      var cnt = document.getElementById('sqc-fcount')
      if (cnt) cnt.textContent = list.length
      if (!list.length) {
        band.innerHTML = '<div class="sqc-empty">'
          + '<p class="sqc-empty-title">这里还空着</p>'
          + '<p class="sqc-empty-desc">在后台或 App 的「友链管理」里贴一个网址，标题、简介和图标会自动补全。</p>'
          + APPLY
          + '</div>'
        return
      }
      var dur = Math.max(34, (list.length + 1) * 8)
      band.innerHTML = rowHtml(list, false, dur) + rowHtml(list, true, dur)
    }

    function renderGrid(list) {
      var box = document.getElementById('home-friends')
      if (!box || !grid) return
      if (!list.length) { box.hidden = true; return }
      grid.innerHTML = list.slice(0, 3).map(function (f) {
        return '<a class="friend-item" href="' + esc(f.url) + '" target="_blank" rel="noopener">'
          + '<span class="friend-name">' + esc(f.name) + '</span>'
          + '<span class="friend-desc">' + esc(f.desc || '') + '</span>'
          + '</a>'
      }).join('')
      box.hidden = false
    }


    /* 友链：从站点图标里取一个主色，卡片背景跟着它走；取不到就按域名散列一个色相。
       取色失败是常态（对方域名基本不给 CORS），所以两条路都要能出效果。 */
    var tintCache = {}

    function hashHue(str) {
      var h = 0
      for (var i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) % 360
      return h
    }

    function hsl2rgb(h, s, l) {
      s /= 100; l /= 100
      var k = function (n) { return (n + h / 30) % 12 }
      var a = s * Math.min(l, 1 - l)
      var f = function (n) { return l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))) }
      return { r: Math.round(f(0) * 255), g: Math.round(f(8) * 255), b: Math.round(f(4) * 255) }
    }

    function fallbackColor(key) {
      return hsl2rgb(hashHue(key), 46, 52)
    }

    function dominantColor(src) {
      return new Promise(function (resolve) {
        var img = new Image()
        var settled = false
        img.crossOrigin = 'anonymous'
        img.referrerPolicy = 'no-referrer'
        var timer = setTimeout(function () {
          if (settled) return
          settled = true
          resolve(null)
        }, 2600)
        img.onload = function () {
          if (settled) return
          settled = true
          clearTimeout(timer)
          try {
            var n = 14
            var cv = document.createElement('canvas')
            cv.width = n; cv.height = n
            var ctx = cv.getContext('2d')
            ctx.drawImage(img, 0, 0, n, n)
            var data = ctx.getImageData(0, 0, n, n).data
            var r = 0, g = 0, b = 0, w = 0
            for (var i = 0; i < data.length; i += 4) {
              if (data[i + 3] < 140) continue
              var rr = data[i], gg = data[i + 1], bb = data[i + 2]
              var mx = Math.max(rr, gg, bb), mn = Math.min(rr, gg, bb)
              var sat = mx === 0 ? 0 : (mx - mn) / mx
              var lum = (rr * 0.299 + gg * 0.587 + bb * 0.114) / 255
              if (lum > 0.96 || lum < 0.04) continue
              var weight = 0.25 + sat * 2.2
              r += rr * weight; g += gg * weight; b += bb * weight; w += weight
            }
            if (!w) { resolve(null); return }
            resolve({ r: Math.round(r / w), g: Math.round(g / w), b: Math.round(b / w) })
          } catch (e) {
            resolve(null)
          }
        }
        img.onerror = function () {
          if (settled) return
          settled = true
          clearTimeout(timer)
          resolve(null)
        }
        img.src = src
      })
    }

    function paintTint(el, c) {
      if (!c) return
      el.classList.add('is-tinted')
      el.style.setProperty('--fc', c.r + ',' + c.g + ',' + c.b)
    }

    function tintCards(scope, selector) {
      if (!scope) return
      var cards = scope.querySelectorAll(selector)
      if (!cards.length) return
      var sum = { r: 0, g: 0, b: 0, n: 0 }

      cards.forEach(function (card) {
        if (card.classList.contains('sqc-lcard-add')) return
        var key = card.getAttribute('href') || card.getAttribute('data-key') || ''
        var img = card.querySelector('img')
        var paint = function (c) {
          paintTint(card, c)
          if (c) { sum.r += c.r; sum.g += c.g; sum.b += c.b; sum.n++ }
        }
        if (tintCache[key]) { paint(tintCache[key]); return }
        var seed = fallbackColor(key)
        paint(seed)                   // 先落实一个色，避免等网络时是灰白
        if (!img || !img.src) return
        dominantColor(img.src).then(function (c) {
          if (!c) { tintCache[key] = seed; return }
          tintCache[key] = c
          paintTint(card, c)
        })
      })

      // 页面上再铺一层同色系的氛围光，卡片和底色连起来
      setTimeout(function () {
        if (!sum.n) return
        document.documentElement.style.setProperty('--friends-ambient',
          Math.round(sum.r / sum.n) + ',' + Math.round(sum.g / sum.n) + ',' + Math.round(sum.b / sum.n))
        document.body.classList.add('has-friends-tint')
      }, 900)
    }

    fetch(API + '?_t=' + Date.now(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'friendlist' })
    }).then(function (r) { return r.json() }).then(function (d) {
      var list = (d && d.data) || []
      if (band) { renderBand(list); tintCards(band, '.sqc-lcard') }
      if (grid) { renderGrid(list); tintCards(grid, '.friend-item') }
    }).catch(function () {
      if (band && band.querySelector('.sqc-empty-desc')) {
        band.innerHTML = '<p class="sqc-empty-desc">友链读取失败，刷新一下再试。</p>'
      }
    })
  }

  /* ---------------- 关于：回到博客首页第一屏（把开场封面重新放出来） ---------------- */
  function registerBackTop() {
    document.addEventListener('click', function (e) {
      var a = e.target && e.target.closest ? e.target.closest('[data-top]') : null
      if (!a) return
      e.preventDefault()
      try { sessionStorage.removeItem('ysy:intro') } catch (err) { }
      var home = location.pathname === '/' || location.pathname === '/index.html'
      if (home) {
        location.reload()
      } else {
        location.assign('/')
      }
    })
  }

  /* ---------------- 浏览量：全站次数 + 每篇文章阅读数 ----------------
     走 abacus 这个免费的公共计数器，不依赖自建服务器：
       GET /hit/<ns>/<key>  计数 +1 并返回 {value}
       GET /get/<ns>/<key>  只读，未创建过会 404
     键名直接用页面路径推出来，App 端用同一套规则，两边数才是一份。 */
  function registerViews() {
    var BASE = 'https://abacus.jasoncameron.dev'
    var NS = 'zxcv10336'

    function norm(p) {
      var s = String(p || '').split('?')[0].split('#')[0]
      if (!s) s = '/'
      if (s.charAt(0) !== '/') s = '/' + s
      s = s.replace(/\/{2,}/g, '/')
      if (!/\/$/.test(s) && !/\.[a-z0-9]+$/i.test(s)) s += '/'
      return s
    }

    function keyOf(p) {
      var s = norm(p).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
      if (!s) s = 'home'
      return s.slice(0, 60)
    }

    function fmt(n) {
      n = Number(n) || 0
      if (n >= 10000) return (n / 10000).toFixed(1).replace(/\.0$/, '') + 'w'
      return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
    }

    function api(op, key) {
      return fetch(BASE + '/' + op + '/' + NS + '/' + key, { cache: 'no-store' })
        .then(function (r) { return r.ok ? r.json() : null })
        .then(function (d) { return d && typeof d.value === 'number' ? d.value : 0 })
        .catch(function () { return 0 })
    }

    function paintTotal(n) {
      document.querySelectorAll('[data-pv-total]').forEach(function (el) {
        el.textContent = fmt(n)
      })
    }

    function paintPost(path, n) {
      document.querySelectorAll('[data-pv-post]').forEach(function (el) {
        if (norm(el.getAttribute('data-pv-post')) !== path) return
        var target = el.querySelector('em') || el
        target.textContent = fmt(n)
      })
    }

    // 先把各张卡片上已有的数字铺上去（同一路径只问一次）
    var seen = {}
    Array.prototype.forEach.call(document.querySelectorAll('[data-pv-post]'), function (el) {
      var path = norm(el.getAttribute('data-pv-post'))
      if (seen[path]) return
      seen[path] = 1
      api('get', keyOf(path)).then(function (n) { paintPost(path, n) })
    })
    api('get', 'site-total').then(paintTotal)

    if (document.body.classList.contains('admin') ||
        /^\/admin(\/|$)/.test(location.pathname)) return

    var path = norm(location.pathname)
    var guard = 'ysy:pv3:' + path
    try { if (sessionStorage.getItem(guard)) return } catch (e) {}
    try { sessionStorage.setItem(guard, '1') } catch (e) {}

    api('hit', keyOf(path)).then(function (n) { paintPost(path, n) })
    api('hit', 'site-total').then(paintTotal)
  }

  /* ---------------- 邮箱：手机走系统邮件 App，电脑走 QQ 邮箱网页 ---------------- */
  function registerMail() {
    document.addEventListener('click', function (e) {
      var a = e.target && e.target.closest ? e.target.closest('[data-mail]') : null
      if (!a) return
      var ua = navigator.userAgent || ''
      var isMobile = /Android|iPhone|iPad|iPod|Mobile|HarmonyOS|MiuiBrowser/i.test(ua)
      if (isMobile) return   // 手机保持 mailto:，交给系统邮件 App
      // 桌面：把 mailto 换成 QQ 邮箱网页，让它走普通链接（不被弹窗拦截）
      a.setAttribute('href', 'https://mail.qq.com/')
      a.setAttribute('target', '_blank')
      a.setAttribute('rel', 'noopener')
    })
  }

  /* ---------------- 启动 ---------------- */
  function boot() {
    registerIntro()
    registerMotion()
    registerMusic()
    registerPalette()
    registerToolbar()
    registerHome()
    registerMail()
    registerBackTop()
    registerViews()
    registerFriends()
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot)
  else boot()
})()
