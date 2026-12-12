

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

const showThemeInfo = () => {
  console.log('%c╔╦╗┬─┐┌─┐┌─┐┌┬┐┬  ┌─┐┌┐┌┌┬┐╔╗ ┌─┐┌─┐┬┌─\n ║║├┬┘├┤ ├─┤││││  ├─┤│││ ││╠╩╗│ ││ │├┴┐\n═╩╝┴└─└─┘┴ ┴┴ ┴┴─┘┴ ┴┘└┘─┴┘╚═╝└─┘└─┘┴ ┴', 'background: #18181b;color: #fff;font-weight: bold', `hexo-theme-dreamlandbook® v1.0.0 contributed by LittleDreamLand﹢.`)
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
const copyToClipboard = (text) => {
  const fallback = () => {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.top = '0'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    ta.setSelectionRange(0, text.length)
    try { document.execCommand('copy') } catch (err) { /* ignore */ }
    document.body.removeChild(ta)
    return Promise.resolve()
  }
  if (navigator.clipboard && window.isSecureContext) {
    return navigator.clipboard.writeText(text).catch(fallback)
  }
  return fallback()
}

const registerShare = () => {
  const wrap = document.getElementById('post-share')
  if (!wrap) return
  const url = wrap.dataset.url || location.href
  const title = wrap.dataset.title || document.title
  wrap.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-share]')
    if (!btn) return
    const type = btn.dataset.share
    if (type === 'system' && navigator.share) {
      navigator.share({ title: title, url: url }).catch(() => { })
      return
    }
    copyToClipboard(url).then(() => {
      dlf.toast('链接已复制', 'default', 'ri-link')
    })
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
  showThemeInfo();
  registerGoTop();
  preventTouchGesture()
  GLOBAL_CONFIG.comment && initComment();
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
