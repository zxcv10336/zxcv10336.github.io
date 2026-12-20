/* 阅读增强：灯箱、图片下载、代码复制、阅读进度条。
 * 不依赖任何库；只作用于文章正文，首页与后台不受影响。
 */
(function () {
  'use strict';

  function ready(fn) {
    if (document.readyState !== 'loading') fn();
    else document.addEventListener('DOMContentLoaded', fn);
  }

  ready(function () {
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

    /* ---------- 0.5 文章目录：桌面右侧浮起，长文先看结构再决定从哪读 ---------- */
    (function buildToc() {
      var body = document.querySelector('.post-content');
      if (!body) return;
      var hs = body.querySelectorAll('h2, h3');
      if (hs.length < 3) return;
      var nav = document.createElement('nav');
      nav.className = 'sqc-toc';
      var title = document.createElement('p');
      title.className = 'sqc-toc-title';
      title.textContent = '目录';
      nav.appendChild(title);
      var ul = document.createElement('ul');
      nav.appendChild(ul);
      var links = [];
      Array.prototype.forEach.call(hs, function (h, i) {
        if (!h.id) h.id = 'toc-' + i;
        var li = document.createElement('li');
        li.className = h.tagName === 'H3' ? 'lv3' : 'lv2';
        var a = document.createElement('a');
        a.href = '#' + h.id;
        a.textContent = h.textContent.trim();
        a.addEventListener('click', function (e) {
          e.preventDefault();
          h.scrollIntoView({ behavior: 'smooth', block: 'start' });
          history.replaceState(null, '', '#' + h.id);
        });
        li.appendChild(a);
        ul.appendChild(li);
        links.push(a);
      });
      document.body.appendChild(nav);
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
    var box = document.createElement('div');
    box.className = 'sq-lightbox';
    box.innerHTML =
      '<button class="sq-lightbox-close" aria-label="关闭">×</button>' +
      '<img alt="">' +
      '<div class="sq-lightbox-bar">' +
      '  <a class="sq-lightbox-dl" download>保存图片</a>' +
      '  <button class="sq-lightbox-open">新窗口打开</button>' +
      '</div>';
    document.body.appendChild(box);

    var big = box.querySelector('img');
    var dl = box.querySelector('.sq-lightbox-dl');
    var openBtn = box.querySelector('.sq-lightbox-open');

    function close() {
      box.classList.remove('on');
      document.documentElement.style.overflow = '';
    }

    function show(src, alt) {
      big.src = src;
      big.alt = alt || '';
      dl.href = src;
      dl.setAttribute('download', (alt || 'image').slice(0, 40));
      openBtn.onclick = function () { window.open(src, '_blank', 'noopener'); };
      box.classList.add('on');
      document.documentElement.style.overflow = 'hidden';
    }

    box.addEventListener('click', function (e) {
      if (e.target === box) close();
    });
    box.querySelector('.sq-lightbox-close').addEventListener('click', close);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') close();
    });

    Array.prototype.forEach.call(article.querySelectorAll('img'), function (img) {
      if (img.closest('a') && img.closest('a').getAttribute('href')) return;
      img.addEventListener('click', function () {
        show(img.currentSrc || img.src, img.alt);
      });
    });

    /* ---------- 4. 代码块一键复制 ---------- */
    Array.prototype.forEach.call(article.querySelectorAll('pre'), function (pre) {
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
      (pre.parentNode && pre.parentNode.classList && pre.parentNode.classList.contains('highlight')
        ? pre.parentNode : pre).appendChild(btn);
    });
  });
})();
