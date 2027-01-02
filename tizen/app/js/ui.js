// EmmanFlix TV (Samsung/Tizen) — componentes de interface: ícones, cards,
// toasts, diálogos e teclado virtual para o controle remoto. ES5 (Tizen 2.3+).
(function (root) {
  'use strict'

  var TV = root.TV = root.TV || {}
  var util = TV.util
  var esc = util.esc

  // -------------------------------------------------------------------------
  // Ícones (SVG inline, herdam a cor do texto)
  // -------------------------------------------------------------------------

  var PATHS = {
    play: 'M8 5.14v13.72a1 1 0 0 0 1.52.85l11.2-6.86a1 1 0 0 0 0-1.7L9.52 4.29A1 1 0 0 0 8 5.14Z',
    pause: 'M7 5h4v14H7V5Zm6 0h4v14h-4V5Z',
    plus: 'M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6V5Z',
    check: 'M9.2 16.2 4.8 11.8l-1.4 1.4 5.8 5.8L21 7.2l-1.4-1.4-10.4 10.4Z',
    star: 'm12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2Z',
    back: 'M15.4 5.6 13.99 4.2 6.2 12l7.8 7.8 1.4-1.4L9 12l6.4-6.4Z',
    close: 'M6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12 19 6.4 17.6 5 12 10.6 6.4 5Z',
    film: 'M4 3h16a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Zm1 2v14h14V5H5Zm2 2h2v2H7V7Zm8 0h2v2h-2V7ZM7 11h2v2H7v-2Zm8 0h2v2h-2v-2ZM7 15h2v2H7v-2Zm8 0h2v2h-2v-2Z',
    tv: 'M3 5h18a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-7v2h4v2H6v-2h4v-2H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm1 2v9h16V7H4Z',
    search: 'M10 3a7 7 0 1 0 4.24 12.56l4.6 4.6 1.41-1.42-4.6-4.6A7 7 0 0 0 10 3Zm0 2a5 5 0 1 1 0 10 5 5 0 0 1 0-10Z',
    clock: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 2a8 8 0 1 1 0 16 8 8 0 0 1 0-16Zm-1 3v6l5 3 1-1.7-4-2.3V7h-2Z',
    trash: 'M9 3h6l1 2h4v2H4V5h4l1-2Zm-3 6h12l-1 12H7L6 9Zm4 2v8h2v-8h-2Zm4 0v8h2v-8h-2Z',
    refresh: 'M12 5V2L7 6l5 4V7a5 5 0 1 1-4.9 6h-2A7 7 0 1 0 12 5Z',
    link: 'M10.6 13.4a1 1 0 0 1 0-1.4l3.5-3.5a1 1 0 0 1 1.4 1.4l-3.5 3.5a1 1 0 0 1-1.4 0Zm-1.4 1.4a4 4 0 0 1 0-5.6l3.5-3.6a4 4 0 0 1 5.7 5.7l-1.9 1.9-1.4-1.4 1.9-2a2 2 0 0 0-2.8-2.8L10.6 9.6a2 2 0 0 0 0 2.8l-1.4 1.4Zm5.6-1.4a4 4 0 0 1 0 5.6l-3.5 3.6a4 4 0 0 1-5.7-5.7l1.9-1.9 1.4 1.4-1.9 2a2 2 0 0 0 2.8 2.8l5.6-5.6a2 2 0 0 0 0-2.8l1.4-1.4Z',
    next: 'M15 5h2v14h-2V5ZM13.5 12 5 6v12l8.5-6Z',
    prev: 'M7 5h2v14H7V5Zm3.5 7 8.5 6V6l-8.5 6Z',
    volume: 'M4 9v6h4l5 4V5L8 9H4Zm12.5 3a4.5 4.5 0 0 0-2.5-4.03v8.06A4.5 4.5 0 0 0 16.5 12Zm-2.5-8v2.06a6.5 6.5 0 0 1 0 11.88V20a8.5 8.5 0 0 0 0-16Z',
    mute: 'M4 9v6h4l5 4V5L8 9H4Zm12.3 0-1.4 1.4 1.6 1.6-1.6 1.6 1.4 1.4 1.6-1.6 1.6 1.6 1.4-1.4-1.6-1.6 1.6-1.6-1.4-1.4-1.6 1.6-1.6-1.6Z',
    settings: 'M19.14 12.94c.04-.31.06-.63.06-.94s-.02-.63-.07-.94l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.61-.22l-2.39.96a7.03 7.03 0 0 0-1.63-.94l-.36-2.54A.5.5 0 0 0 13.9 2h-3.8a.5.5 0 0 0-.5.42l-.36 2.54c-.58.23-1.12.54-1.63.94l-2.39-.96a.5.5 0 0 0-.61.22L2.69 8.48a.5.5 0 0 0 .12.64l2.03 1.58c-.05.31-.07.63-.07.94s.02.63.07.94l-2.03 1.58a.5.5 0 0 0-.12.64l1.92 3.32c.13.23.4.32.61.22l2.39-.96c.5.4 1.05.72 1.63.94l.36 2.54c.04.24.25.42.5.42h3.8c.25 0 .46-.18.5-.42l.36-2.54c.58-.23 1.12-.54 1.63-.94l2.39.96c.22.1.48 0 .61-.22l1.92-3.32a.5.5 0 0 0-.12-.64l-2.03-1.58ZM12 15.5A3.5 3.5 0 1 1 12 8.5a3.5 3.5 0 0 1 0 7Z',
    home: 'M12 3.2 2.5 11h2.7v9h5.1v-6h3.4v6h5.1v-9h2.7L12 3.2Z',
    globe: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm6.9 9h-3.02a15.3 15.3 0 0 0-1.2-5.05A8.02 8.02 0 0 1 18.9 11ZM12 4.04c.84 1.1 1.6 3.1 1.8 6.96h-3.6c.2-3.86.96-5.86 1.8-6.96ZM4.1 13h3.02c.14 1.87.56 3.64 1.2 5.05A8.02 8.02 0 0 1 4.1 13Zm3.02-2H4.1a8.02 8.02 0 0 1 4.22-5.05A15.3 15.3 0 0 0 7.12 11ZM12 19.96c-.84-1.1-1.6-3.1-1.8-6.96h3.6c-.2 3.86-.96 5.86-1.8 6.96Zm2.68-1.91c.64-1.41 1.06-3.18 1.2-5.05h3.02a8.02 8.02 0 0 1-4.22 5.05Z',
    info: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 2a8 8 0 1 1 0 16 8 8 0 0 1 0-16Zm-1 6v6h2v-6h-2Zm0-4v2h2V6h-2Z',
    compass: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 2a8 8 0 1 1 0 16 8 8 0 0 1 0-16Zm4.2 3.8-3.1 6.3-6.3 3.1 3.1-6.3 6.3-3.1Z'
  }

  function icon (name, cls) {
    var d = PATHS[name] || PATHS.info
    return '<svg class="ic' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="' + d + '"/></svg>'
  }

  // -------------------------------------------------------------------------
  // Toast
  // -------------------------------------------------------------------------

  function toast (message, type) {
    var host = document.getElementById('tvToastRoot')
    if (!host) return
    var el = document.createElement('div')
    el.className = 'toast' + (type ? ' ' + type : '')
    el.textContent = String(message === null || message === undefined ? '' : message)
    host.appendChild(el)
    setTimeout(function () {
      util.addClass(el, 'out')
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el) }, 320)
    }, 3200)
  }

  // -------------------------------------------------------------------------
  // Cards e estados
  // -------------------------------------------------------------------------

  function cardHtml (meta, fallbackType, opts) {
    opts = opts || {}
    if (!meta || !meta.id) return ''
    var type = meta.type === 'series' || meta.type === 'movie' ? meta.type : (fallbackType || 'movie')
    var name = meta.name || 'Sem título'
    var poster = TV.Api.posterUrl(meta.poster, 'medium')
    var rating = meta.imdbRating ? '<span class="card-rate">' + icon('star') + esc(meta.imdbRating) + '</span>' : ''
    var key = opts.key || ('card:' + type + ':' + meta.id)
    var tag = opts.continueData || ''
    return '<button type="button" class="card focusable" data-open-title="1" data-type="' + esc(type) + '" data-id="' + esc(meta.id) + '" data-focus-key="' + esc(key) + '"' + tag + ' aria-label="' + esc(name) + '">' +
      '<span class="card-poster">' +
        '<span class="card-fallback">' + esc(name) + '</span>' +
        (poster ? '<img loading="lazy" src="' + esc(poster) + '" alt="" onerror="this.style.display=\'none\'">' : '') +
        rating +
      '</span>' +
      '<span class="card-title">' + esc(name) + '</span>' +
    '</button>'
  }

  function emptyHtml (iconName, title, text, actionsHtml) {
    return '<div class="empty-state">' +
      (iconName ? '<span class="empty-icon">' + icon(iconName) + '</span>' : '') +
      '<h3>' + esc(title || '') + '</h3>' +
      (text ? '<p>' + text + '</p>' : '') +
      (actionsHtml ? '<div class="empty-actions">' + actionsHtml + '</div>' : '') +
    '</div>'
  }

  function errorHtml (title, text, actionId, label) {
    return '<div class="error-box">' +
      '<h3>' + esc(title || 'Algo deu errado') + '</h3>' +
      '<p>' + esc(text || '') + '</p>' +
      (actionId ? '<div class="empty-actions"><button type="button" class="btn btn-primary focusable" id="' + esc(actionId) + '" data-focus-key="error:retry">' + icon('refresh') + '<span>' + esc(label || 'Tentar novamente') + '</span></button></div>' : '') +
    '</div>'
  }

  function spinnerHtml (label) {
    return '<div class="loading-block"><span class="spinner"></span><span>' + esc(label || 'Carregando…') + '</span></div>'
  }

  // -------------------------------------------------------------------------
  // Diálogo de confirmação
  // -------------------------------------------------------------------------

  function confirmDialog (opts) {
    opts = opts || {}
    var overlay = document.createElement('div')
    overlay.className = 'overlay dialog-overlay'
    overlay.setAttribute('role', 'dialog')
    overlay.setAttribute('aria-modal', 'true')
    overlay.innerHTML =
      '<div class="dialog-panel">' +
        '<h3>' + esc(opts.title || 'Confirmar') + '</h3>' +
        '<p>' + (opts.html || esc(opts.text || '')) + '</p>' +
        '<div class="dialog-actions">' +
          '<button type="button" class="btn btn-glass focusable" data-dialog="cancel" data-focus-key="dialog:cancel">' + esc(opts.cancelLabel || 'Cancelar') + '</button>' +
          '<button type="button" class="btn ' + (opts.danger ? 'btn-danger' : 'btn-primary') + ' focusable" data-dialog="ok" data-focus-key="dialog:ok">' + esc(opts.okLabel || 'Confirmar') + '</button>' +
        '</div>' +
      '</div>'
    ;(document.getElementById('tvOverlayRoot') || document.body).appendChild(overlay)
    var closed = false
    function close (ok) {
      if (closed) return
      closed = true
      TV.Nav.pop(overlay)
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay)
      if (ok) { if (opts.onOk) opts.onOk() } else { if (opts.onCancel) opts.onCancel() }
    }
    overlay.addEventListener('click', function (e) {
      var btn = util.closestWithAttr(e.target, 'data-dialog')
      if (!btn) return
      close(btn.getAttribute('data-dialog') === 'ok')
    })
    var initial = overlay.querySelector('[data-focus-key="' + (opts.okFirst ? 'dialog:ok' : 'dialog:cancel') + '"]')
    TV.Nav.push({
      root: overlay,
      type: 'dialog',
      initialFocus: initial,
      onBack: function () { close(false) }
    })
    return overlay
  }

  // -------------------------------------------------------------------------
  // Teclado virtual (D-pad + OK): letras, números e símbolos para URLs/buscas
  // -------------------------------------------------------------------------

  var LETTER_ROWS = [
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
    ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
    ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
    ['z', 'x', 'c', 'v', 'b', 'n', 'm']
  ]
  var SYMBOL_ROWS = [
    ['!', '@', '#', '$', '%', '&', '*', '(', ')', "'"],
    ['-', '_', '=', '+', '[', ']', '{', '}', '\\', '|'],
    [';', ':', '"', ',', '.', '/', '?', '~', '`'],
    ['<', '>', '€', '£', '¥', '•', '°', '^']
  ]

  function keyboard (opts) {
    opts = opts || {}
    var value = String(opts.value === null || opts.value === undefined ? '' : opts.value)
    var maxLen = opts.maxLength || 180
    var symbols = false
    var allowEmpty = opts.allowEmpty !== false
    var overlay = document.createElement('div')
    overlay.className = 'overlay keyboard-overlay'
    overlay.setAttribute('role', 'dialog')
    overlay.setAttribute('aria-modal', 'true')
    overlay.innerHTML =
      '<div class="kb-panel">' +
        '<div class="kb-head"><span class="eyebrow">' + esc(opts.eyebrow || 'Digite com o controle') + '</span><h3>' + esc(opts.title || '') + '</h3></div>' +
        '<div class="kb-preview" id="kbPreview"></div>' +
        '<p class="kb-hint">' + esc(opts.hint || 'Setas: escolher tecla · OK: digitar · Voltar: fechar sem alterar') + '</p>' +
        '<div class="kb-keys" id="kbKeys"></div>' +
      '</div>'
    ;(document.getElementById('tvOverlayRoot') || document.body).appendChild(overlay)

    var preview = overlay.querySelector('#kbPreview')
    var keysHost = overlay.querySelector('#kbKeys')

    function refreshPreview () {
      if (value) preview.innerHTML = '<span class="kb-text">' + esc(value) + '</span><span class="kb-cursor">▌</span>'
      else preview.innerHTML = '<span class="kb-ph">' + esc(opts.placeholder || '') + '</span><span class="kb-cursor">▌</span>'
    }

    function keyHtml (k, label, cls) {
      return '<button type="button" class="kb-key focusable' + (cls ? ' ' + cls : '') + '" data-k="' + esc(k) + '" data-focus-key="kb:' + esc(k) + '">' + esc(label) + '</button>'
    }

    function renderKeys () {
      var rows = symbols ? SYMBOL_ROWS : LETTER_ROWS
      var html = ''
      for (var r = 0; r < rows.length; r++) {
        html += '<div class="kb-row">'
        for (var c = 0; c < rows[r].length; c++) html += keyHtml(rows[r][c], rows[r][c], '')
        html += '</div>'
      }
      html += '<div class="kb-row kb-row-special">' +
        keyHtml(symbols ? 'abc' : 'sym', symbols ? 'ABC' : '?123', 'wide') +
        keyHtml('space', 'Espaço', 'xwide') +
        keyHtml('back', 'Apagar', 'wide') +
        keyHtml('clear', 'Limpar', 'wide') +
        keyHtml('cancel', 'Cancelar', 'wide') +
        keyHtml('done', 'Concluir', 'wide primary') +
      '</div>'
      keysHost.innerHTML = html
    }

    function close (accepted) {
      TV.Nav.pop(overlay)
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay)
      if (accepted) {
        if (opts.onDone) opts.onDone(value.replace(/^\s+|\s+$/g, ''))
      } else if (opts.onCancel) opts.onCancel()
    }

    function handleKey (k) {
      if (k === 'done') {
        if (!allowEmpty && !value.replace(/\s+/g, '')) { toast('Digite algo primeiro.', 'err'); return }
        close(true)
        return
      }
      if (k === 'cancel') { close(false); return }
      if (k === 'sym') {
        symbols = true
        renderKeys()
        refreshPreview()
        // O botão alterna de "?123" (kb:sym) para "ABC" (kb:abc).
        TV.Nav.focusByKey('kb:abc', overlay, true)
        return
      }
      if (k === 'abc') {
        symbols = false
        renderKeys()
        refreshPreview()
        TV.Nav.focusByKey('kb:sym', overlay, true)
        return
      }
      if (k === 'space') { if (value.length < maxLen) value += ' ' }
      else if (k === 'back') value = value.slice(0, -1)
      else if (k === 'clear') value = ''
      else if (value.length < maxLen) value += k
      refreshPreview()
    }

    keysHost.addEventListener('click', function (e) {
      var btn = util.closestWithClass(e.target, 'kb-key')
      if (!btn) return
      handleKey(btn.getAttribute('data-k'))
    })
    overlay.addEventListener('click', function (e) { if (e.target === overlay) close(false) })

    renderKeys()
    refreshPreview()
    // O foco inicial fica nas letras (primeira tecla da fileira QWERTY), não no
    // botão Concluir: pressionar OK logo de cara já digita em vez de fechar.
    TV.Nav.push({
      root: overlay,
      type: 'keyboard',
      initialFocus: overlay.querySelector('[data-focus-key="kb:q"]') || overlay.querySelector('.kb-key.focusable'),
      onBack: function () { close(false) }
    })
    return overlay
  }

  TV.UI = {
    icon: icon,
    toast: toast,
    cardHtml: cardHtml,
    emptyHtml: emptyHtml,
    errorHtml: errorHtml,
    spinnerHtml: spinnerHtml,
    confirm: confirmDialog,
    keyboard: keyboard
  }
})(window)
