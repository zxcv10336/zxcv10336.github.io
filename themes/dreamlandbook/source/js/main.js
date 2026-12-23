

// go top
// 文章标题滚出视口后，顶栏淡入当前文章标题
const registerHeaderPageTitle = () => {
  const target = document.getElementById('article-title')
  if (!target) return
  new IntersectionObserver((entries) => {
    if (entries[0].intersectionRatio <= 0) {
      $("#header-title").css("opacity", "1").css("transform", "translate(0, 0)").css("transition", "all 0.3s")
    } else {
      $("#header-title").css("opacity", "0").css("transform", "translate(0, -100%)").css("transition", "all 0.3s")
    }
  }).observe(target, { threshold: 0 })
}

const registerGoTop = () => {
  $(window).scroll(function () {
    if ($(window).scrollTop() > 200) {
      $("#go-top")
        .css("opacity", "1")
        .css("transform", "translateX(0) rotate(0)")
        .css("transition", "all 0.3s");
    } else {
      $("#go-top")
        .css("opacity", "0")
        .css("transform", "translateX(50px) rotate(180deg)")
        .css("transition", "all 0.3s");
    }
  });
  $("#go-top").click(function () {
    $("html,body").animate({ scrollTop: 0 }, 500);
  });
}

// copy code
const registerCopyCode = () => {
  $("figure.highlight").each(function () {
    const copyIcon = $(
      "<i class=\"ri-file-copy-line\" title=\"复制代码\"></i>"
    );
    const leftOffset = 25;
    // set style
    $(copyIcon).css("position", "absolute");
    $(copyIcon).css("right", 'calc(1em + 10px)');
    $(copyIcon).css("top", "15px");
    $(copyIcon).css("cursor", "pointer");
    $(copyIcon).css("font-style", "normal");
    // add icon
    $(this).append(copyIcon);
    // copy code
    $(copyIcon).click(function () {
      // .code .line
      const code = [...$(this).parent().find(".code .line")]
        .map((line) => line.innerText)
        .join("\n");
      // begin copy
      const textarea = document.createElement("textarea");
      textarea.value = code;
      document.body.appendChild(textarea);
      textarea.select();
      if (document.queryCommandSupported && document.queryCommandSupported('copy')) {
        document.execCommand("copy");
        dlf.toast(GLOBAL_CONFIG.copy.success, "default", "ri-file-copy-2-fill")
      } else {
        dlf.toast(GLOBAL_CONFIG.copy.noSupport)
      }
      document.body.removeChild(textarea);
      var ta = document.createElement("textarea");
      ta.style.top = window.scrollY + "px"; // Prevent page scrolling
      ta.style.position = "absolute";
      ta.style.opacity = "0";
      ta.readOnly = true;
      ta.value = code;
      document.body.append(ta);
      const selection = document.getSelection();
      const selected =
        selection.rangeCount > 0 ? selection.getRangeAt(0) : false;
      ta.select();
      ta.setSelectionRange(0, code.length);
      ta.readOnly = false;
      var result = document.execCommand("copy");
      // change icon
      $(this).attr("class", result ? "ri-check-fill" : "ri-close-fill");
      ta.blur(); // For iOS
      // blur
      $(copyIcon).blur();
      if (selected) {
        selection.removeAllRanges();
        selection.addRange(selected);
      }
      document.body.removeChild(ta);
      // setTimeout change icon
      setTimeout(() => {
        $(this).attr("class", "ri-file-copy-line");
      }, 1000); // 1s
    });

    // listen overflow-x change icon left
    $(this).scroll(function () {
      const scrollLeft = $(this).scrollLeft();
      const iconLeft = $(this).width() - leftOffset + scrollLeft;
      if (iconLeft > 0) {
        $(copyIcon).css("left", `${iconLeft}px`);
      }
    });
  });
}

const preventTouchGesture = () => {
  // 阻止双指放大页面
  document.addEventListener("gesturestart", function (event) {
    event.preventDefault();
  });
}

/**
 * 複製時加上版權信息
 */
const addCopyright = () => {
  const copyright = GLOBAL_CONFIG.copyright
  document.body.oncopy = (e) => {
    e.preventDefault()
    let textFont; const copyFont = window.getSelection(0).toString()
    if (copyFont.length > copyright.limitCount) {
      textFont = copyFont + '\n' + '\n' + '\n' +
        copyright.languages.author + '\n' +
        copyright.languages.link + window.location.href + '\n' +
        copyright.languages.source + '\n' +
        copyright.languages.info
    } else {
      textFont = copyFont
    }
    dlf.toast(GLOBAL_CONFIG.copy.success, "default", "ri-file-copy-line")
    if (e.clipboardData) {
      return e.clipboardData.setData('text', textFont)
    } else {
      return window.clipboardData.setData('text', textFont)
    }
  }
}


