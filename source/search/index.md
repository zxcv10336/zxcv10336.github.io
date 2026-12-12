---
title: 搜索
date: 2026-12-12 09:10:00
comments: false
---

<div class="not-prose" id="site-search">
  <div class="relative">
    <i class="ri-search-line absolute left-4 top-1/2 -translate-y-1/2 text-gray-400"></i>
    <input id="search-input" type="search" autocomplete="off" placeholder="搜索标题、标签或正文…"
           class="w-full rounded-xl border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 py-3 pl-11 pr-4 text-base outline-none focus:border-[color:var(--roy-theme)] transition-colors">
  </div>
  <p class="mt-3 text-sm text-gray-400">
    共 <span id="search-total">0</span> 篇文章，输入关键词开始搜索；支持按标签和分类过滤，结果按发布时间倒序。
  </p>
  <div id="search-results" class="mt-6"></div>
</div>

<style>
  #site-search .hit { display:block; padding:1rem 0; border-bottom:1px solid rgba(128,128,128,.15); }
  #site-search .hit:last-child { border-bottom:0; }
  #site-search .hit h3 { font-size:1.05rem; font-weight:700; line-height:1.5; margin:0 0 .35rem; }
  #site-search .hit .meta { font-size:.78rem; color:#8a8a8a; display:flex; flex-wrap:wrap; gap:.5rem; }
  #site-search .hit .excerpt { font-size:.9rem; color:#555; margin-top:.4rem; line-height:1.7; }
  .dark #site-search .hit .excerpt { color:#c7c7c7; }
  #site-search .hit mark { background:rgba(24,24,27,.14); color:inherit; padding:0 .1em; border-radius:2px; }
  #site-search .empty { padding:2rem 0; text-align:center; color:#8a8a8a; }
</style>

<script>
(function () {
  var input = document.getElementById('search-input');
  var box = document.getElementById('search-results');
  var total = document.getElementById('search-total');
  var cache = null;
  var loading = false;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  function mark(text, q) {
    if (!q) return esc(text);
    var i = text.toLowerCase().indexOf(q);
    if (i < 0) return esc(text);
    return esc(text.slice(0, i)) + '<mark>' + esc(text.slice(i, i + q.length)) + '</mark>' + esc(text.slice(i + q.length));
  }

  function snippet(text, q) {
    if (!text) return '';
    var i = q ? text.toLowerCase().indexOf(q) : -1;
    if (i < 0) return esc(text.slice(0, 120)) + (text.length > 120 ? '…' : '');
    var start = Math.max(0, i - 40);
    var end = Math.min(text.length, i + q.length + 80);
    return (start > 0 ? '…' : '') + mark(text.slice(start, end), q) + (end < text.length ? '…' : '');
  }

  function render(q) {
    if (!cache) return;
    q = (q || '').trim().toLowerCase();
    var list = cache;
    if (q) {
      list = cache.filter(function (p) {
        return (p.title + ' ' + p.tags.join(' ') + ' ' + p.categories.join(' ') + ' ' + p.text)
          .toLowerCase().indexOf(q) >= 0;
      });
    }
    total.textContent = list.length;
    if (!list.length) {
      box.innerHTML = '<p class="empty">没有找到匹配的文章，换个关键词试试。</p>';
      return;
    }
    box.innerHTML = list.map(function (p) {
      var meta = [p.date].concat(p.categories, p.tags.map(function (t) { return '#' + t; })).filter(Boolean).join(' · ');
      return '<a class="hit no-a-hover" href="' + p.url + '">'
        + '<h3>' + (q ? mark(p.title, q) : esc(p.title)) + '</h3>'
        + '<div class="meta">' + esc(meta) + '</div>'
        + '<div class="excerpt">' + snippet(p.text, q) + '</div>'
        + '</a>';
    }).join('');
  }

  function load(cb) {
    if (cache) return cb();
    if (loading) return;
    loading = true;
    fetch('/search.json', { cache: 'no-cache' })
      .then(function (r) { return r.json(); })
      .then(function (data) { cache = data || []; loading = false; cb(); })
      .catch(function () {
        loading = false;
        box.innerHTML = '<p class="empty">索引加载失败，请刷新页面重试。</p>';
      });
  }

  var timer;
  input.addEventListener('input', function () {
    clearTimeout(timer);
    var q = input.value;
    timer = setTimeout(function () { render(q); }, 120);
  });

  load(function () {
    var q = new URLSearchParams(location.search).get('q') || '';
    if (q) input.value = q;
    render(q);
    input.focus();
  });

  // 快捷键：/ 聚焦搜索框，Esc 清空并退出
  document.addEventListener('keydown', function (e) {
    var tag = (document.activeElement && document.activeElement.tagName) || '';
    var typing = tag === 'INPUT' || tag === 'TEXTAREA';
    if (e.key === '/' && !typing) {
      e.preventDefault();
      input.focus();
      input.select();
    } else if (e.key === 'Escape' && document.activeElement === input) {
      input.value = '';
      render('');
      input.blur();
    }
  });
})();
</script>
