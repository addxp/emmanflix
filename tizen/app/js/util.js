// EmmanFlix TV (Samsung/Tizen) — utilitários gerais (ES5: compatível com Tizen 2.3 / 2015 em diante).
(function (root) {
  'use strict'

  var TV = root.TV = root.TV || {}

  TV.APP_VERSION = '1.0.0'

  function esc (value) {
    return String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    })
  }

  function $(sel, ctx) { return (ctx || document).querySelector(sel) }
  function $$ (sel, ctx) { return Array.prototype.slice.call((ctx || document).querySelectorAll(sel)) }

  function clamp (v, min, max) { return Math.max(min, Math.min(max, v)) }

  function pad2 (n) {
    var s = String(n === null || n === undefined ? 0 : n)
    return s.length < 2 ? '0' + s : s
  }

  function fmtTime (seconds) {
    if (typeof seconds !== 'number' || !isFinite(seconds) || seconds < 0) return '0:00'
    var total = Math.floor(seconds)
    var s = total % 60
    var m = Math.floor(total / 60) % 60
    var h = Math.floor(total / 3600)
    return h > 0 ? h + ':' + pad2(m) + ':' + pad2(s) : m + ':' + pad2(s)
  }

  function fmtBytes (bytes) {
    if (typeof bytes !== 'number' || !isFinite(bytes) || bytes <= 0) return '0 MB'
    var units = ['B', 'KB', 'MB', 'GB', 'TB']
    var v = bytes
    var i = 0
    while (v >= 1024 && i < units.length - 1) { v /= 1024; i++ }
    return (v >= 100 || i < 2 ? Math.round(v) : v.toFixed(1)) + ' ' + units[i]
  }

  function stripTags (value) {
    return String(value === null || value === undefined ? '' : value).replace(/<[^>]*>/g, '')
  }

  function extFromName (name) {
    var m = /\.([A-Za-z0-9]{2,5})$/.exec(String(name || '').replace(/[?#].*$/, '').replace(/\s+$/, ''))
    return m ? m[1].toLowerCase() : ''
  }

  function yearOf (meta) {
    var raw = (meta && (meta.releaseInfo || meta.year)) || ''
    var m = /\b(19|20)\d{2}\b/.exec(String(raw))
    return m ? m[0] : String(raw).slice(0, 4)
  }

  function hasClass (el, name) {
    return !!(el && el.className && (' ' + el.className + ' ').indexOf(' ' + name + ' ') >= 0)
  }

  function addClass (el, name) {
    if (!el || hasClass(el, name)) return
    el.className = el.className ? el.className + ' ' + name : name
  }

  function removeClass (el, name) {
    if (!el || !el.className) return
    var out = (' ' + el.className + ' ').replace(new RegExp(' ' + name + ' ', 'g'), ' ').replace(/^\s+|\s+$/g, '')
    el.className = out
  }

  function closestWithClass (node, name) {
    var cur = node
    while (cur && cur !== document) {
      if (cur.nodeType === 1 && hasClass(cur, name)) return cur
      cur = cur.parentNode
    }
    return null
  }

  function closestWithAttr (node, attr) {
    var cur = node
    while (cur && cur !== document) {
      if (cur.nodeType === 1 && cur.getAttribute && cur.getAttribute(attr) !== null) return cur
      cur = cur.parentNode
    }
    return null
  }

  function attr (el, name) {
    return el && el.getAttribute ? el.getAttribute(name) : null
  }

  // Object.assign "à moda antiga": copia todas as fontes para o destino.
  function extend (target) {
    for (var a = 1; a < arguments.length; a++) {
      var source = arguments[a]
      if (!source) continue
      for (var k in source) {
        if (Object.prototype.hasOwnProperty.call(source, k)) target[k] = source[k]
      }
    }
    return target
  }

  function debounce (fn, ms) {
    var timer = null
    return function () {
      var args = arguments
      var self = this
      clearTimeout(timer)
      timer = setTimeout(function () { fn.apply(self, args) }, ms)
    }
  }

  function encodeParams (obj) {
    var parts = []
    for (var k in obj) {
      if (!Object.prototype.hasOwnProperty.call(obj, k)) continue
      var v = obj[k]
      if (v === undefined || v === null || v === '') continue
      parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(v))
    }
    return parts.join('&')
  }

  function escapeForSelector (value) {
    return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')
  }

  function byFocusKey (rootEl, key) {
    if (!key) return null
    return rootEl.querySelector('[data-focus-key="' + escapeForSelector(key) + '"]')
  }

  TV.util = {
    esc: esc,
    $: $,
    $$: $$,
    clamp: clamp,
    pad2: pad2,
    fmtTime: fmtTime,
    fmtBytes: fmtBytes,
    stripTags: stripTags,
    extFromName: extFromName,
    yearOf: yearOf,
    hasClass: hasClass,
    addClass: addClass,
    removeClass: removeClass,
    closestWithClass: closestWithClass,
    closestWithAttr: closestWithAttr,
    attr: attr,
    extend: extend,
    debounce: debounce,
    encodeParams: encodeParams,
    byFocusKey: byFocusKey,
    escapeForSelector: escapeForSelector
  }
})(window)
