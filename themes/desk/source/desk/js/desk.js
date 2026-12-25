/* 桌案主题脚本：视口高度、磁吸校准、桌面拖拽、正文图片排版、墨纸切换 */
(function () {
  'use strict';

  var root = document.documentElement;

  /* ---------- 视口高度（移动端地址栏会变） ---------- */
  function setVh() {
    root.style.setProperty('--vh', (window.innerHeight * 0.01) + 'px');
  }
  setVh();
  window.addEventListener('resize', setVh);
  window.addEventListener('orientationchange', function () { setTimeout(setVh, 120); });

  /* ---------- 首页磁吸：从内页回来时补一次校准 ---------- */
  var snap = document.getElementById('dkSnap');
  function fixSnap() {
    if (!snap) return;
    var vh = window.innerHeight;
    var idx = Math.round(snap.scrollTop / vh);
    snap.style.scrollBehavior = 'auto';
    snap.style.scrollSnapType = 'none';
    snap.scrollTop = idx * vh;
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        snap.scrollTop = Math.round(snap.scrollTop / vh) * vh;
        snap.style.scrollSnapType = 'y mandatory';
        snap.style.scrollBehavior = 'smooth';
      });
    });
  }
  if (snap) {
    // bfcache 恢复：浏览器会把上次的滚动位置塞回来，磁吸常常就此失效
    window.addEventListener('pageshow', function (e) { if (e.persisted) fixSnap(); });
    window.addEventListener('load', function () { setTimeout(fixSnap, 60); });
  }

  /* ---------- 桌面上的两本笔记：拖动 ---------- */
  var desk = document.getElementById('dkDesk');
  if (desk) {
    var dragging = false, startX = 0, startY = 0, originX = 0, originY = 0;
    desk.querySelectorAll('[data-nb]').forEach(function (el) {
      el.addEventListener('pointerdown', function (e) {
        dragging = true;
        startX = e.clientX; startY = e.clientY;
        var m = new DOMMatrixReadOnly(getComputedStyle(el).transform);
        originX = m.m41; originY = m.m42;
        el.style.zIndex = 20;
        try { el.setPointerCapture(e.pointerId); } catch (err) {}
        e.preventDefault();
      });
      el.addEventListener('pointermove', function (e) {
        if (!dragging) return;
        var box = desk.getBoundingClientRect();
        var self = el.getBoundingClientRect();
        var nx = originX + (e.clientX - startX);
        var ny = originY + (e.clientY - startY);
        var maxX = box.width - self.width;
        var maxY = box.height - self.height;
        nx = Math.max(Math.min(0, maxX), Math.min(Math.max(0, maxX), nx));
        ny = Math.max(Math.min(0, maxY), Math.min(Math.max(0, maxY), ny));
        var rot = el.classList.contains('dk-nb-photo') ? -4 : 3;
        el.style.transform = 'translate(' + nx + 'px,' + ny + 'px) rotate(' + rot + 'deg)';
      });
      function end() { dragging = false; el.style.zIndex = ''; }
      el.addEventListener('pointerup', end);
      el.addEventListener('pointercancel', end);
    });
  }

  /* ---------- 正文图片：连续多图自动拼版，单图套纸胶带靠 CSS ---------- */
  var post = document.querySelector('.dk-post');
  if (post) {
    Array.prototype.forEach.call(post.children, function (el) {
      if (el.tagName !== 'P') return;
      var kids = Array.prototype.slice.call(el.children);
      var imgs = kids.filter(function (k) { return k.tagName === 'IMG'; });
      if (!imgs.length) return;
      imgs.forEach(function (i) { i.setAttribute('loading', 'lazy'); });
      if (imgs.length === 1 && kids.length === 1) {
        el.classList.add('dk-tape');
        return;
      }
      if (imgs.length >= 2 && imgs.length === kids.length) {
        el.classList.add('dk-plate', 'r' + Math.min(imgs.length, 3));
      }
    });
  }

  /* ---------- 墨 / 纸 ---------- */
  var KEY = 'desk_theme';
  try {
    var saved = localStorage.getItem(KEY);
    if (saved) root.dataset.theme = saved;
  } catch (e) {}

  function syncBtn() {
    var b = document.getElementById('dkTheme');
    if (!b) return;
    b.textContent = root.dataset.theme === 'ink' ? '纸' : '墨';
    b.setAttribute('aria-label', root.dataset.theme === 'ink' ? '换成纸色' : '换成墨色');
  }
  syncBtn();

  var btnTheme = document.getElementById('dkTheme');
  if (btnTheme) {
    btnTheme.addEventListener('click', function () {
      var ink = root.dataset.theme === 'ink';
      root.dataset.theme = ink ? 'paper' : 'ink';
      try { localStorage.setItem(KEY, root.dataset.theme); } catch (e) {}
      syncBtn();
    });
  }

  /* ---------- 内页：顶栏加底、回顶 ---------- */
  var top = document.querySelector('.dk-top');
  var isHome = document.body.classList.contains('is-home');

  // 首页的滚动发生在内层磁吸容器里，window 不动，所以单独听它：
  // 前两屏是暗底（封面照片、琴桌），顶栏用浅字；到入口屏换回纸色。
  var snapBox = document.getElementById('dkSnap');
  if (top && snapBox) {
    var onSnapScroll = function () {
      var h = snapBox.clientHeight || window.innerHeight || 1;
      top.classList.toggle('dk-onhero', snapBox.scrollTop < h * 1.5);
    };
    snapBox.addEventListener('scroll', onSnapScroll, { passive: true });
    onSnapScroll();
  }

  if (top && !isHome) {
    window.addEventListener('scroll', function () {
      top.classList.toggle('is-stuck', window.scrollY > 24);
    }, { passive: true });
  }
  var toTop = document.getElementById('dkTop');
  if (toTop) {
    toTop.addEventListener('click', function () {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }
})();
