// EmmanFlix TV — navegação espacial com controle remoto (D-pad + OK + Voltar)
// e suporte ao Magic Remote (ponteiro/mouse). ES5 para webOS 3.x+.
(function (root) {
  'use strict'

  var TV = root.TV = root.TV || {}
  var util = TV.util

  var layers = []
  var winAnim = null
  var bound = false

  var KEYS = { LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, ENTER: 13, BACK: 461, ESC: 27 }

  function top () { return layers.length ? layers[layers.length - 1] : null }

  function contains (rootEl, el) {
    return !!(rootEl && el && (rootEl === el || (rootEl.contains && rootEl.contains(el))))
  }

  function isVisible (el, rootEl) {
    if (!el || el.nodeType !== 1) return false
    if (el.disabled) return false
    if (util.hasClass(el, 'disabled') || el.getAttribute('data-disabled') === '1') return false
    if (el.getAttribute('aria-hidden') === 'true') return false
    if (rootEl && !contains(rootEl, el)) return false
    if (!document.documentElement.contains(el)) return false
    var r = el.getBoundingClientRect()
    if (r.width < 2 || r.height < 2) return false
    return true
  }

  function getFocusables (layer) {
    if (!layer || !layer.root) return []
    var raw = layer.root.querySelectorAll('.focusable')
    var out = []
    for (var i = 0; i < raw.length; i++) {
      if (isVisible(raw[i], layer.root)) out.push(raw[i])
    }
    return out
  }

  function getFocus (layer) {
    var l = layer || top()
    if (!l) return null
    var f = l.lastFocus
    if (f && isVisible(f, l.root) && util.hasClass(f, 'focused')) return f
    return null
  }

  function getFocusKey () {
    var f = getFocus()
    return f ? (f.getAttribute('data-focus-key') || '') : ''
  }

  // -------------------------------------------------------------------------
  // Rolagem suave (window e contêineres)
  // -------------------------------------------------------------------------

  function animateWindowTo (target) {
    target = Math.max(0, Math.round(target))
    if (winAnim) {
      if (winAnim.raf) cancelAnimationFrame(winAnim.raf)
      winAnim = null
    }
    var startY = root.pageYOffset || document.documentElement.scrollTop || document.body.scrollTop || 0
    if (Math.abs(target - startY) < 2) {
      root.scrollTo(0, target)
      return
    }
    var start = new Date().getTime()
    var dur = 200
    var anim = { raf: 0, to: target }
    function step () {
      var t = Math.min(1, (new Date().getTime() - start) / dur)
      var e = 1 - Math.pow(1 - t, 3)
      root.scrollTo(0, Math.round(startY + (target - startY) * e))
      if (t < 1) {
        anim.raf = requestAnimationFrame(step)
      } else {
        anim.raf = 0
        root.scrollTo(0, target)
        if (winAnim === anim) winAnim = null
      }
    }
    anim.raf = requestAnimationFrame(step)
    winAnim = anim
  }

  function animateLeft (node, target) {
    var max = Math.max(0, node.scrollWidth - node.clientWidth)
    target = Math.max(0, Math.min(max, Math.round(target)))
    if (node._scrollAnim) {
      if (node._scrollAnim.raf) cancelAnimationFrame(node._scrollAnim.raf)
      node._scrollAnim = null
    }
    var startX = node.scrollLeft
    if (Math.abs(target - startX) < 2) {
      node.scrollLeft = target
      return
    }
    var start = new Date().getTime()
    var dur = 170
    var anim = { raf: 0, to: target }
    function step () {
      var t = Math.min(1, (new Date().getTime() - start) / dur)
      var e = 1 - Math.pow(1 - t, 3)
      node.scrollLeft = Math.round(startX + (target - startX) * e)
      if (t < 1) {
        anim.raf = requestAnimationFrame(step)
      } else {
        anim.raf = 0
        node.scrollLeft = target
        if (node._scrollAnim === anim) node._scrollAnim = null
      }
    }
    anim.raf = requestAnimationFrame(step)
    node._scrollAnim = anim
  }

  function animateTop (node, target) {
    var max = Math.max(0, node.scrollHeight - node.clientHeight)
    target = Math.max(0, Math.min(max, Math.round(target)))
    if (Math.abs(target - node.scrollTop) < 2) { node.scrollTop = target; return }
    var startY = node.scrollTop
    var start = new Date().getTime()
    var dur = 160
    function step () {
      var t = Math.min(1, (new Date().getTime() - start) / dur)
      var e = 1 - Math.pow(1 - t, 3)
      node.scrollTop = Math.round(startY + (target - startY) * e)
      if (t < 1) requestAnimationFrame(step)
      else node.scrollTop = target
    }
    requestAnimationFrame(step)
  }

  function isHScroller (node) {
    return node && node.nodeType === 1 && util.hasClass(node, 'hscroll') || util.hasClass(node, 'row')
  }

  function ensureVisible (el) {
    var r = el.getBoundingClientRect()

    // 1) Fileira/carrossel horizontal: .row ou .hscroll
    var node = el.parentNode
    while (node && node !== document.body) {
      if (node.nodeType === 1 && isHScroller(node) && node.scrollWidth > node.clientWidth + 4) {
        var nr = node.getBoundingClientRect()
        var pad = 64
        var delta = 0
        if (r.left < nr.left + pad) delta = r.left - nr.left - pad
        else if (r.right > nr.right - pad) delta = r.right - nr.right + pad
        if (delta !== 0) animateLeft(node, node.scrollLeft + delta)
        break
      }
      node = node.parentNode
    }

    // 2) Lista vertical com rolagem própria (.vscroll): listas em overlays
    var v = el.parentNode
    var vfound = null
    while (v && v !== document.body) {
      if (v.nodeType === 1 && util.hasClass(v, 'vscroll') && v.scrollHeight > v.clientHeight + 4) { vfound = v; break }
      v = v.parentNode
    }
    if (vfound) {
      var vr = vfound.getBoundingClientRect()
      var padV = 12
      var d = 0
      if (r.top < vr.top + padV) d = r.top - vr.top - padV
      else if (r.bottom > vr.bottom - padV) d = r.bottom - vr.bottom + padV
      if (d !== 0) animateTop(vfound, vfound.scrollTop + d)
      return
    }

    // 3) Página (window)
    var topSafe = 92 + 22
    var bottomSafe = 46
    var vh = root.innerHeight || document.documentElement.clientHeight
    var y = root.pageYOffset || document.documentElement.scrollTop || 0
    var target = null
    if (r.top < topSafe) target = y + r.top - topSafe
    else if (r.bottom > vh - bottomSafe) target = y + r.bottom - (vh - bottomSafe)
    if (target !== null && target !== undefined) animateWindowTo(Math.max(0, target))
  }

  // -------------------------------------------------------------------------
  // Foco
  // -------------------------------------------------------------------------

  function setFocus (el, skipScroll) {
    var layer = top()
    if (!layer || !el) return false
    if (!isVisible(el, layer.root)) return false
    var prev = layer.lastFocus
    if (prev && prev !== el) util.removeClass(prev, 'focused')
    layer.lastFocus = el
    util.addClass(el, 'focused')
    if (!skipScroll) ensureVisible(el)
    return true
  }

  function blur () {
    var layer = top()
    if (layer && layer.lastFocus) {
      util.removeClass(layer.lastFocus, 'focused')
      layer.lastFocus = null
    }
  }

  function firstFocusable (layer) {
    var list = getFocusables(layer)
    return list.length ? list[0] : null
  }

  function focusFirst (rootEl) {
    var layer = top()
    if (!layer) return false
    if (rootEl && rootEl !== layer.root) {
      // elemento avulso (ex.: botão recém-criado)
      return setFocus(rootEl, false)
    }
    var first = firstFocusable(layer)
    if (first) { setFocus(first, false); return true }
    return false
  }

  function focusByKey (key, rootEl) {
    var layer = top()
    if (!layer) return false
    var el = util.byFocusKey(rootEl || layer.root, key)
    if (el && isVisible(el, layer.root)) return setFocus(el, false)
    return false
  }

  function activate (el) {
    if (!el || el.disabled) return
    if (util.hasClass(el, 'disabled')) return
    try { el.click() } catch (e) { /* ignora */ }
  }

  // -------------------------------------------------------------------------
  // Movimento direcional
  // -------------------------------------------------------------------------

  function move (dir) {
    var layer = top()
    if (!layer) return false
    var list = getFocusables(layer)
    if (!list.length) return false
    var cur = getFocus(layer)
    if (!cur) { setFocus(list[0], false); return true }
    var cr = cur.getBoundingClientRect()
    var cx = cr.left + cr.width / 2
    var cy = cr.top + cr.height / 2
    var best = null
    var bestScore = Infinity
    for (var i = 0; i < list.length; i++) {
      var el = list[i]
      if (el === cur) continue
      var r = el.getBoundingClientRect()
      if (r.width < 2 || r.height < 2) continue
      var ex = r.left + r.width / 2
      var ey = r.top + r.height / 2
      var dx = ex - cx
      var dy = ey - cy
      var primary = 0
      var secondary = 0
      if (dir === 'left') {
        if (dx >= -6 || Math.abs(dy) > 120) continue
        primary = -dx
        secondary = Math.abs(dy)
      } else if (dir === 'right') {
        if (dx <= 6 || Math.abs(dy) > 120) continue
        primary = dx
        secondary = Math.abs(dy)
      } else if (dir === 'up') {
        if (dy >= -6) continue
        primary = -dy
        secondary = Math.abs(dx)
      } else {
        if (dy <= 6) continue
        primary = dy
        secondary = Math.abs(dx)
      }
      var score = primary + secondary * 3.1
      if (score < bestScore) {
        bestScore = score
        best = el
      }
    }
    if (best) { setFocus(best, false); return true }
    return false
  }

  // -------------------------------------------------------------------------
  // Pilha de camadas (base, overlays, teclado, player)
  // -------------------------------------------------------------------------

  function push (opts) {
    var prev = top()
    if (prev) {
      var cur = getFocus(prev)
      if (cur) prev.lastFocus = cur
    }
    var layer = {
      root: opts.root,
      onKey: opts.onKey || null,
      onBack: opts.onBack || null,
      type: opts.type || 'overlay',
      lastFocus: null
    }
    layers.push(layer)
    if (opts.initialFocus) {
      var init = opts.initialFocus
      if (typeof init === 'string') init = layer.root.querySelector(init)
      if (init && isVisible(init, layer.root)) setFocus(init, false)
    }
    return layer
  }

  function pop (rootEl) {
    var layer = top()
    if (!layer) return false
    if (rootEl && layer.root !== rootEl) return false
    if (layer.lastFocus) util.removeClass(layer.lastFocus, 'focused')
    layers.pop()
    var prev = top()
    if (prev) {
      var target = prev.lastFocus
      if (target && isVisible(target, prev.root)) {
        prev.lastFocus = target
        util.addClass(target, 'focused')
        // não rola a tela ao voltar de um overlay
      } else {
        var first = firstFocusable(prev)
        if (first) setFocus(first, true)
      }
    }
    return true
  }

  function hasLayer (rootEl) {
    for (var i = 0; i < layers.length; i++) {
      if (layers[i].root === rootEl) return true
    }
    return false
  }

  // -------------------------------------------------------------------------
  // Eventos globais
  // -------------------------------------------------------------------------

  function onKeyDown (e) {
    var layer = top()
    if (!layer) return
    var code = e.keyCode || e.which || 0
    if (layer.onKey) {
      var handled = false
      try { handled = layer.onKey(e, code) === true } catch (err) { handled = false }
      if (handled) {
        if (e.preventDefault) e.preventDefault()
        return
      }
    }
    if (code === KEYS.LEFT || code === KEYS.UP || code === KEYS.RIGHT || code === KEYS.DOWN) {
      if (e.preventDefault) e.preventDefault()
      move(code === KEYS.LEFT ? 'left' : code === KEYS.UP ? 'up' : code === KEYS.RIGHT ? 'right' : 'down')
      return
    }
    if (code === KEYS.ENTER) {
      if (e.preventDefault) e.preventDefault()
      var f = getFocus(layer)
      if (f) activate(f)
      return
    }
    if (code === KEYS.BACK || code === KEYS.ESC) {
      if (e.preventDefault) e.preventDefault()
      if (layer.onBack) {
        try { layer.onBack() } catch (err) { /* ignora */ }
      }
    }
  }

  function onMouseOver (e) {
    var layer = top()
    if (!layer) return
    var el = util.closestWithClass(e.target, 'focusable')
    if (!el || !contains(layer.root, el)) return
    if (!isVisible(el, layer.root)) return
    if (getFocus(layer) === el) return
    setFocus(el, true)
  }

  function init () {
    if (bound) return
    bound = true
    document.addEventListener('keydown', onKeyDown, false)
    document.addEventListener('mouseover', onMouseOver, false)
  }

  TV.Nav = {
    KEYS: KEYS,
    init: init,
    push: push,
    pop: pop,
    hasLayer: hasLayer,
    top: top,
    focus: setFocus,
    blur: blur,
    focusFirst: focusFirst,
    focusByKey: focusByKey,
    getFocus: getFocus,
    getFocusKey: getFocusKey,
    activate: activate,
    move: move,
    ensureVisible: ensureVisible,
    scrollToTop: animateWindowTo,
    getFocusables: getFocusables
  }
})(window)
