// EmmanFlix TV — seletor de fontes (mesma análise/pontuação do site).
(function (root) {
  'use strict'

  var TV = root.TV = root.TV || {}
  var util = TV.util, UI = TV.UI, Api = TV.Api, Nav = TV.Nav
  var esc = util.esc

  var CHIP_DEFS = [
    { id: 'all', label: 'Todas', test: function () { return true } },
    { id: 'pt', label: 'Dublado / Português', test: function (p) { return p._ptAudio } },
    { id: 'direct', label: 'Toca direto (MP4)', test: function (p) { return p._direct } },
    { id: 'hd', label: '1080p', test: function (p) { return p._is1080 } }
  ]

  var current = null

  function close () {
    if (!current) return
    var s = current
    current = null
    s.closed = true
    Nav.pop(s.overlay)
    if (s.overlay.parentNode) s.overlay.parentNode.removeChild(s.overlay)
  }

  function filteredStreams (s) {
    var def = CHIP_DEFS[0]
    for (var i = 0; i < CHIP_DEFS.length; i++) if (CHIP_DEFS[i].id === s.chip) def = CHIP_DEFS[i]
    var terms = s.filter ? s.filter.split(/\s+/).filter(function (t) { return !!t }) : []
    var items = s.parsed.filter(function (p) {
      if (!def.test(p)) return false
      if (!terms.length) return true
      var haystack = (p.label + ' ' + p.main + ' ' + p.details + ' ' + p.addonName + ' ' + p.ext + ' ' + p.filename).toLowerCase()
      for (var j = 0; j < terms.length; j++) if (haystack.indexOf(terms[j]) < 0) return false
      return true
    })
    items.sort(function (a, b) {
      if (b._score !== a._score) return b._score - a._score
      return a._idx - b._idx
    })
    return items
  }

  function skeletonHtml (count) {
    var out = ''
    for (var i = 0; i < count; i++) {
      out += '<div class="stream-skeleton"><span class="sk-block sk-stream-quality"></span><span class="sk-stream-lines"><span class="sk-block sk-stream-line"></span><span class="sk-block sk-stream-line short"></span></span></div>'
    }
    return out
  }

  function listSkeleton () { return skeletonHtml(5) }

  function renderChips (s) {
    var host = s.overlay.querySelector('#pickChips')
    if (s.loading || s.error || !s.parsed.length) {
      host.style.display = 'none'
      host.innerHTML = ''
      return
    }
    host.style.display = 'flex'
    var html = ''
    for (var i = 0; i < CHIP_DEFS.length; i++) {
      var def = CHIP_DEFS[i]
      var count = def.id === 'all' ? s.parsed.length : s.parsed.filter(def.test).length
      var active = s.chip === def.id
      var empty = count === 0 && def.id !== 'all'
      html += '<button type="button" class="fchip focusable' + (active ? ' active' : '') + (empty ? ' disabled' : '') + '" data-chip="' + def.id + '" data-focus-key="pick:chip:' + def.id + '"' + (empty ? ' data-disabled="1"' : '') + '>' +
        esc(def.label) + ' <span class="fchip-count">' + count + '</span></button>'
    }
    host.innerHTML = html
  }

  function renderList (s, focusAfter) {
    var listEl = s.overlay.querySelector('#pickList')
    var countEl = s.overlay.querySelector('#pickCount')
    s.filterBtn.innerHTML = '<span class="pick-filter-label">' + (s.filter ? esc(s.filter) : 'Filtrar fontes (ex.: 720p, mp4, dublado…)') + '</span>' + UI.icon('search')
    util.addClass(s.filterBtn, s.filter ? 'has-filter' : 'no-filter')
    if (!s.filter) util.removeClass(s.filterBtn, 'has-filter')
    renderChips(s)

    if (s.loading) {
      countEl.textContent = 'Carregando…'
      listEl.innerHTML = listSkeleton()
      return
    }
    if (s.error) {
      countEl.textContent = '0 fontes'
      listEl.innerHTML = '<div class="empty"><b>Falha ao buscar fontes.</b><br>' + esc(s.error) + '</div>'
      return
    }
    if (!s.parsed.length) {
      countEl.textContent = '0 fontes'
      var warn = s.warnings.length ? '<br>Addons com erro: ' + esc(s.warnings.join(' · ')) : ''
      listEl.innerHTML = '<div class="empty"><b>Nenhuma fonte encontrada para este título.</b><br>O addon de fontes pode não ter resultados para ele, ou os provedores configurados estão indisponíveis no momento.' + warn + '</div>'
      return
    }

    var items = filteredStreams(s)
    countEl.textContent = items.length === s.parsed.length
      ? s.parsed.length + (s.parsed.length === 1 ? ' fonte' : ' fontes')
      : items.length + ' de ' + s.parsed.length + ' fontes'

    if (!items.length) {
      listEl.innerHTML = '<div class="empty">Nenhuma fonte com esses filtros. Escolha “Todas” ou limpe o filtro para ver as demais.</div>'
      if (focusAfter) Nav.focusByKey('pick:chip:all', s.overlay)
      return
    }

    var ffmpegAvailable = !!(TV.App && TV.App.boot && TV.App.boot.ffmpeg && TV.App.boot.ffmpeg.available)
    var html = ''
    for (var i = 0; i < items.length; i++) {
      var p = items[i]
      var ext = p.ext ? p.ext.toUpperCase() : ''
      var extTag = ext
        ? '<span class="tag ' + (p._direct ? 'direct' : 'mkv') + '">' + esc(ext) + (!p._direct && ffmpegAvailable ? ' · auto' : '') + '</span>'
        : ''
      var ptTag = p._ptAudio ? '<span class="tag pt">Dublado / PT</span>' : ''
      var sizeNote = p._sizeBytes && p._sizeBytes > 8 * 1024 * 1024 * 1024
        ? '<span class="tag warn">' + esc(util.fmtBytes(p._sizeBytes)) + ' · pesado</span>'
        : ''
      var details = p.details ? '<span class="stream-detail">' + esc(p.details) + '</span>' : ''
      html += '<button type="button" class="stream-item focusable" data-index="' + i + '" data-focus-key="pick:item:' + i + '">' +
        '<span class="stream-quality">' + esc(p.label || 'Fonte') + '</span>' +
        '<span class="stream-main">' +
          '<span class="stream-name">' + esc(p.main || p.filename || 'Stream') + '</span>' +
          '<span class="stream-meta">' + ptTag + extTag + sizeNote + details + '</span>' +
        '</span>' +
        '<span class="stream-side">' +
          '<span class="stream-addon">' + esc(p.addonName) + '</span>' +
          '<span class="stream-go">' + UI.icon('play') + '</span>' +
        '</span>' +
      '</button>'
    }
    listEl.innerHTML = html
    listEl.scrollTop = 0
    var buttons = util.$$('.stream-item', listEl)
    for (var b = 0; b < buttons.length; b++) {
      buttons[b].addEventListener('click', function () {
        if (current !== s) return
        var idx = Number(this.getAttribute('data-index'))
        var visible = filteredStreams(s)
        var picked = visible[idx]
        if (!picked) return
        var media = s.media, episode = s.episode, season = s.season
        close()
        TV.Player.open({ media: media, episode: episode, season: season, stream: picked })
      })
    }
    if (focusAfter) {
      var first = listEl.querySelector('.stream-item')
      if (first) Nav.focus(first, true)
    }
  }

  function open (opts) {
    close()
    var ep = opts.episode ? util.extend({}, opts.episode) : null
    if (ep && (ep.season === undefined || ep.season === null)) ep.season = opts.season
    var epText = ep
      ? 'T' + util.pad2(ep.season || 0) + ' E' + util.pad2(ep.episode || 0) + (ep.title ? ' · ' + ep.title : '')
      : ''
    var poster = Api.posterUrl(opts.media.poster, 'medium')

    var overlay = document.createElement('div')
    overlay.className = 'overlay picker-overlay'
    overlay.setAttribute('role', 'dialog')
    overlay.setAttribute('aria-modal', 'true')
    overlay.innerHTML =
      '<div class="picker-panel">' +
        '<div class="picker-head">' +
          '<div class="picker-media">' +
            '<span class="picker-poster">' + (poster ? '<img src="' + esc(poster) + '" alt="" onerror="this.style.display=\'none\'">' : UI.icon('film')) + '</span>' +
            '<div class="picker-title-wrap"><span class="eyebrow">Escolher fonte</span><h3>' + esc(opts.media.name) + '</h3><p>' + esc(epText || (opts.media.type === 'series' ? 'Série' : 'Filme')) + '</p></div>' +
          '</div>' +
          '<div class="picker-head-right"><span class="stream-count" id="pickCount">Carregando…</span><button type="button" class="icon-btn focusable" data-pick="close" data-focus-key="pick:close" aria-label="Fechar">' + UI.icon('close') + '</button></div>' +
        '</div>' +
        '<div class="picker-tools">' +
          '<button type="button" class="pick-filter focusable" id="pickFilterBtn" data-focus-key="pick:filter"></button>' +
        '</div>' +
        '<div class="fchips hscroll" id="pickChips" style="display:none"></div>' +
        '<div class="stream-list vscroll" id="pickList">' + listSkeleton() + '</div>' +
        '<div class="picker-foot"><span class="keyhint"><b>OK</b> escolher fonte</span><span class="keyhint"><b>Voltar</b> fechar</span></div>' +
      '</div>'
    ;(document.getElementById('tvOverlayRoot') || document.body).appendChild(overlay)

    var s = {
      overlay: overlay,
      media: opts.media,
      episode: ep,
      season: ep ? ep.season : (opts.season !== undefined ? opts.season : null),
      parsed: [],
      filter: '',
      chip: 'all',
      loading: true,
      error: null,
      warnings: [],
      closed: false,
      filterBtn: overlay.querySelector('#pickFilterBtn')
    }
    current = s

    overlay.querySelector('[data-pick="close"]').addEventListener('click', close)
    overlay.addEventListener('click', function (e) { if (e.target === overlay) close() })
    s.filterBtn.addEventListener('click', function () {
      if (current !== s) return
      UI.keyboard({
        eyebrow: 'Filtrar fontes',
        title: 'Filtrar por nome, qualidade ou idioma',
        value: s.filter,
        placeholder: 'ex.: 720p, mp4, dublado',
        allowEmpty: true,
        maxLength: 60,
        onDone: function (v) {
          if (current !== s) return
          s.filter = v.toLowerCase()
          renderList(s, true)
        }
      })
    })
    overlay.querySelector('#pickChips').addEventListener('click', function (e) {
      var btn = util.closestWithAttr(e.target, 'data-chip')
      if (!btn || btn.getAttribute('data-disabled') === '1' || current !== s) return
      s.chip = btn.getAttribute('data-chip')
      renderChips(s)
      renderList(s, false)
      var again = overlay.querySelector('[data-chip="' + s.chip + '"]')
      if (again) Nav.focus(again, true)
    })

    Nav.push({
      root: overlay,
      type: 'picker',
      initialFocus: overlay.querySelector('[data-pick="close"]'),
      onBack: close
    })

    Api.getStreams(opts.media.type, ep && ep.id ? ep.id : opts.media.id, function (err, data) {
      if (current !== s || s.closed) return
      if (err) {
        s.loading = false
        s.error = err.message || 'Não foi possível buscar as fontes.'
        renderList(s, false)
        return
      }
      var list = data && Object.prototype.toString.call(data.streams) === '[object Array]' ? data.streams : []
      s.parsed = TV.data.prepareStreams(list)
      s.warnings = data && Object.prototype.toString.call(data.warnings) === '[object Array]' ? data.warnings : []
      s.loading = false
      renderList(s, true)
      if (!s.parsed.length || filteredStreams(s).length === 0) Nav.focusByKey('pick:close', overlay)
    })
  }

  TV.Picker = { open: open, close: close, isOpen: function () { return !!current } }
})(window)
