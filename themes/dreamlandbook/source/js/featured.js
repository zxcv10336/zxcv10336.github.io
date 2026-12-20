/* 升卿 · 精选页
 * 精选里的说说来自推荐清单，清单只存正文快照，头像和配图可能是旧的、也可能没有。
 * 这里拉一次最近说说，把卡片上的头像、昵称、配图换成后端里的现状。
 */
(function () {
  'use strict'
  var API = 'https://tfbnqvhtevkaimsewnbt.supabase.co/functions/v1/comments'
  var cards = document.querySelectorAll('.sqc-pick-mom[data-mid]')
  if (!cards.length) return

  function key(mid) { return '.sqc-pick-mom[data-mid="' + mid + '"]' }

  fetch(API + '?_t=' + Date.now(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'momentlist', skip: 0, size: 20 })
  }).then(function (r) { return r.json() }).then(function (res) {
    var items = (res && res.ok && res.data && res.data.items) || []
    var byId = {}
    items.forEach(function (m) { byId[m.id] = m })
    cards.forEach(function (card) {
      var m = byId[card.getAttribute('data-mid')]
      if (!m) return
      var who = card.querySelector('.sqc-pick-who')
      if (who && m.avatar) {
        var old = who.querySelector('.sqc-pick-av')
        var img = document.createElement('img')
        img.className = 'sqc-pick-av'
        img.alt = ''
        img.src = m.avatar
        if (old) who.replaceChild(img, old)
        else who.insertBefore(img, who.firstChild)
      }
      if (m.name) {
        var nm = card.querySelector('.sqc-pick-nm')
        if (nm) nm.textContent = m.name
      }
      var imgs = (m.images || []).filter(Boolean).slice(0, 3)
      if (imgs.length) {
        var figs = card.querySelector('.sqc-pick-figs')
        if (!figs) {
          figs = document.createElement('div')
          figs.className = 'sqc-pick-figs'
          var text = card.querySelector('.sqc-pick-mom-text')
          if (text && text.nextSibling) card.insertBefore(figs, text.nextSibling)
          else card.appendChild(figs)
        }
        figs.innerHTML = ''
        imgs.forEach(function (src) {
          var i = document.createElement('img')
          i.src = src
          i.alt = ''
          i.loading = 'lazy'
          figs.appendChild(i)
        })
      }
    })
  }).catch(function () { /* 补不到就保持首字占位 */ })
})()
