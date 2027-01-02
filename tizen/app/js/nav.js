// EmmanFlix TV (Samsung/Tizen) — navegação espacial com controle remoto
// (D-pad + OK + Voltar) e suporte a mouse/ponteiro. ES5 para Tizen 2.3+ (TVs
// Samsung 2015 em diante).
//
// Regras da navegação:
//  - Esquerda/direita só anda dentro da mesma fileira (não pula para outra
//    linha nem para o cabeçalho).
//  - Cima/baixo escolhe primeiro a fileira mais próxima (em coordenadas da
//    página, não da tela), então o item mais alinhado horizontalmente. Isso
//    evita pular fileiras em grades com última linha incompleta e evita cair
//    no cabeçalho fixo quando a página está rolada.
//  - O cabeçalho é fixo: subir do conteúdo mais alto leva direto à aba ativa
//    do menu; descer do cabeçalho devolve o foco ao último item do conteúdo.
//  - Canal ▲/▼ (427/428 no Tizen; 33/34 em teclados/webOS) vira "página
//    acima/abaixo" em grades, fileiras e listas.
(function (root) {
  'use strict'

  var TV = root.TV = root.TV || {}
  var util = TV.util

  var layers = []
  var winAnim = null
  var bound = false

  // Teclas do controle Samsung (Tizen): Voltar/Return = 10009, Canal ▲/▼ =
  // 427/428, Play = 415, Pause = 19, Play/Pause = 10252, Stop = 413,
  // Retroceder = 412, Avançar = 417. Os códigos 461/33/34/27 continuam
  // aceitos para não quebrar testes/teclados.
  var KEYS = {
    LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, ENTER: 13,
    BACK: 10009, WEBOS_BACK: 461, ESC: 27,
    CH_UP: 427, CH_DOWN: 428, WEBOS_CH_UP: 33, WEBOS_CH_DOWN: 34,
    MEDIA_PLAY: 415, MEDIA_PAUSE: 19, MEDIA_PLAY_PAUSE: 10252, MEDIA_STOP: 413
  }

  function isBackKey (code) { return code === KEYS.BACK || code === KEYS.WEBOS_BACK || code === KEYS.ESC }
  function isChannelUp (code) { return code === KEYS.CH_UP || code === KEYS.WEBOS_CH_UP }
  function isChannelDown (code) { return code === KEYS.CH_DOWN || code === KEYS.WEBOS_CH_DOWN }

  // Teclas de mídia e Canal só chegam ao app depois de registradas no
  // TVInputDevice (exige o privilégio tv.inputdevice no config.xml). Setas, OK
  // e Voltar são entregues automaticamente. registerKeyBatch existe desde 2016;
  // em TVs de 2015 (Tizen 2.3) o fallback é registerKey por tecla.
  var TIZEN_KEYS = ['MediaPlay', 'MediaPause', 'MediaPlayPause', 'MediaStop', 'MediaRewind', 'MediaFastForward', 'ChannelUp', 'ChannelDown']

  function registerTizenKeys () {
    try {
      var dev = root.tizen && root.tizen.tvinputdevice
      if (!dev) return
      var registerEach = function () {
        if (typeof dev.registerKey !== 'function') return
        for (var i = 0; i < TIZEN_KEYS.length; i++) {
          try { dev.registerKey(TIZEN_KEYS[i]) } catch (e) {}
        }
      }
      if (typeof dev.registerKeyBatch === 'function') {
        try {
          dev.registerKeyBatch(TIZEN_KEYS, function () {}, function () { registerEach() })
          return
        } catch (e2) {}
      }
      registerEach()
    } catch (e3) {}
  }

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

  function pageScrollY () {
    return root.pageYOffset || document.documentElement.scrollTop || document.body.scrollTop || 0
  }

  function stopWinAnim () {
    if (winAnim) {
      if (winAnim.raf) cancelAnimationFrame(winAnim.raf)
      winAnim = null
    }
  }

  function animateWindowTo (target, instant) {
    target = Math.max(0, Math.round(target))
    stopWinAnim()
    var startY = pageScrollY()
    if (instant || Math.abs(target - startY) < 2) {
      root.scrollTo(0, target)
      return
    }
    var start = new Date().getTime()
    var dur = 180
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

  function animateLeft (node, target, instant) {
    var max = Math.max(0, node.scrollWidth - node.clientWidth)
    target = Math.max(0, Math.min(max, Math.round(target)))
    if (node._scrollAnim) {
      if (node._scrollAnim.raf) cancelAnimationFrame(node._scrollAnim.raf)
      node._scrollAnim = null
    }
    var startX = node.scrollLeft
    if (instant || Math.abs(target - startX) < 2) {
      node.scrollLeft = target
      return
    }
    var start = new Date().getTime()
    var dur = 160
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

  function animateTop (node, target, instant) {
    var max = Math.max(0, node.scrollHeight - node.clientHeight)
    target = Math.max(0, Math.min(max, Math.round(target)))
    if (node._scrollTopAnim) {
      if (node._scrollTopAnim.raf) cancelAnimationFrame(node._scrollTopAnim.raf)
      node._scrollTopAnim = null
    }
    if (instant || Math.abs(target - node.scrollTop) < 2) { node.scrollTop = target; return }
    var startY = node.scrollTop
    var start = new Date().getTime()
    var dur = 150
    var anim = { raf: 0, to: target }
    function step () {
      var t = Math.min(1, (new Date().getTime() - start) / dur)
      var e = 1 - Math.pow(1 - t, 3)
      node.scrollTop = Math.round(startY + (target - startY) * e)
      if (t < 1) {
        anim.raf = requestAnimationFrame(step)
      } else {
        anim.raf = 0
        node.scrollTop = target
        if (node._scrollTopAnim === anim) node._scrollTopAnim = null
      }
    }
    anim.raf = requestAnimationFrame(step)
    node._scrollTopAnim = anim
  }

  function isHScroller (node) {
    return !!(node && node.nodeType === 1 && (util.hasClass(node, 'hscroll') || util.hasClass(node, 'row')))
  }

  // Overlays, teclado, seletor e player ficam em camadas fixas sobre a página:
  // rolar a janela para "mostrar" um botão deles tiraria a página do lugar.
  function inFixedLayer (el) {
    var n = el && el.parentNode
    while (n && n !== document.body && n.nodeType === 1) {
      if (util.hasClass(n, 'overlay') || util.hasClass(n, 'player')) return true
      n = n.parentNode
    }
    return false
  }

  function ensureVisible (el, instant) {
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
        if (delta !== 0) animateLeft(node, node.scrollLeft + delta, instant)
        break
      }
      node = node.parentNode
    }

    r = el.getBoundingClientRect()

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
      if (d !== 0) animateTop(vfound, vfound.scrollTop + d, instant)
      return
    }
    if (inFixedLayer(el)) return

    // 3) Página (window)
    var topSafe = 92 + 22
    var bottomSafe = 46
    var vh = root.innerHeight || document.documentElement.clientHeight || 1080
    var y = pageScrollY()
    var target = null
    if (r.top < topSafe) target = y + r.top - topSafe
    else if (r.bottom > vh - bottomSafe) target = y + r.bottom - (vh - bottomSafe)
    if (target !== null && target !== undefined) animateWindowTo(Math.max(0, target), instant)
  }

  // -------------------------------------------------------------------------
  // Foco
  // -------------------------------------------------------------------------

  function setFocus (el, skipScroll, instant) {
    var layer = top()
    if (!layer || !el) return false
    if (!isVisible(el, layer.root)) return false
    var prev = layer.lastFocus
    if (prev && prev !== el) util.removeClass(prev, 'focused')
    layer.lastFocus = el
    util.addClass(el, 'focused')
    if (!skipScroll) ensureVisible(el, instant)
    return true
  }

  function blur () {
    var layer = top()
    if (layer && layer.lastFocus) {
      util.removeClass(layer.lastFocus, 'focused')
      layer.lastFocus = null
    }
    if (layer) layer.lastContentFocus = null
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

  function focusByKey (key, rootEl, instant) {
    var layer = top()
    if (!layer) return false
    var el = util.byFocusKey(rootEl || layer.root, key)
    if (el && isVisible(el, layer.root)) return setFocus(el, false, instant)
    return false
  }

  function activate (el) {
    if (!el || el.disabled) return
    if (util.hasClass(el, 'disabled')) return
    try { el.click() } catch (e) { /* ignora */ }
  }

  // -------------------------------------------------------------------------
  // Cabeçalho fixo
  // -------------------------------------------------------------------------

  function headerNode () { return document.getElementById('tvHeader') }

  function isInHeader (el, layer) {
    var h = headerNode()
    return !!(h && layer && contains(layer.root, h) && contains(h, el))
  }

  function headerActive (layer) {
    var h = headerNode()
    if (!h || !contains(layer.root, h)) return null
    var items = util.$$('.nav-item', h)
    for (var i = 0; i < items.length; i++) {
      if (util.hasClass(items[i], 'active') && isVisible(items[i], layer.root)) return items[i]
    }
    return null
  }

  // Seção (fileira) que contém o item: usada para achar o "Ver tudo" da fileira.
  function sectionOf (el, layer) {
    var node = el && el.parentNode
    while (node && node !== layer.root && node.nodeType === 1) {
      if (util.hasClass(node, 'section') || util.hasClass(node, 'similar-section')) return node
      node = node.parentNode
    }
    return null
  }

  // -------------------------------------------------------------------------
  // Movimento direcional
  // -------------------------------------------------------------------------

  // Sobreposição vertical relativa entre dois retângulos (0..1).
  function verticalOverlap (a, b) {
    var t = Math.max(a.top, b.top)
    var btm = Math.min(a.bottom, b.bottom)
    if (btm <= t) return 0
    var minH = Math.min(a.height, b.height)
    return minH > 0 ? (btm - t) / minH : 0
  }

  // Candidatos para cima/baixo em coordenadas da página (documento), para que
  // o cabeçalho fixo não "roube" o foco quando a página está rolada.
  function verticalCandidates (layer, list, cur, dir) {
    var sy = pageScrollY()
    var vw = root.innerWidth || document.documentElement.clientWidth || 1920
    var cr = cur.getBoundingClientRect()
    var curTop = cr.top + sy
    var curBottom = cr.bottom + sy
    var curCy = (curTop + curBottom) / 2
    var out = []
    for (var i = 0; i < list.length; i++) {
      var el = list[i]
      if (el === cur) continue
      if (isInHeader(el, layer)) continue
      var r = el.getBoundingClientRect()
      if (r.width < 2 || r.height < 2) continue
      var top = r.top + sy
      var bottom = r.bottom + sy
      var cy = (top + bottom) / 2
      if (dir === 'down' && cy <= curCy + 4) continue
      if (dir === 'up' && cy >= curCy - 4) continue
      var gap = dir === 'down' ? Math.max(0, top - curBottom) : Math.max(0, curTop - bottom)
      var xGap = 0
      if (r.left > cr.right) xGap = r.left - cr.right
      else if (cr.left > r.right) xGap = cr.left - r.right
      out.push({
        el: el,
        gap: gap,
        xGap: xGap,
        cx: r.left + r.width / 2,
        visibleX: r.right > 2 && r.left < vw - 2
      })
    }
    // Para cima/baixo, ignora cartões fora da faixa horizontal visível (ex.:
    // itens fora da janela de uma fileira rolada) quando há alternativas na tela.
    var vis = []
    for (var a = 0; a < out.length; a++) if (out[a].visibleX) vis.push(out[a])
    return vis.length ? vis : out
  }

  // Escolhe a fileira mais próxima (menor vão vertical, com tolerância para
  // elementos da mesma faixa, como o título "Ver tudo" de uma seção) e, dentro
  // dela, o item mais alinhado com a coluna atual.
  function pickVertical (cands, curHeight, curCx) {
    if (!cands.length) return null
    var i
    var minGap = Infinity
    for (i = 0; i < cands.length; i++) if (cands[i].gap < minGap) minGap = cands[i].gap
    var tol = Math.max(56, Math.min(220, (curHeight || 200) * 0.5))
    var best = null
    var bestScore = Infinity
    for (i = 0; i < cands.length; i++) {
      var c = cands[i]
      if (c.gap > minGap + tol) continue
      // O vão vertical conta: dentro da tolerância (que existe para o "Ver
      // tudo" não roubar o foco da fileira), a fileira mais próxima ganha de
      // uma mais distante — ex.: na lista de fontes, subir vai para os chips
      // logo acima antes da barra de filtro.
      var score = (c.gap - minGap) * 0.7 + c.xGap + Math.abs(c.cx - curCx) * 0.10
      if (score < bestScore) { bestScore = score; best = c }
    }
    return best ? best.el : null
  }

  function move (dir) {
    var layer = top()
    if (!layer) return false
    var list = getFocusables(layer)
    if (!list.length) return false
    var cur = getFocus(layer)
    if (!cur) { setFocus(list[0], false); return true }

    var curInHeader = isInHeader(cur, layer)
    var cr = cur.getBoundingClientRect()
    var cx = cr.left + cr.width / 2

    if (dir === 'left' || dir === 'right') {
      // Só anda dentro da mesma fileira (sobreposição vertical) e nunca cruza
      // a fronteira cabeçalho ↔ conteúdo.
      var best = null
      var bestScore = Infinity
      var cy = cr.top + cr.height / 2
      for (var i = 0; i < list.length; i++) {
        var el = list[i]
        if (el === cur) continue
        if (isInHeader(el, layer) !== curInHeader) continue
        var r = el.getBoundingClientRect()
        if (verticalOverlap(cr, r) < 0.5) continue
        var ex = r.left + r.width / 2
        var dx = ex - cx
        if (dir === 'left' && dx >= -4) continue
        if (dir === 'right' && dx <= 4) continue
        var score = Math.abs(dx) + Math.abs((r.top + r.height / 2) - cy) * 2
        if (score < bestScore) { bestScore = score; best = el }
      }
      if (best) { setFocus(best, false); return true }
      // Fim da fileira: o "Ver tudo" da seção fica logo acima do último cartão
      // e vira o próximo item ao andar para a direita; para a esquerda, volta
      // para o último cartão da fileira.
      var sec = util.hasClass(cur, 'see-all') || dir === 'right' ? sectionOf(cur, layer) : null
      if (sec) {
        if (dir === 'right' && !util.hasClass(cur, 'see-all')) {
          var see = util.$('.see-all', sec)
          if (see && isVisible(see, layer.root)) { setFocus(see, false); return true }
        } else if (dir === 'left' && util.hasClass(cur, 'see-all')) {
          var cards = util.$$('.card, .cont-card', sec)
          for (var ci = cards.length - 1; ci >= 0; ci--) {
            if (isVisible(cards[ci], layer.root)) { setFocus(cards[ci], false); return true }
          }
        }
      }
      return false
    }

    // ---- Cima / baixo ----
    if (curInHeader) {
      if (dir === 'up') return false
      // Volta para o item de conteúdo de onde o foco veio (se ainda existir).
      if (layer.lastContentFocus && layer.lastContentFocus !== cur &&
          !isInHeader(layer.lastContentFocus, layer) &&
          isVisible(layer.lastContentFocus, layer.root)) {
        if (setFocus(layer.lastContentFocus, false)) {
          layer.lastContentFocus = null
          return true
        }
      }
      var fromHeader = pickVertical(verticalCandidates(layer, list, cur, 'down'), cr.height, cx)
      if (fromHeader) { setFocus(fromHeader, false); return true }
      return false
    }

    // Conteúdo: primeiro procura fileiras de conteúdo acima/abaixo.
    var next = pickVertical(verticalCandidates(layer, list, cur, dir), cr.height, cx)
    if (next) { setFocus(next, false); return true }

    // Nada acima no conteúdo: sobe para o cabeçalho (aba ativa, se houver).
    if (dir === 'up') {
      var target = headerActive(layer)
      if (!target) {
        var h = headerNode()
        if (h && contains(layer.root, h)) {
          var hItems = util.$$('.nav-item', h)
          var bestH = null
          var bestHD = Infinity
          for (var q = 0; q < hItems.length; q++) {
            if (!isVisible(hItems[q], layer.root)) continue
            var hr = hItems[q].getBoundingClientRect()
            var hd = Math.abs((hr.left + hr.width / 2) - cx)
            if (hd < bestHD) { bestHD = hd; bestH = hItems[q] }
          }
          target = bestH
        }
      }
      if (target && isVisible(target, layer.root)) {
        layer.lastContentFocus = cur
        setFocus(target, true) // cabeçalho é fixo: não precisa rolar a página
        return true
      }
    }
    return false
  }

  // Canal ▲/▼ (keyCode 33/34): rola uma "página" mantendo a coluna.
  function movePage (dir) {
    var layer = top()
    if (!layer) return false
    var list = getFocusables(layer)
    if (!list.length) return false
    var cur = getFocus(layer)
    if (!cur) { setFocus(list[0], false); return true }

    // 1) Lista com rolagem vertical própria (.vscroll, ex.: fontes)
    var v = cur.parentNode
    while (v && v !== document.body) {
      if (v.nodeType === 1 && util.hasClass(v, 'vscroll') && v.scrollHeight > v.clientHeight + 4) break
      v = v.parentNode
    }
    if (v && v !== document.body) {
      var vr = v.getBoundingClientRect()
      var crv = cur.getBoundingClientRect()
      var curY = crv.top + crv.height / 2
      var pagePx = Math.max(120, vr.height * 0.82)
      var wantY = curY + (dir === 'down' ? pagePx : -pagePx)
      var bestV = null
      var bestVD = Infinity
      for (var i = 0; i < list.length; i++) {
        var el = list[i]
        if (el === cur || !contains(v, el)) continue
        var r = el.getBoundingClientRect()
        var y = r.top + r.height / 2
        if (dir === 'down' && y <= curY + 4) continue
        if (dir === 'up' && y >= curY - 4) continue
        var dv = Math.abs(y - wantY)
        if (dv < bestVD) { bestVD = dv; bestV = el }
      }
      if (bestV) { setFocus(bestV, false); return true }
      return false
    }

    // 2) Página (window): salta aproximadamente uma tela, mantendo a coluna.
    if (isInHeader(cur, layer)) return false
    var sy = pageScrollY()
    var vw = root.innerWidth || document.documentElement.clientWidth || 1920
    var vh = root.innerHeight || document.documentElement.clientHeight || 1080
    var cr = cur.getBoundingClientRect()
    var curCyDoc = cr.top + sy + cr.height / 2
    var curCx = cr.left + cr.width / 2
    var pageH = Math.max(300, vh - 150)
    var targetY = curCyDoc + (dir === 'down' ? pageH : -pageH)
    var best = null
    var bestScore = Infinity
    for (var j = 0; j < list.length; j++) {
      var e2 = list[j]
      if (e2 === cur || isInHeader(e2, layer)) continue
      var r2 = e2.getBoundingClientRect()
      if (r2.width < 2 || r2.height < 2) continue
      if (!(r2.right > 2 && r2.left < vw - 2)) continue
      var y2 = r2.top + sy + r2.height / 2
      var delta = y2 - curCyDoc
      if (dir === 'down' && delta <= 20) continue
      if (dir === 'up' && delta >= -20) continue
      var score = Math.abs(y2 - targetY) + Math.abs((r2.left + r2.width / 2) - curCx) * 0.6
      if (score < bestScore) { bestScore = score; best = e2 }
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
      lastFocus: null,
      lastContentFocus: null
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
    if (isChannelUp(code) || isChannelDown(code)) {
      if (e.preventDefault) e.preventDefault()
      movePage(isChannelDown(code) ? 'down' : 'up')
      return
    }
    if (code === KEYS.ENTER) {
      if (e.preventDefault) e.preventDefault()
      if (e.repeat) return
      var f = getFocus(layer)
      if (f) activate(f)
      return
    }
    if (isBackKey(code)) {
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

  // Roda do mouse/ponteiro sobre uma fileira horizontal rola a fileira (e para
  // no fim, deixando a página rolar em vez de prender o ponteiro).
  function onWheel (e) {
    var layer = top()
    if (!layer) return
    var node = e.target
    while (node && node !== document.body && node.nodeType === 1) {
      if (isHScroller(node) && node.scrollWidth > node.clientWidth + 4) {
        var max = node.scrollWidth - node.clientWidth
        var delta = e.deltaY !== 0 ? e.deltaY : e.deltaX
        if (!delta) return
        if ((delta < 0 && node.scrollLeft <= 0) || (delta > 0 && node.scrollLeft >= max - 1)) return
        if (e.preventDefault) e.preventDefault()
        animateLeft(node, node.scrollLeft + delta)
        return
      }
      if (util.hasClass(node, 'vscroll')) return
      node = node.parentNode
    }
  }

  // No Chromium moderno listeners de wheel em document são passivos por
  // padrão (preventDefault seria ignorado); em engines antigas não há suporte
  // a options, então o terceiro argumento precisa continuar sendo booleano.
  var passiveSupported = false
  try {
    var passiveOpts = Object.defineProperty({}, 'passive', { get: function () { passiveSupported = true } })
    root.addEventListener('testpassive', null, passiveOpts)
    root.removeEventListener('testpassive', null, passiveOpts)
  } catch (e) { passiveSupported = false }

  function init () {
    if (bound) return
    bound = true
    registerTizenKeys()
    document.addEventListener('keydown', onKeyDown, false)
    document.addEventListener('mouseover', onMouseOver, false)
    document.addEventListener('wheel', onWheel, passiveSupported ? { passive: false } : false)
  }

  TV.Nav = {
    KEYS: KEYS,
    isBackKey: isBackKey,
    isChannelUp: isChannelUp,
    isChannelDown: isChannelDown,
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
    movePage: movePage,
    ensureVisible: ensureVisible,
    scrollToTop: animateWindowTo,
    getFocusables: getFocusables
  }
})(window)