// ---------- 阅读进度条 ----------
const registerReadingProgress = () => {
  const bar = document.querySelector('#reading-progress > i')
  const article = document.querySelector('article.post-content')
  if (!bar || !article) return
  const update = () => {
    const rect = article.getBoundingClientRect()
    const total = rect.height - window.innerHeight + 160
    const passed = 160 - rect.top
    const p = total > 0 ? Math.min(1, Math.max(0, passed / total)) : 0
    bar.style.width = (p * 100).toFixed(2) + '%'
  }
  update()
  window.addEventListener('scroll', update, { passive: true })
  window.addEventListener('resize', update)
}

// ---------- 正文图片灯箱 ----------
const registerImageViewer = () => {
  const article = document.querySelector('article.post-content')
  if (!article) return
  let viewer = null

  const close = () => {
    if (!viewer) return
    const node = viewer
    viewer = null
    node.classList.remove('is-open')
    document.documentElement.style.overflow = ''
    setTimeout(() => node.remove(), 220)
  }

  const open = (src, alt) => {
    if (!viewer) {
      viewer = document.createElement('div')
      viewer.className = 'img-viewer'
      viewer.innerHTML =
        '<img alt="">' +
        '<div class="viewer-bar">' +
        '<a class="viewer-btn" target="_blank" rel="noopener noreferrer"><i class="ri-external-link-line"></i><span>原图</span></a>' +
        '<button class="viewer-btn" type="button"><i class="ri-close-line"></i><span>关闭</span></button>' +
        '</div>'
      document.body.appendChild(viewer)
      viewer.addEventListener('click', (e) => {
        if (e.target === viewer || e.target.closest('button')) close()
      })
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') close()
      })
    }
    viewer.querySelector('img').src = src
    viewer.querySelector('img').alt = alt || ''
    viewer.querySelector('a').href = src
    viewer.classList.add('is-open')
    document.documentElement.style.overflow = 'hidden'
  }

  article.addEventListener('click', (e) => {
    const img = e.target.closest('img')
    if (!img || img.closest('.img-viewer') || img.dataset.noViewer !== undefined) return
    e.preventDefault()
    open(img.currentSrc || img.src, img.alt)
  })
}

// ---------- 分享 ----------
// 复制文本：优先 Clipboard API，失败退 document.execCommand，仍失败返回 false 由调用方提示手动复制
const copyToClipboard = async (text) => {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch (err) { /* 权限或用户手势不足，继续走兜底 */ }
  }
  let ok = false
  const ta = document.createElement('textarea')
  ta.value = text
  ta.setAttribute('readonly', '')
  ta.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;'
  document.body.appendChild(ta)
  try {
    ta.focus()
    ta.select()
    ta.setSelectionRange(0, text.length)
    ok = document.execCommand('copy')
  } catch (err) { ok = false }
  document.body.removeChild(ta)
  return ok
}

