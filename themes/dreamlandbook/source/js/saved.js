/* 收藏夹：只读 localStorage 里 ysy:collect 这一份数据，不上传、不联网。 */
(function () {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function when(ts) {
    if (!ts) return '';
    var d = new Date(ts);
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  function read() {
    try {
      var v = JSON.parse(localStorage.getItem('ysy:collect') || '[]');
      return Array.isArray(v) ? v : [];
    } catch (e) {
      return [];
    }
  }

  function save(list) {
    try { localStorage.setItem('ysy:collect', JSON.stringify(list)); } catch (e) { }
  }

  function render() {
    var box = document.getElementById('saved-list');
    if (!box) return;
    var list = read().filter(function (i) { return i && i.url && i.title; });
    var count = document.getElementById('saved-count');
    if (count) count.textContent = String(list.length);
    if (!list.length) {
      box.innerHTML = '<p class="sqc-empty-desc">还没有收藏。去<a href="/">首页</a>随便翻一篇，读着顺手就点一下底部的「收藏」。</p>';
      return;
    }
    box.innerHTML = '<div class="saved-grid">' + list.map(function (i, idx) {
      return '<article class="saved-item">' +
        '<a class="saved-link" href="' + esc(i.url) + '">' +
        '<span class="saved-title">' + esc(i.title) + '</span>' +
        '<span class="saved-time">收藏于 ' + when(i.time) + '</span>' +
        '</a>' +
        '<button type="button" class="saved-del" data-idx="' + idx + '" aria-label="移出收藏">✕</button>' +
        '</article>';
    }).join('') + '</div>';

    if (!box.dataset.bound) {
      box.dataset.bound = '1';
      box.addEventListener('click', onDelete);
    }
  }

  function onDelete(e) {
    var box = document.getElementById('saved-list');
    {
      var btn = e.target.closest ? e.target.closest('.saved-del') : null;
      if (!btn || !box) return;
      var i = Number(btn.dataset.idx);
      var now = read().filter(function (x) { return x && x.url && x.title; });
      if (i >= 0 && i < now.length) {
        now.splice(i, 1);
        save(now);
        render();
      }
    }
  }

  if (document.readyState !== 'loading') render();
  else document.addEventListener('DOMContentLoaded', render);
})();
