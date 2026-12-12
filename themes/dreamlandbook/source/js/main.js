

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
  console.log('%c╔╦╗┬─┐┌─┐┌─┐┌┬┐┬  ┌─┐┌┐┌┌┬┐╔╗ ┌─┐┌─┐┬┌─\n ║║├┬┘├┤ ├─┤││││  ├─┤│││ ││╠╩╗│ ││ │├┴┐\n═╩╝┴└─└─┘┴ ┴┴ ┴┴─┘┴ ┴┘└┘─┴┘╚═╝└─┘└─┘┴ ┴', 'background: #009688;color: #fff;font-weight: bold', `hexo-theme-dreamlandbook® v1.0.0 contributed by LittleDreamLand﹢.`)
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
  }
});