// 自动化复制被浏览器拒绝时，弹出可长按选中复制的面板
const showManualCopy = (text) => {
  let old = document.getElementById('copy-fallback')
  if (old) old.remove()
  const wrap = document.createElement('div')
  wrap.id = 'copy-fallback'
  wrap.className = 'copy-fallback'
  wrap.innerHTML = '<div class="copy-fallback-mask" data-cf-close></div>' +
    '<div class="copy-fallback-panel">' +
    '<p class="copy-fallback-title">浏览器限制了自动复制</p>' +
    '<p class="copy-fallback-tip">长按下面的链接，选择「复制」即可</p>' +
    '<input class="copy-fallback-input" readonly value="' + text.replace(/"/g, '&quot;') + '">' +
    '<div class="copy-fallback-actions">' +
    '<button type="button" data-cf-retry>再试一次</button>' +
    '<button type="button" data-cf-close class="is-primary">知道了</button>' +
    '</div></div>'
  document.body.appendChild(wrap)
  const input = wrap.querySelector('.copy-fallback-input')
  setTimeout(() => { input.focus(); input.select() }, 30)
  wrap.addEventListener('click', async (e) => {
    if (e.target.closest('[data-cf-close]')) { wrap.remove(); return }
    if (e.target.closest('[data-cf-retry]')) {
      input.select()
      let ok = false
      try { ok = document.execCommand('copy') } catch (err) { ok = false }
      if (!ok) {
        try { await navigator.clipboard.writeText(text); ok = true } catch (err) { ok = false }
      }
      if (ok) {
        wrap.remove()
        dlf.toast('链接已复制', 'default', 'ri-link')
      } else {
        dlf.toast('请长按链接手动复制', 'default', 'ri-information-line')
      }
    }
  })
}

const flashButton = (btn, text) => {
  if (!btn || btn.dataset.flashing) return
  const html = btn.innerHTML
  btn.dataset.flashing = '1'
  btn.innerHTML = '<i class="ri-check-line"></i>' + text
  setTimeout(() => {
    btn.innerHTML = html
    delete btn.dataset.flashing
  }, 1500)
}

/**
 * 分享面板：不指望系统 share 一个通道——桌面浏览器没有，微信内置也不给。
 * 面板里给能真点得动的：复制、微信提示、微博、QQ、Telegram、X，有系统分享再挂一个。
 */
const openShareSheet = (url, title) => {
  const u = encodeURIComponent(url)
  const t = encodeURIComponent(title)
  const inWechat = /MicroMessenger/i.test(navigator.userAgent)

  const acts = [
    { act: 'poster', icon: 'ri-image-line', label: '图片卡' },
    { act: 'copy', icon: 'ri-link', label: '复制链接' },
    { act: 'copyall', icon: 'ri-file-copy-2-line', label: '标题+链接' },
    { act: 'wechat', icon: 'ri-wechat-fill', label: '微信' }
  ]
  if (navigator.share) acts.push({ act: 'system', icon: 'ri-share-forward-line', label: '系统分享' })

  const outs = [
    { href: 'https://service.weibo.com/share/share.php?url=' + u + '&title=' + t, icon: 'ri-weibo-fill', label: '微博' },
    { href: 'https://connect.qq.com/widget/shareqq/index.html?url=' + u + '&title=' + t, icon: 'ri-qq-fill', label: 'QQ' },
    { href: 'https://t.me/share/url?url=' + u + '&text=' + t, icon: 'ri-telegram-fill', label: 'TG' },
    { href: 'https://twitter.com/intent/tweet?url=' + u + '&text=' + t, icon: 'ri-twitter-fill', label: 'X' }
  ]

  const cell = (a) => '<button type="button" class="share-cell" data-act="' + a.act + '">' +
    '<span class="share-ico"><i class="' + a.icon + '"></i></span><em>' + a.label + '</em></button>'
  const linkCell = (a) => '<a class="share-cell" href="' + a.href + '" target="_blank" rel="noopener nofollow">' +
    '<span class="share-ico"><i class="' + a.icon + '"></i></span><em>' + a.label + '</em></a>'

  const wrap = document.createElement('div')
  wrap.className = 'ysy-modal'
  wrap.innerHTML = '<div class="ysy-modal-mask" data-close></div>' +
    '<div class="ysy-modal-panel" role="dialog" aria-modal="true" aria-label="分享这篇文章">' +
    '<h3 class="ysy-modal-title">分享这篇文章</h3>' +
    '<p class="ysy-modal-sub">' + (inWechat ? '微信里请点右上角 ⋯ 转发给朋友或朋友圈' : '发张图比发链接好看：图片卡每次配色都不同') + '</p>' +
    '<div class="share-grid">' + acts.map(cell).join('') + outs.map(linkCell).join('') + '</div>' +
    '<p class="ysy-modal-tip">' + url + '</p>' +
    '<div class="ysy-modal-actions"><button type="button" data-close>关闭</button></div>' +
    '</div>'
  document.body.appendChild(wrap)
  const raf = window.requestAnimationFrame || ((f) => setTimeout(f, 16))
  raf(() => wrap.classList.add('is-open'))
  const close = () => {
    wrap.classList.remove('is-open')
    setTimeout(() => wrap.remove(), 280)
  }
  wrap.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) { close(); return }
    const btn = e.target.closest('[data-act]')
    if (!btn) return
    const act = btn.dataset.act
    if (act === 'poster') {
      // 海报的手艺在 live.js 里（canvas 合成 + 换一张 + 分享图片），这里只负责把入口接上
      const posterBtn = document.querySelector('#post-share [data-act="poster"]')
      close()
      if (posterBtn) {
        posterBtn.click()
      } else {
        dlf.toast('海报组件没加载，刷新一下再试', 'default', 'ri-image-line')
      }
      return
    }
    if (act === 'copy' || act === 'copyall' || act === 'wechat') {
      const text = act === 'copyall' ? title + '\n' + url : url
      copyToClipboard(text).then((ok) => {
        if (!ok) { showManualCopy(text); return }
        if (act === 'wechat') {
          dlf.toast(inWechat ? '链接已复制，也可以点右上角 ⋯ 直接转发' : '链接已复制，去微信粘贴给朋友', 'default', 'ri-wechat-fill')
        } else {
          dlf.toast(act === 'copyall' ? '标题和链接都复制了' : '链接已复制', 'default', 'ri-link')
        }
        close()
      })
      return
    }
    if (act === 'system') {
      navigator.share({ title: title, text: title, url: url }).then(close).catch((err) => {
        if (err && (err.name === 'AbortError' || err.name === 'NotAllowedError')) return
        close()
        showManualCopy(url)
      })
    }
  })
}

const registerShare = () => {
  const wrap = document.getElementById('post-share')
  if (!wrap) return
  const url = wrap.dataset.url || location.href
  const title = wrap.dataset.title || document.title

  wrap.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-share]')
    if (!btn) return
    openShareSheet(url, title)
  })
}

// ---------- Service Worker ----------
const registerServiceWorker = () => {
  if (!('serviceWorker' in navigator)) return
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => { })
  })
}

$(document).ready(function () {
  registerGoTop();
  preventTouchGesture()
  GLOBAL_CONFIG.copyright && addCopyright();
  if ($("#article-title").length > 0) {
    registerHeaderPageTitle();
    registerCopyCode();
    registerReadingProgress();
    registerImageViewer();
    registerShare();
  }
  registerServiceWorker();
});
