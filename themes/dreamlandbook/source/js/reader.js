/* 阅读增强：灯箱、图片下载、代码复制、阅读进度条。
 * 不依赖任何库；只作用于文章正文，首页与后台不受影响。
 */
(function () {
  'use strict';

  function ready(fn) {
    if (document.readyState !== 'loading') fn();
    else document.addEventListener('DOMContentLoaded', fn);
  }

  var lbReady = false;

  /* 全站共用的看图灯箱：文章配图、说说配图、转发配图点开都是这一个，
   * 同一组图片能左右翻，底部直接保存原图。 */
  function setupLightbox() {
    if (lbReady || !document.body) return;
    lbReady = true;
    var box = document.createElement('div');
    box.className = 'sq-lightbox';
    box.innerHTML =
      '<button class="sq-lightbox-close" aria-label="关闭">×</button>' +
      '<button class="sq-lightbox-prev" aria-label="上一张">‹</button>' +
      '<img alt="">' +
      '<button class="sq-lightbox-next" aria-label="下一张">›</button>' +
      '<div class="sq-lightbox-bar">' +
      '  <span class="sq-lightbox-count"></span>' +
      '  <a class="sq-lightbox-dl" download>保存图片</a>' +
      '  <button class="sq-lightbox-open">新窗口打开</button>' +
      '</div>';
    document.body.appendChild(box);

    var big = box.querySelector('img');
    var dl = box.querySelector('.sq-lightbox-dl');
    var openBtn = box.querySelector('.sq-lightbox-open');
    var counter = box.querySelector('.sq-lightbox-count');
    var prev = box.querySelector('.sq-lightbox-prev');
    var next = box.querySelector('.sq-lightbox-next');
    var list = [], cur = 0;

    function paint() {
      var src = list[cur] || '';
      big.src = src;
      dl.href = src;
      dl.setAttribute('download', 'image-' + (cur + 1));
      openBtn.onclick = function () { window.open(src, '_blank', 'noopener'); };
      counter.textContent = list.length > 1 ? (cur + 1) + ' / ' + list.length : '';
      prev.style.display = list.length > 1 ? '' : 'none';
      next.style.display = list.length > 1 ? '' : 'none';
    }

    function open(urls, idx) {
      list = (urls || []).filter(Boolean);
      if (!list.length) return;
      cur = Math.max(0, Math.min(idx || 0, list.length - 1));
      paint();
      box.classList.add('on');
      document.documentElement.style.overflow = 'hidden';
    }

    function go(step) {
      if (list.length < 2) return;
      cur = (cur + step + list.length) % list.length;
      paint();
    }

    function close() {
      box.classList.remove('on');
      document.documentElement.style.overflow = '';
    }

    window.SqLightbox = { open: open, close: close };

    prev.addEventListener('click', function (e) { e.stopPropagation(); go(-1); });
    next.addEventListener('click', function (e) { e.stopPropagation(); go(1); });
    box.addEventListener('click', function (e) { if (e.target === box) close(); });
    box.querySelector('.sq-lightbox-close').addEventListener('click', close);
    document.addEventListener('keydown', function (e) {
      if (!box.classList.contains('on')) return;
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === 'ArrowRight') go(1);
    });

    /* 手机上手势：左右滑翻页，往下滑关闭 */
    var sx = 0, sy = 0, tracking = false;
    box.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1) return;
      tracking = true;
      sx = e.touches[0].clientX;
      sy = e.touches[0].clientY;
    }, { passive: true });
    box.addEventListener('touchend', function (e) {
      if (!tracking) return;
      tracking = false;
      var t = e.changedTouches[0];
      var dx = t.clientX - sx, dy = t.clientY - sy;
      if (Math.abs(dx) > 46 && Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? 1 : -1);
      else if (dy > 90 && Math.abs(dy) > Math.abs(dx)) close();
    }, { passive: true });

    /* 全站委托：正文、说说、转发里的配图都走这里，头像不参与 */
    document.addEventListener('click', function (e) {
      var img = e.target && e.target.closest ? e.target.closest('img') : null;
      if (!img || box.contains(img)) return;
      if (img.className && /(^|\s)sqc-(mom|fl|up)-av/.test(img.className)) return;
      var scope = img.closest('.post-content, .sqc-mom-figs, .sqc-mom-fwd-figs, .sqc-fwd-figs');
      if (!scope) return;
      var all = [].filter.call(scope.querySelectorAll('img'), function (el) {
        return !(el.className && /(^|\s)sqc-(mom|fl|up)-av/.test(el.className));
      });
      var at = all.indexOf(img);
      open(all.map(function (el) { return el.currentSrc || el.src; }), at < 0 ? 0 : at);
      e.preventDefault();
    });
  }

  ready(function () {
    setupLightbox();

    /* ---------- 0. 页脚「随便走走」：从站内文章里随机抽一篇 ---------- */
    var rnd = document.querySelector('[data-random]');
    if (rnd) {
      rnd.addEventListener('click', function (e) {
        e.preventDefault();
        fetch('/search.json')
          .then(function (r) { return r.json(); })
          .then(function (list) {
            if (!list || !list.length) { location.href = '/'; return; }
            var p = list[Math.floor(Math.random() * list.length)];
            location.href = p.url;
          })
          .catch(function () { location.href = '/'; });
      });
    }

    /* ---------- 0.5 文章目录：宽屏浮在正文右侧，窄屏收进正文顶部一张可折叠的卡 ---------- */
    (function buildToc() {
      var body = document.querySelector('.post-content');
      if (!body) return;
      var hs = body.querySelectorAll('h2, h3');
      if (hs.length < 3) return;

      var jump = function (h) {
        h.scrollIntoView({ behavior: 'smooth', block: 'start' });
        history.replaceState(null, '', '#' + h.id);
      };

      // 宽屏：右侧浮层（CSS 里 1600 以上才显示）
      var nav = document.createElement('nav');
      nav.className = 'sqc-toc';
      var title = document.createElement('p');
      title.className = 'sqc-toc-title';
      title.textContent = '目录';
      nav.appendChild(title);
      var ul = document.createElement('ul');
      nav.appendChild(ul);

      // 窄屏：正文顶部一张折叠卡，别再去挤正文两侧
      var det = document.createElement('details');
      det.className = 'sqc-toc-inline';
      var sum = document.createElement('summary');
      sum.textContent = '本文目录 · ' + hs.length + ' 节';
      det.appendChild(sum);
      var ul2 = document.createElement('ul');
      det.appendChild(ul2);

      var links = [];
      Array.prototype.forEach.call(hs, function (h, i) {
        if (!h.id) h.id = 'toc-' + i;
        var lv = h.tagName === 'H3' ? 'lv3' : 'lv2';
        [[ul, links], [ul2, null]].forEach(function (pair) {
          var li = document.createElement('li');
          li.className = lv;
          var a = document.createElement('a');
          a.href = '#' + h.id;
          a.textContent = h.textContent.trim();
          a.addEventListener('click', function (e) {
            e.preventDefault();
            jump(h);
          });
          li.appendChild(a);
          pair[0].appendChild(li);
          if (pair[1]) pair[1].push(a);
        });
      });

      document.body.appendChild(nav);
      if (body.firstChild) body.insertBefore(det, body.firstChild);
      else body.appendChild(det);

      // 浮层里跟着滚动高亮当前一节
      var onScroll = function () {
        var cur = 0;
        for (var i = 0; i < hs.length; i++) {
          if (hs[i].getBoundingClientRect().top < 120) cur = i;
        }
        links.forEach(function (a, i) { a.classList.toggle('on', i === cur); });
      };
      document.addEventListener('scroll', onScroll, { passive: true });
      onScroll();
    })();

    /* ---------- 1. 阅读进度条 ---------- */
    var bar = document.createElement('div');
    bar.className = 'sq-reader-bar';
    var article = document.querySelector('.post-content');
    if (article) {
      document.body.appendChild(bar);
      var tick = function () {
        var rect = article.getBoundingClientRect();
        var total = rect.height - window.innerHeight;
        var done = Math.min(Math.max(-rect.top, 0), Math.max(total, 1));
        bar.style.width = (total > 0 ? (done / total) * 100 : 0) + '%';
      };
      window.addEventListener('scroll', tick, { passive: true });
      window.addEventListener('resize', tick);
      tick();
    }

    if (!article) return;

    /* ---------- 2. 表格包一层，手机上横向滑 ---------- */
    Array.prototype.forEach.call(article.querySelectorAll('table'), function (t) {
      if (t.parentNode && t.parentNode.classList && t.parentNode.classList.contains('table-wrap')) return;
      var wrap = document.createElement('div');
      wrap.className = 'table-wrap';
      t.parentNode.insertBefore(wrap, t);
      wrap.appendChild(t);
    });

    /* ---------- 3. 图片灯箱 ---------- */
    // 灯箱在 ready() 开头就建好了（文章页和说说页共用同一个），这里不再重复创建

    /* ---------- 4. 代码块一键复制 ---------- */
    Array.prototype.forEach.call(article.querySelectorAll('pre'), function (pre) {
      // 行号列里的 pre 不算代码块，否则每个代码块会冒出两个「复制」
      if (pre.closest && pre.closest('td.gutter')) return;
      // 按钮挂到整张卡片（figure.highlight）右上角，横向滚动时不跟着跑
      var host = (pre.closest && pre.closest('figure.highlight')) || pre;
      if (host !== pre && host.querySelector('.sq-copy-btn')) return;
      var btn = document.createElement('button');
      btn.className = 'sq-copy-btn';
      btn.type = 'button';
      btn.textContent = '复制';
      btn.addEventListener('click', function () {
        var code = pre.querySelector('code');
        var text = code ? code.innerText : pre.innerText;
        var done = function () {
          btn.textContent = '已复制';
          setTimeout(function () { btn.textContent = '复制'; }, 1600);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(done, fallback);
        } else {
          fallback();
        }
        function fallback() {
          var ta = document.createElement('textarea');
          ta.value = text;
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          try { document.execCommand('copy'); done(); } catch (e) { btn.textContent = '复制失败'; }
          document.body.removeChild(ta);
        }
      });
      host.appendChild(btn);
    });
  });
})();
