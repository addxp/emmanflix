// EmmanFlix TV (Samsung/Tizen) — player em tela cheia para torrents
// (direct/remux/transcode), links diretos, legendas externas e navegação entre
// episódios. Usa o AVPlay da TV quando disponível (via TV.Media/avplay.js, que
// entrega a mesma interface do <video>) e o <video> no navegador.
(function (root) {
  'use strict'

  var TV = root.TV = root.TV || {}
  var util = TV.util, UI = TV.UI, Api = TV.Api, Store = TV.store, Nav = TV.Nav
  var esc = util.esc

  var DIRECT_EXTS = { mp4: 1, m4v: 1, webm: 1, mov: 1, ogv: 1, mkv: 1 }
  var STALL_MS = 32000
  var SLOW_HINT_MS = 18000
  var HIDE_UI_MS = 3600
  var VOLUME_KEY = 'cl.volume.v1'

  var state = null
  var pollTimer = null
  var progressTimer = null
  var waitTimer = null
  var slowTimer = null
  var hideTimer = null
  var nextTimer = null
  var osdTimer = null

  function clearTimers () {
    clearTimeout(pollTimer); pollTimer = null
    clearInterval(progressTimer); progressTimer = null
    clearTimeout(waitTimer); waitTimer = null
    clearTimeout(slowTimer); slowTimer = null
    clearTimeout(softTimer); softTimer = null
    clearTimeout(hideTimer); hideTimer = null
    clearInterval(nextTimer); nextTimer = null
    clearTimeout(osdTimer); osdTimer = null
  }

  function readSavedVolume () {
    try {
      var raw = root.localStorage.getItem(VOLUME_KEY)
      if (raw === null) return 1
      var val = Number(raw)
      return isFinite(val) && val >= 0 && val <= 1 ? val : 1
    } catch (e) { return 1 }
  }

  function $(sel, ctx) { return (ctx || document).querySelector(sel) }

  // -------------------------------------------------------------------------
  // Interface do player
  // -------------------------------------------------------------------------

  function isHlsMode (s) {
    return Boolean(s && (s.mode === 'remux' || s.mode === 'transcode'))
  }

  function updateTimeUi (s) {
    var v = s.video
    var cur = isFinite(v.currentTime) && v.currentTime > 0 ? v.currentTime : 0
    // No HLS ao vivo a duração é a da janela deslizante (ou infinita), não a
    // do arquivo; mostrar tempo total/barra proporcionais confundiria.
    var dur = !isHlsMode(s) && isFinite(v.duration) && v.duration > 0 ? v.duration : 0
    var ratio = dur ? Math.min(1, Math.max(0, cur / dur)) : 0
    var pct = (ratio * 100).toFixed(2) + '%'
    s.ui.fill.style.width = pct
    s.ui.thumb.style.left = pct
    s.ui.cur.textContent = util.fmtTime(cur)
    s.ui.dur.textContent = dur ? util.fmtTime(dur) : '--:--'
    updateSubtitleOverlay(s)
  }

  function updateBufferUi (s) {
    if (isHlsMode(s)) { s.ui.buf.style.width = '0%'; return }
    var v = s.video
    var end = 0
    try {
      if (v.buffered && v.buffered.length) end = v.buffered.end(v.buffered.length - 1)
    } catch (e) {}
    var dur = v.duration
    s.ui.buf.style.width = dur && isFinite(dur) && dur > 0 ? (Math.min(100, (end / dur) * 100).toFixed(2) + '%') : '0%'
  }

  function updatePlayUi (s) {
    if (!s || !s.ui) return
    refreshPaused(s)
  }

  function refreshPaused (s) {
    if (!s || state !== s) return
    var box = s.ui.status
    var statusHidden = !box || util.hasClass(box, 'hidden')
    var show = Boolean(s.video.paused) && !s.video.ended && statusHidden && !s.failed && !s.finished && !s.menuOpen
    if (show) util.addClass(s.overlay, 'show-paused')
    else util.removeClass(s.overlay, 'show-paused')
  }

  function wake (s) {
    if (!s || state !== s) return
    util.removeClass(s.overlay, 'hide-ui')
    clearTimeout(hideTimer)
    hideTimer = setTimeout(function () {
      if (state === s && !s.video.paused && !s.finished && !s.failed && !s.menuOpen) util.addClass(s.overlay, 'hide-ui')
    }, HIDE_UI_MS)
  }

  // Aviso rápido no centro superior do player (ex.: "+10 s · 12:34").
  function showOsd (s, text) {
    if (!s || state !== s || !s.ui || !s.ui.osd) return
    s.ui.osd.textContent = text
    util.removeClass(s.ui.osd, 'hidden')
    clearTimeout(osdTimer)
    osdTimer = setTimeout(function () {
      if (state === s && s.ui && s.ui.osd) util.addClass(s.ui.osd, 'hidden')
    }, 1400)
  }

  function updateModeBadge (s) {
    var el = s.ui.modeBadge
    if (!el) return
    var text = 'Direto'
    if (s.mode === 'transcode') text = 'HLS (H.264)'
    else if (s.mode === 'remux') text = 'HLS (remux)'
    else if (s.mode === 'url') text = 'Link direto'
    el.textContent = text
  }

  function torrentStats (status) {
    if (!status) return []
    var peers = status.numPeers || 0
    var items = [peers + (peers === 1 ? ' peer' : ' peers')]
    if (status.downloadSpeed) items.push(util.fmtBytes(status.downloadSpeed) + '/s')
    if (status.ready) {
      if (status.bufferedBytes) items.push(util.fmtBytes(status.bufferedBytes) + ' no buffer')
      else if (status.progress) items.push(Math.round((status.progress || 0) * 100) + '% em cache')
    }
    return items
  }

  function setStatus (s, opts) {
    if (!s || state !== s) return
    opts = opts || {}
    var box = s.ui.status
    if (s.menuOpen) closeMenu(s)
    if (s.statusHasActions) Nav.blur()
    var actions = opts.actions || []
    var stats = opts.stats || []
    var statsHtml = ''
    for (var i = 0; i < stats.length; i++) statsHtml += '<span>' + esc(stats[i]) + '</span>'
    var actionsHtml = ''
    for (var a = 0; a < actions.length; a++) {
      actionsHtml += '<button type="button" class="btn btn-sm focusable ' + (actions[a].kind === 'primary' ? 'btn-primary' : 'btn-glass') + '" data-act="' + a + '" data-focus-key="player:act:' + a + '">' + esc(actions[a].label) + '</button>'
    }
    box.className = 'player-status' + (opts.spinner ? '' : ' no-spinner') + (opts.soft ? ' soft' : '')
    box.innerHTML =
      (opts.spinner ? '<span class="spinner big-spinner"></span>' : '') +
      '<h4>' + esc(opts.title || '') + '</h4>' +
      '<p class="player-status-text">' + (opts.html || esc(opts.text || '')) + '</p>' +
      '<div class="stats">' + statsHtml + '</div>' +
      (actionsHtml ? '<div class="actions">' + actionsHtml + '</div>' : '')
    var buttons = util.$$('[data-act]', box)
    for (var b = 0; b < buttons.length; b++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var idx = Number(btn.getAttribute('data-act'))
          var act = actions[idx]
          if (act && act.onClick) act.onClick()
        })
      })(buttons[b])
    }
    s.statusHasActions = actions.length > 0
    s.softVisible = !!opts.soft
    updateSubtitleOverlay(s)
    util.removeClass(s.overlay, 'hide-ui')
    if (actions.length) {
      var first = buttons[0]
      if (first) Nav.focus(first, true)
    }
    refreshPaused(s)
  }

  function hideStatus (s) {
    if (!s || !s.ui) return
    if (s.statusHasActions) Nav.blur()
    s.statusHasActions = false
    s.softVisible = false
    util.addClass(s.ui.status, 'hidden')
    updateSubtitleOverlay(s)
    refreshPaused(s)
  }

  function updateStats (s, status) {
    if (!s || !s.ui) return
    if (util.hasClass(s.ui.status, 'hidden')) return
    var holder = s.ui.status.querySelector('.stats')
    if (!holder) return
    var stats = torrentStats(status)
    var html = ''
    for (var i = 0; i < stats.length; i++) html += '<span>' + esc(stats[i]) + '</span>'
    holder.innerHTML = html
  }

  // -------------------------------------------------------------------------
  // Progresso assistido
  // -------------------------------------------------------------------------

  function saveProgress (s, force) {
    if (!s || !s.media) return
    var v = s.video
    var dur = isFinite(v.duration) && v.duration > 0 ? v.duration : 0
    var cur = isFinite(v.currentTime) ? v.currentTime : 0
    if (isHlsMode(s)) {
      // Janela ao vivo do HLS: posição/duração não correspondem ao arquivo.
      // Só registra o término quando o servidor confirmou o fim do stream.
      if (!s.finished) return
      dur = 0
      cur = 0
    } else {
      if (!dur) return
      if (!force && cur < 5) return
    }
    Store.saveProgress({
      key: s.progressKey,
      metaKey: s.metaKey,
      type: s.media.type,
      id: s.media.id,
      name: s.media.name,
      poster: s.media.poster || '',
      background: s.media.background || '',
      season: s.episode ? s.episode.season : null,
      episode: s.episode ? s.episode.episode : null,
      episodeId: s.episode ? s.episode.id : null,
      episodeTitle: s.episode ? (s.episode.title || '') : '',
      currentTime: cur,
      duration: dur,
      finished: Boolean(s.finished)
    })
  }

  function startProgressTimer (s) {
    clearInterval(progressTimer)
    progressTimer = setInterval(function () {
      if (state === s && !s.failed && !s.finished) saveProgress(s, false)
    }, 5000)
  }

  // -------------------------------------------------------------------------
  // Episódios
  // -------------------------------------------------------------------------

  function normalizedVideos (s) {
    var raw = s.videos || (s.media && s.media.meta && s.media.meta.videos)
    if (Object.prototype.toString.call(raw) !== '[object Array]') return []
    var out = []
    for (var i = 0; i < raw.length; i++) {
      var v = raw[i]
      if (!v || !(Number(v.episode) > 0)) continue
      var copy = util.extend({}, v)
      copy.season = Number(copy.season) || 0
      copy.episode = Number(copy.episode) || 0
      out.push(copy)
    }
    return out
  }

  function findNextEpisode (videos, current) {
    if (!current) return null
    var cs = Number(current.season), ce = Number(current.episode)
    var candidates = []
    for (var i = 0; i < videos.length; i++) {
      var v = videos[i]
      if (!v || !(Number(v.episode) > 0)) continue
      var s = Number(v.season), e = Number(v.episode)
      if (s > cs || (s === cs && e > ce)) candidates.push({ v: v, s: s, e: e })
    }
    candidates.sort(function (a, b) { return a.s - b.s || a.e - b.e })
    return candidates.length ? candidates[0].v : null
  }

  function findPreviousEpisode (videos, current) {
    if (!current) return null
    var cs = Number(current.season), ce = Number(current.episode)
    var candidates = []
    for (var i = 0; i < videos.length; i++) {
      var v = videos[i]
      if (!v || !(Number(v.episode) > 0)) continue
      var s = Number(v.season), e = Number(v.episode)
      if (s < cs || (s === cs && e < ce)) candidates.push({ v: v, s: s, e: e })
    }
    candidates.sort(function (a, b) { return b.s - a.s || b.e - a.e })
    return candidates.length ? candidates[0].v : null
  }

  function updateEpisodeNav (s) {
    var videos = normalizedVideos(s)
    s.prevEp = findPreviousEpisode(videos, s.episode)
    s.nextEp = findNextEpisode(videos, s.episode)
  }

  function goToEpisode (s, target) {
    if (!s || !target) return
    var mediaCopy = util.extend({}, s.media)
    if (s.videos) mediaCopy.meta = util.extend({}, s.media.meta || {}, { videos: s.videos })
    var ep = {
      id: target.id,
      season: Number(target.season) || 0,
      episode: Number(target.episode) || 0,
      title: target.title || '',
      overview: target.overview || '',
      thumbnail: target.thumbnail || ''
    }
    closePlayer()
    TV.Picker.open({ media: mediaCopy, episode: ep, season: ep.season })
  }

  // -------------------------------------------------------------------------
  // Legendas externas
  //  - no <video> (navegador): WebVTT em Blob + <track> nativo;
  //  - no AVPlay (TV Samsung): o AVPlay só aceita legenda externa em arquivo
  //    local, então o player desenha as falas em uma camada HTML sobre o vídeo
  //    (o WebVTT é baixado do servidor e vira uma lista de cues por tempo).
  // -------------------------------------------------------------------------

  function resetSubs (s) {
    // Invalida carregamentos de legenda que ainda estejam em andamento.
    s.subGen = (s.subGen || 0) + 1
    if (s.subTracks && s.subTracks.length) {
      for (var i = 0; i < s.subTracks.length; i++) {
        var e = s.subTracks[i]
        if (e.trackEl && e.trackEl.parentNode) e.trackEl.parentNode.removeChild(e.trackEl)
        if (e.blobUrl) { try { URL.revokeObjectURL(e.blobUrl) } catch (err) {} }
      }
    }
    s.subTracks = []
    s.subIndex = -1
    s.subActive = null
    s.subCues = []
    s.shownCue = null
    s.shownSubsHidden = false
    if (s.ui && s.ui.subs) {
      s.ui.subs.innerHTML = ''
      util.addClass(s.ui.subs, 'hidden')
    }
    var old = s.video ? util.$$('track', s.video) : []
    for (var t = 0; t < old.length; t++) if (old[t].parentNode) old[t].parentNode.removeChild(old[t])
    updateSubBadge(s)
  }

  function updateSubBadge (s) {
    var el = s.ui && s.ui.subBadge
    if (!el) return
    if (s.subIndex < 0) { el.textContent = 'Legenda: desligada'; return }
    var e = s.subTracks[s.subIndex]
    if (!e) { el.textContent = 'Legenda: desligada'; return }
    var extra = e.status === 'loading' ? ' (carregando…)' : (e.status === 'error' ? ' (indisponível)' : '')
    el.textContent = 'Legenda: ' + e.label + extra
  }

  function decodeEntities (text) {
    return String(text || '')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#0*39;|&apos;/gi, "'")
      .replace(/&#(\d+);/g, function (m, n) {
        var c = parseInt(n, 10)
        return isFinite(c) && c > 31 && c < 65536 ? String.fromCharCode(c) : ''
      })
      .replace(/&amp;/gi, '&')
  }

  function cleanCueText (raw) {
    // Remove marcação de estilo do WebVTT (<i>, <b>, <c...>, <font...>) e
    // comandos de posição; o texto exibido é sempre escapado antes do HTML.
    var text = String(raw || '')
      .replace(/<[^>]*>/g, '')
      .replace(/\{\\[^}]*\}/g, '')
    return esc(decodeEntities(text)).replace(/\r?\n/g, '<br>')
  }

  function parseVttTime (h, m, s, ms) {
    var hh = h ? parseInt(h, 10) : 0
    return hh * 3600 + parseInt(m, 10) * 60 + parseInt(s, 10) + parseInt(ms, 10) / 1000
  }

  function parseVtt (text) {
    var out = []
    var src = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
    var blocks = src.split(/\n{2,}/)
    var re = /^(?:(\d{1,3}):)?(\d{2}):(\d{2})[.,](\d{1,3})\s+-->\s+(?:(\d{1,3}):)?(\d{2}):(\d{2})[.,](\d{1,3})/
    for (var i = 0; i < blocks.length; i++) {
      var lines = blocks[i].split('\n')
      if (/^\s*NOTE\b/.test(lines[0] || '')) continue
      var timeLine = -1
      var m = null
      for (var j = 0; j < lines.length; j++) {
        m = re.exec(lines[j])
        if (m) { timeLine = j; break }
      }
      if (timeLine < 0 || !m) continue
      var start = parseVttTime(m[1], m[2], m[3], m[4])
      var end = parseVttTime(m[5], m[6], m[7], m[8])
      if (!(end > start)) continue
      var html = cleanCueText(lines.slice(timeLine + 1).join('\n'))
      if (!html) continue
      out.push({ start: start, end: end, html: html })
    }
    out.sort(function (a, b) { return a.start - b.start || a.end - b.end })
    return out
  }

  function findCueAt (cues, t) {
    for (var i = 0; i < cues.length; i++) {
      var c = cues[i]
      if (c.start > t) break
      if (t >= c.start && t < c.end) return c
    }
    return null
  }

  function updateSubtitleOverlay (s) {
    if (!s || !s.avMode || state !== s) return
    var el = s.ui && s.ui.subs
    if (!el) return
    var cue = null
    if (s.subActive && s.subActive.status === 'ready' && s.subCues && s.subCues.length) {
      var t = s.video && isFinite(s.video.currentTime) ? s.video.currentTime : 0
      cue = findCueAt(s.subCues, t)
    }
    // Com o menu de reprodução ou uma tela de status/erro por cima, a legenda
    // some para não ficar atrás dos botões.
    var hide = !cue || s.menuOpen || s.statusHasActions
    if (cue === s.shownCue && hide === s.shownSubsHidden) return
    s.shownCue = cue
    s.shownSubsHidden = hide
    if (hide) {
      el.innerHTML = ''
      util.addClass(el, 'hidden')
      return
    }
    el.innerHTML = '<span class="player-subs-text">' + cue.html + '</span>'
    util.removeClass(el, 'hidden')
  }

  function syncSubtitleOverlay (s) {
    if (!s || !s.avMode) return
    var entry = s.subIndex >= 0 ? s.subTracks[s.subIndex] : null
    s.subActive = entry || null
    s.subCues = entry && entry.status === 'ready' && entry.cues ? entry.cues : []
    updateSubtitleOverlay(s)
  }

  function applySubModes (s) {
    if (s.avMode) {
      syncSubtitleOverlay(s)
      return
    }
    for (var i = 0; i < s.subTracks.length; i++) {
      var e = s.subTracks[i]
      if (!e.trackEl) continue
      var mode = (i === s.subIndex && e.status === 'ready') ? 'showing' : 'disabled'
      try { if (e.trackEl.track) e.trackEl.track.mode = mode } catch (err) {}
      try { e.trackEl.mode = mode } catch (err2) {}
    }
  }

  function loadSubtitle (s, entry, index) {
    var gen = s.subGen
    var url = Api.url('/api/torrent/' + encodeURIComponent(s.infoHash) + '/subs/' + entry.sub.index + '.vtt')
    Api.requestText(url, 35000, function (err, text) {
      if (state !== s || s.closed || gen !== s.subGen) return
      if (err || !text) {
        entry.status = 'error'
        if (s.subIndex === index) {
          if (s.avMode) applySubModes(s)
          updateSubBadge(s)
        }
        return
      }
      var clean = String(text).replace(/^\uFEFF/, '')
      if (!/^WEBVTT/.test(clean)) clean = 'WEBVTT\n\n' + clean
      if (s.avMode) {
        entry.cues = parseVtt(clean)
        entry.status = 'ready'
        applySubModes(s)
        if (s.subIndex === index) updateSubBadge(s)
        return
      }
      // Mantém as falas um pouco acima da barra de controles do player.
      clean = clean.replace(/^([^\r\n]*-->[^\r\n]*)$/gm, function (line) {
        if (/\bline:/.test(line)) return line
        return line + ' line:80% align:center'
      })
      var blobUrl
      try {
        var blob = new Blob([clean], { type: 'text/vtt;charset=utf-8' })
        blobUrl = URL.createObjectURL(blob)
      } catch (e) {
        entry.status = 'error'
        if (s.subIndex === index) { applySubModes(s); updateSubBadge(s) }
        return
      }
      if (state !== s || s.closed || gen !== s.subGen) { try { URL.revokeObjectURL(blobUrl) } catch (e2) {} return }
      entry.blobUrl = blobUrl
      entry.status = 'ready'
      var track = document.createElement('track')
      track.kind = 'subtitles'
      track.label = entry.sub.label
      track.srclang = entry.sub.lang === 'und' ? '' : entry.sub.lang
      track.src = blobUrl
      s.video.appendChild(track)
      entry.trackEl = track
      applySubModes(s)
      if (s.subIndex === index) updateSubBadge(s)
    })
  }

  // Baixa a legenda apenas quando ela é escolhida (evita dezenas de XHR de uma vez).
  function ensureSubtitleLoaded (s, index) {
    var e = s.subTracks[index]
    if (!e || e.status !== 'idle') return
    e.status = 'loading'
    loadSubtitle(s, e, index)
  }

  function startSubTitles (s) {
    var tracks = TV.data.subtitleTracks(s.files || [])
    s.subTracks = []
    s.subIndex = -1
    for (var i = 0; i < tracks.length; i++) {
      s.subTracks.push({ sub: tracks[i], label: tracks[i].label, lang: tracks[i].lang, trackEl: null, blobUrl: '', cues: [], status: 'idle' })
      // A primeira faixa costuma ser pt-BR/pt (ordenadas por prioridade).
      if (i === 0 && (tracks[i].lang === 'pt-BR' || tracks[i].lang === 'pt')) s.subIndex = 0
    }
    if (s.subIndex >= 0) ensureSubtitleLoaded(s, s.subIndex)
    updateSubBadge(s)
  }

  function cycleSubtitle (s) {
    if (!s.subTracks || !s.subTracks.length) {
      UI.toast('Este arquivo não tem legendas externas.')
      return
    }
    s.subIndex = s.subIndex + 1
    if (s.subIndex >= s.subTracks.length) s.subIndex = -1
    if (s.subIndex >= 0) ensureSubtitleLoaded(s, s.subIndex)
    applySubModes(s)
    updateSubBadge(s)
    if (s.subIndex < 0) UI.toast('Legenda desligada')
    else {
      var e = s.subTracks[s.subIndex]
      UI.toast('Legenda: ' + e.label + (e.status === 'loading' ? ' (carregando…)' : (e.status === 'error' ? ' (indisponível)' : '')))
    }
  }

  // -------------------------------------------------------------------------
  // Reprodução
  // -------------------------------------------------------------------------

  function clearVidTimers () {
    clearTimeout(waitTimer); waitTimer = null
    clearTimeout(slowTimer); slowTimer = null
  }

  function tryPlay (s) {
    try {
      var p = s.video.play()
      if (p && typeof p.catch === 'function') p.catch(function () { if (state === s) refreshPaused(s) })
    } catch (e) { refreshPaused(s) }
  }

  function togglePlay (s) {
    if (!s) return
    var v = s.video
    if (v.paused || v.ended) {
      if (v.ended) s.finished = false
      tryPlay(s)
    } else {
      v.pause()
    }
  }

  function seekBy (s, delta) {
    var v = s.video
    if (!isFinite(v.duration) || v.duration <= 0) {
      if (isHlsMode(s)) UI.toast('Busca por tempo indisponível no modo HLS. Use uma fonte direta para avançar ou voltar.')
      return false
    }
    var target = Math.max(0, Math.min(v.duration - 0.25, (isFinite(v.currentTime) ? v.currentTime : 0) + delta))
    try { v.currentTime = target } catch (e) {}
    updateTimeUi(s)
    return true
  }

  // -------------------------------------------------------------------------
  // Menu de reprodução (▲/▼): controle remoto navega pelos botões
  // -------------------------------------------------------------------------

  function subtitleMenuLabel (s) {
    if (!s.subTracks || !s.subTracks.length) return 'Legendas (nenhuma)'
    if (s.subIndex < 0) return 'Legendas: desligada'
    var e = s.subTracks[s.subIndex]
    if (!e) return 'Legendas: desligada'
    return 'Legendas: ' + e.label + (e.status === 'loading' ? ' (carregando…)' : (e.status === 'error' ? ' (indisponível)' : ''))
  }

  function menuItems (s) {
    var paused = s.video.paused || s.video.ended
    var items = [
      { id: 'play', label: paused ? 'Continuar' : 'Pausar', primary: true },
      { id: 'back', label: 'Voltar 10 s' },
      { id: 'fwd', label: 'Avançar 10 s' },
      { id: 'subs', label: subtitleMenuLabel(s) }
    ]
    if (s.prevEp) items.push({ id: 'prev', label: 'Episódio anterior' })
    if (s.nextEp) items.push({ id: 'next', label: 'Próximo episódio' })
    items.push({ id: 'source', label: 'Trocar fonte' })
    items.push({ id: 'close', label: 'Sair do player' })
    return items
  }

  function renderMenu (s, focusId) {
    var host = s.ui && s.ui.menu
    if (!host) return
    var items = menuItems(s)
    var html = '<p class="player-menu-title">Controles da reprodução</p><div class="player-menu-grid">'
    for (var i = 0; i < items.length; i++) {
      var it = items[i]
      html += '<button type="button" class="btn btn-sm btn-' + (it.primary ? 'primary' : 'glass') + ' focusable" data-menu="' + it.id + '" data-focus-key="player:menu:' + it.id + '">' + esc(it.label) + '</button>'
    }
    html += '</div>'
    host.innerHTML = html
    if (focusId) {
      var btn = host.querySelector('[data-menu="' + focusId + '"]')
      if (btn) Nav.focus(btn, true)
    }
  }

  function openMenu (s) {
    if (!s || state !== s || s.failed || s.finished || s.statusHasActions) return
    if (!s.ui || !s.ui.menu) return
    // Enquanto uma tela de carregamento/aviso está visível, o menu não abre.
    if (s.ui.status && !util.hasClass(s.ui.status, 'hidden')) return
    s.menuOpen = true
    util.removeClass(s.overlay, 'hide-ui')
    clearTimeout(hideTimer)
    util.removeClass(s.ui.menu, 'hidden')
    renderMenu(s, 'play')
    updateSubtitleOverlay(s)
    refreshPaused(s)
    wake(s)
  }

  function closeMenu (s) {
    if (!s || !s.menuOpen) return
    s.menuOpen = false
    Nav.blur()
    if (s.ui && s.ui.menu) util.addClass(s.ui.menu, 'hidden')
    if (state === s) {
      updateSubtitleOverlay(s)
      refreshPaused(s)
      wake(s)
    }
  }

  function handleMenuAction (s, id) {
    if (!s || state !== s) return
    if (id === 'play') {
      closeMenu(s)
      togglePlay(s)
      wake(s)
      return
    }
    if (id === 'back' || id === 'fwd') {
      var delta = id === 'back' ? -10 : 10
      if (seekBy(s, delta)) {
        closeMenu(s)
        showOsd(s, (delta < 0 ? '−10 s' : '+10 s') + ' · ' + util.fmtTime(s.video.currentTime))
        wake(s)
      }
      return
    }
    if (id === 'subs') {
      cycleSubtitle(s)
      renderMenu(s, 'subs')
      wake(s)
      return
    }
    if (id === 'prev') {
      if (s.prevEp) goToEpisode(s, s.prevEp)
      return
    }
    if (id === 'next') {
      if (s.nextEp) goToEpisode(s, s.nextEp)
      return
    }
    if (id === 'source') { switchSource(s); return }
    if (id === 'close') { closePlayer(); return }
  }

  function ffmpegAvailable (s) {
    if (s && s.status && s.status.ffmpeg) return !!s.status.ffmpeg.available
    return !!(TV.App && TV.App.boot && TV.App.boot.ffmpeg && TV.App.boot.ffmpeg.available)
  }

  function errorActions (s) {
    var actions = []
    var hasFfmpeg = ffmpegAvailable(s)
    if (s.infoHash) {
      if (s.mode === 'direct' && hasFfmpeg) {
        actions.push({ label: 'Tentar via HLS (remux)', kind: 'primary', onClick: function () { switchSourceMode(s, 'remux') } })
        actions.push({ label: 'Forçar transcodificação (H.264)', onClick: function () { switchSourceMode(s, 'transcode') } })
      } else if (s.mode === 'remux' && hasFfmpeg) {
        actions.push({ label: 'Forçar transcodificação (H.264)', kind: 'primary', onClick: function () { switchSourceMode(s, 'transcode') } })
      }
      actions.push({ label: 'Tentar novamente', kind: actions.length ? 'ghost' : 'primary', onClick: function () { retryTorrent(s) } })
    } else if (s.stream && s.stream.infoHash) {
      actions.push({ label: 'Tentar novamente', kind: 'primary', onClick: function () { retryTorrent(s) } })
    } else if (s.stream && s.stream.isDirectUrl) {
      actions.push({ label: 'Tentar novamente', kind: 'primary', onClick: function () { playVideoUrl(s, s.stream.url) } })
    }
    actions.push({ label: 'Escolher outra fonte', kind: actions.length ? 'ghost' : 'primary', onClick: function () { switchSource(s) } })
    return actions
  }

  function showTorrentError (s, message) {
    if (state !== s) return
    clearTimeout(pollTimer); pollTimer = null
    clearVidTimers()
    clearTimeout(slowTimer); slowTimer = null
    clearInterval(progressTimer); progressTimer = null
    clearInterval(nextTimer); nextTimer = null
    s.failed = true
    s.softVisible = false
    try { s.video.pause() } catch (e) {}
    var clean = util.stripTags(message || 'O torrent não respondeu. Ele pode estar sem peers no momento.')
    setStatus(s, {
      title: 'Não foi possível abrir esta fonte',
      text: clean,
      spinner: false,
      stats: torrentStats(s.status),
      actions: errorActions(s)
    })
  }

  function showTruncatedEnd (s, detail) {
    if (state !== s) return
    clearTimeout(pollTimer); pollTimer = null
    clearVidTimers()
    clearTimeout(slowTimer); slowTimer = null
    clearInterval(progressTimer); progressTimer = null
    clearInterval(nextTimer); nextTimer = null
    s.failed = true
    s.softVisible = false
    try { s.video.pause() } catch (e) {}
    var extra = detail ? util.stripTags(detail) + ' ' : ''
    setStatus(s, {
      title: 'Reprodução interrompida',
      text: extra + 'O vídeo parou antes do fim do arquivo — o episódio ou filme não terminou. Tente novamente, force a transcodificação ou escolha outra fonte.',
      spinner: false,
      stats: torrentStats(s.status),
      actions: errorActions(s)
    })
  }

  function retryTorrent (s) {
    if (!s || state !== s) return
    if (!s.stream || !s.stream.infoHash) { switchSource(s); return }
    clearTimeout(pollTimer); pollTimer = null
    clearInterval(progressTimer); progressTimer = null
    clearInterval(nextTimer); nextTimer = null
    clearVidTimers()
    s.playingPrepared = false
    s.started = false
    s.finished = false
    s.failed = false
    s.endedChecking = false
    s.softVisible = false
    s.hlsToken = ''
    s.fellBack = false
    s.lastStreamError = null
    s.lastError = null
    try { s.video.pause(); s.video.removeAttribute('src'); s.video.load() } catch (e) {}
    resetSubs(s)
    startTorrent(s)
  }

  function switchSourceMode (s, mode) {
    if (!s || state !== s) return
    if (!s.infoHash || (s.fileIdx === null && s.fileIdx !== 0)) return
    s.playingPrepared = false
    s.mode = mode
    s.hlsToken = ''
    s.endedChecking = false
    // Troca manual: remux/transcode não devem cair de novo no fallback automático.
    if (mode !== 'direct') s.fellBack = true
    s.failed = false
    s.finished = false
    s.started = false
    s.softVisible = false
    clearVidTimers()
    try { s.video.pause() } catch (e) {}
    prepareAndPlay(s, (s.files && s.files[s.fileIdx]) || {})
  }

  // Avisa o servidor sobre pausa/retomada no HLS: com a reprodução pausada o
  // timeout de sessão ociosa passa a ser longo (20 min) em vez de 2 min.
  function hlsControl (s, action) {
    if (!s || !s.infoHash || !s.hlsToken || !isHlsMode(s)) return
    var path = '/api/torrent/' + encodeURIComponent(s.infoHash) + '/hls/' + s.fileIdx +
      '/control?mode=' + encodeURIComponent(s.mode === 'transcode' ? 'transcode' : 'remux') +
      '&t=' + encodeURIComponent(s.hlsToken)
    try { Api.request('POST', path, { action: action }, function () {}) } catch (e) {}
  }

  // Fallback automático: arquivo direto (MP4/MKV etc.) falhou no pipeline
  // nativo; tenta uma única vez via HLS (remux) no mesmo torrent.
  function fallbackToHls (s) {
    if (!s || state !== s || !s.infoHash || s.mode !== 'direct' || s.fellBack || !ffmpegAvailable(s)) return false
    s.fellBack = true
    s.mode = 'remux'
    s.softVisible = false
    s.failed = false
    s.finished = false
    s.started = false
    s.endedChecking = false
    clearVidTimers()
    try { s.video.pause() } catch (e) {}
    UI.toast('A reprodução direta falhou; tentando via HLS (remux)…')
    prepareAndPlay(s, (s.files && s.files[s.fileIdx]) || {})
    return true
  }

  function switchSource (s) {
    if (!s) return
    var mediaCopy = util.extend({}, s.media)
    if (s.videos) mediaCopy.meta = util.extend({}, s.media.meta || {}, { videos: s.videos })
    var ep = s.episode, season = ep ? ep.season : null
    closePlayer()
    TV.Picker.open({ media: mediaCopy, episode: ep, season: season })
  }

  function armSlowHint (s) {
    clearTimeout(slowTimer)
    slowTimer = setTimeout(function () {
      if (state !== s || s.started || s.finished || s.failed) return
      var isUrl = s.mode === 'url' || !s.infoHash
      setStatus(s, {
        title: isUrl ? 'O vídeo está demorando para carregar' : 'Ainda buscando dados…',
        text: isUrl
          ? 'A fonte selecionada não respondeu a tempo. Tente novamente ou escolha outra fonte.'
          : 'Os peers estão demorando para enviar os primeiros trechos. Fontes com mais seeds (👤) ou em MP4 costumam iniciar mais rápido.',
        spinner: true,
        stats: torrentStats(s.status),
        actions: [
          { label: 'Escolher outra fonte', kind: 'primary', onClick: function () { switchSource(s) } },
          { label: 'Continuar aguardando', onClick: function () {
            if (state !== s) return
            setStatus(s, {
              title: 'Preparando reprodução…',
              text: isUrl ? 'Aguardando a fonte responder…' : 'Aguardando os primeiros dados dos peers…',
              spinner: true,
              stats: torrentStats(s.status)
            })
            armSlowHint(s)
          } }
        ]
      })
    }, SLOW_HINT_MS)
  }

  function armStallWatch (s) {
    clearTimeout(waitTimer)
    waitTimer = setTimeout(function () {
      if (state !== s || s.finished || s.failed) return
      var v = s.video
      if (v.readyState >= 3 || v.paused) return
      if (s.infoHash) {
        showTorrentError(s, 'Os peers pararam de enviar dados para esta fonte. Tente uma fonte com mais seeds, um arquivo MP4 ou mais leve.')
      } else {
        s.failed = true
        setStatus(s, {
          title: 'O vídeo está demorando para carregar',
          text: 'A fonte selecionada não respondeu a tempo.',
          spinner: false,
          actions: [{ label: 'Escolher outra fonte', kind: 'primary', onClick: function () { switchSource(s) } }]
        })
      }
    }, STALL_MS)
  }

  function playVideoUrl (s, url) {
    s.mode = 'url'
    s.failed = false
    s.finished = false
    s.started = false
    s.playingPrepared = true
    s.subTracks = []
    s.subIndex = -1
    updateModeBadge(s)
    updateSubBadge(s)
    setStatus(s, { title: 'Carregando vídeo…', text: 'Abrindo a fonte selecionada.', spinner: true })
    s.video.src = url
    s.video.load()
    startProgressTimer(s)
    armSlowHint(s)
  }

  function newHlsToken () {
    return 'tv' + Math.random().toString(36).slice(2, 10) + new Date().getTime().toString(36).slice(-4)
  }

  function prepareAndPlay (s, file) {
    var hash = s.infoHash
    var idx = s.fileIdx
    var hasFfmpeg = ffmpegAvailable(s)
    clearVidTimers()
    s.softVisible = false
    s.failed = false
    s.finished = false
    s.started = false
    s.endedChecking = false
    s.lastStreamError = null
    s.modeStartedAt = new Date().getTime()
    resetSubs(s)

    var base = Api.url('/api/torrent/' + encodeURIComponent(hash) + '/stream/' + idx)
    // 'direct' entrega o arquivo como está: no Tizen o AVPlay toca MP4 e
    // Matroska (H.264/HEVC etc.) direto do servidor. 'remux' e 'transcode'
    // usam HLS com segmentos MPEG-TS, que é o formato que o AVPlay reproduz
    // com mais confiabilidade (o <video> do Tizen não toca HLS).
    var target = s.mode
    if (target !== 'remux' && target !== 'transcode') {
      target = DIRECT_EXTS[s.ext] ? 'direct' : 'remux'
    }
    var streamUrl
    if (target === 'direct') {
      streamUrl = base
    } else {
      if (!hasFfmpeg) {
        s.playingPrepared = false
        s.failed = true
        s.mode = target
        updateModeBadge(s)
        setStatus(s, {
          title: 'Formato .' + String(s.ext || '').toUpperCase() + ' não suportado',
          text: 'O servidor não tem ffmpeg disponível para converter este arquivo. Escolha uma fonte em MP4/MKV/WebM ou peça para ativarem o ffmpeg no servidor.',
          spinner: false,
          actions: [{ label: 'Escolher outra fonte', kind: 'primary', onClick: function () { switchSource(s) } }]
        })
        return
      }
      s.hlsToken = newHlsToken()
      streamUrl = Api.url('/api/torrent/' + encodeURIComponent(hash) + '/hls/' + idx + '/index.m3u8?mode=' + target + '&t=' + encodeURIComponent(s.hlsToken))
    }
    s.mode = target

    s.playingPrepared = true
    updateModeBadge(s)
    var isHls = target === 'remux' || target === 'transcode'
    setStatus(s, {
      title: 'Preparando reprodução…',
      text: isHls && target === 'remux'
        ? 'Convertendo o contêiner em tempo real (HLS/ffmpeg). O vídeo começa assim que os primeiros trechos chegam.'
        : isHls
          ? 'Transcodificando para H.264 em tempo real (HLS). Pode levar alguns segundos e usar bastante CPU.'
          : 'Carregando os primeiros trechos do arquivo.',
      spinner: true
    })
    s.video.src = streamUrl
    s.video.load()
    startSubTitles(s)
    startProgressTimer(s)
    armSlowHint(s)
    wake(s)
    // Garante o polling de status mesmo quando a troca de modo veio de uma
    // tela de erro (que limpou o timer); schedulePoll é idempotente.
    if (s.infoHash) schedulePoll(s, 1500)
  }

  function applyTorrentStatus (s, status) {
    if (state !== s || !status) return
    if (!status.ready) {
      if (status.error) { showTorrentError(s, status.error); return }
      updateStats(s, status)
      var box = s.ui.status
      if (box && !util.hasClass(box, 'hidden')) {
        var text = box.querySelector('.player-status-text')
        if (text) text.innerHTML = esc((status.name ? '“' + status.name + '” — ' : '') + 'Buscando metadados e peers. Isso pode levar alguns segundos.')
      }
      return
    }
    if (!s.playingPrepared) {
      if (status.error) { showTorrentError(s, status.error); return }
      var files = status.files || []
      var selected = status.selectedFile || files[status.selectedFileIdx]
      if (!selected) { showTorrentError(s, 'Nenhum arquivo reproduzível foi encontrado neste torrent.'); return }
      s.fileIdx = status.selectedFileIdx
      s.ext = selected.ext || ''
      s.files = files
      prepareAndPlay(s, selected)
      return
    }
    if (status.streamError && status.streamError !== s.lastStreamError) {
      // Ignora o erro da tentativa anterior logo após trocar de modo/fonte.
      var age = new Date().getTime() - (s.modeStartedAt || 0)
      if (age >= 2500) {
        s.lastStreamError = status.streamError
        var v = s.video
        if (v.error || v.readyState === 0) { showTorrentError(s, status.streamError); return }
      }
    }
    if (status.error && status.error !== s.lastError) {
      s.lastError = status.error
      var v2 = s.video
      if (v2.error || (!s.started && v2.readyState < 2)) { showTorrentError(s, status.error); return }
    }
    updateStats(s, status)
  }

  function schedulePoll (s, delay) {
    clearTimeout(pollTimer)
    pollTimer = setTimeout(function () {
      if (state !== s || s.finished || s.failed) return
      var hash = s.infoHash
      if (!hash) return
      Api.getTorrent(hash, function (err, next) {
        if (state !== s || s.finished) return
        if (s.endedChecking || s.failed) { schedulePoll(s, 600); return }
        if (err) {
          if (err.status === 404) {
            showTorrentError(s, 'A fonte foi encerrada no servidor. Escolha a fonte novamente.')
            return
          }
          schedulePoll(s, 2500)
          return
        }
        s.status = next
        applyTorrentStatus(s, next)
        if (state === s && !s.finished && !s.failed) schedulePoll(s, next && next.ready ? 3000 : 1200)
      })
    }, delay)
  }

  function startTorrent (s) {
    var stream = s.stream
    var raw = stream.raw || {}
    var trackers = []
    if (Object.prototype.toString.call(raw.sources) === '[object Array]') {
      for (var i = 0; i < raw.sources.length; i++) {
        if (typeof raw.sources[i] === 'string' && raw.sources[i].indexOf('tracker:') === 0) trackers.push(raw.sources[i])
      }
    }
    var hash = stream.infoHash
    s.failed = false
    s.finished = false
    s.lastStreamError = null
    s.lastError = null
    clearTimeout(pollTimer); pollTimer = null
    clearVidTimers()
    s.pendingHash = hash
    setStatus(s, {
      title: 'Conectando ao torrent…',
      text: 'Buscando metadados e peers. Isso pode levar alguns segundos.',
      spinner: true
    })
    Api.addTorrent({
      infoHash: hash,
      fileIdx: stream.fileIdx,
      trackers: trackers,
      name: stream.filename || stream.main || ''
    }, function (err, status) {
      if (state !== s || s.closed) { Api.removeTorrent(hash, function () {}); return }
      s.pendingHash = ''
      if (err) { showTorrentError(s, err.message || 'Não foi possível iniciar o torrent.'); return }
      s.infoHash = hash
      s.status = status
      applyTorrentStatus(s, status)
      if (state === s && !s.finished && !s.failed) schedulePoll(s, 1200)
    })
  }

  function onVideoError (s) {
    if (state !== s) return
    if (s.mode === 'direct' && fallbackToHls(s)) return
    clearInterval(progressTimer); progressTimer = null
    clearInterval(nextTimer); nextTimer = null
    clearTimeout(pollTimer); pollTimer = null
    clearVidTimers()
    s.failed = true
    s.softVisible = false
    var title = 'Erro ao reproduzir'
    var text
    if (s.mode === 'remux') {
      title = 'Não foi possível reproduzir via HLS (remux)'
      text = 'O codec de vídeo pode ser incompatível com o player (ex.: HEVC/Dolby Vision) ou os peers pararam de responder. Tente forçar a transcodificação para H.264 — usa mais CPU, mas costuma funcionar.'
    } else if (s.mode === 'transcode') {
      text = 'A fonte não pôde ser reproduzida nem após a transcodificação. Tente novamente ou escolha outra fonte.'
    } else if (s.mode === 'direct') {
      text = 'O player não conseguiu reproduzir este arquivo (codec/contêiner incompatível) ou os peers não enviaram dados a tempo. Tente novamente ou escolha outra fonte.'
    } else {
      text = 'A fonte selecionada não pôde ser reproduzida. Tente novamente ou escolha outra fonte.'
    }
    setStatus(s, {
      title: title,
      text: text,
      spinner: false,
      stats: torrentStats(s.status),
      actions: errorActions(s)
    })
  }

  function completePlayback (s) {
    if (state !== s) return
    s.finished = true
    s.failed = false
    s.endedChecking = false
    clearInterval(progressTimer); progressTimer = null
    clearTimeout(pollTimer); pollTimer = null
    clearVidTimers()
    saveProgress(s, true)
    updatePlayUi(s)
    updateTimeUi(s)
    if (s.media.type !== 'series' || !s.episode) {
      setStatus(s, {
        title: 'Fim do filme',
        text: 'Você pode voltar ao catálogo ou escolher outra fonte quando quiser.',
        spinner: false,
        actions: [{ label: 'Voltar', kind: 'primary', onClick: closePlayer }]
      })
      return
    }
    function finishWithVideos (videos) {
      var next = findNextEpisode(videos, s.episode)
      s.nextEp = next
      if (!next) {
        setStatus(s, {
          title: 'Você terminou esta série!',
          text: 'Não há mais episódios depois deste.',
          spinner: false,
          actions: [{ label: 'Voltar', kind: 'primary', onClick: closePlayer }]
        })
        return
      }
      var remaining = 6
      function goNext () {
        clearInterval(nextTimer); nextTimer = null
        goToEpisode(s, next)
      }
      setStatus(s, {
        title: 'Episódio concluído',
        html: 'A seguir: T' + util.pad2(next.season) + ' E' + util.pad2(next.episode) + (next.title ? ' — ' + esc(next.title) : '') + '<br>Iniciando automaticamente em <b id="nextCountdown">' + remaining + 's</b>…',
        spinner: false,
        actions: [
          { label: 'Assistir agora', kind: 'primary', onClick: goNext },
          { label: 'Cancelar', onClick: function () {
            clearInterval(nextTimer); nextTimer = null
            hideStatus(s)
            refreshPaused(s)
          } }
        ]
      })
      clearInterval(nextTimer)
      nextTimer = setInterval(function () {
        if (state !== s) { clearInterval(nextTimer); nextTimer = null; return }
        remaining--
        if (remaining <= 0) { goNext(); return }
        var el = document.getElementById('nextCountdown')
        if (el) el.textContent = remaining + 's'
      }, 1000)
    }
    var videos = s.videos || (s.media.meta && s.media.meta.videos)
    if (Object.prototype.toString.call(videos) === '[object Array]' && videos.length) {
      finishWithVideos(videos)
      return
    }
    setStatus(s, { title: 'Buscando próximo episódio…', spinner: true })
    Api.getMeta('series', s.media.id, function (err, data) {
      if (state !== s) return
      var fetched = !err && data && data.meta ? data.meta.videos : null
      if (Object.prototype.toString.call(fetched) !== '[object Array]' || !fetched.length) {
        setStatus(s, {
          title: 'Não foi possível descobrir o próximo episódio',
          text: 'Escolha outra fonte ou volte ao catálogo para continuar.',
          spinner: false,
          actions: [{ label: 'Voltar', kind: 'primary', onClick: closePlayer }]
        })
        return
      }
      s.videos = fetched
      s.media.meta = util.extend({}, s.media.meta || {}, data.meta || {})
      finishWithVideos(fetched)
    })
  }

  // O evento 'ended' só é aceito como fim real do arquivo quando:
  //  - no modo direto, a posição atual está perto da duração real informada
  //    pelo contêiner E o servidor confirma que o stream chegou ao EOF; ou
  //  - no HLS (remux/transcode), o servidor confirma que o ffmpeg terminou o
  //    arquivo sem erro (playlist com ENDLIST). A janela ao vivo do HLS não
  //    tem duração confiável para validar pelo player.
  // Caso contrário é um fim prematuro (o antigo fMP4 parava após segundos):
  // não marca como concluído, tenta HLS uma vez no modo direto ou mostra
  // "Reprodução interrompida".
  function onEnded (s) {
    if (state !== s || s.endedChecking) return
    var v = s.video
    var cur = isFinite(v.currentTime) ? v.currentTime : 0
    var dur = isFinite(v.duration) && v.duration > 0 ? v.duration : 0
    if (s.mode === 'url') {
      if (dur > 0 && cur > 0 && cur < dur - 3) { showTruncatedEnd(s, ''); return }
      completePlayback(s)
      return
    }
    var durationKnown = dur > 0
    var nearEnd = s.mode === 'direct' && durationKnown && cur >= Math.max(0, dur - 3)
    if (!s.infoHash) {
      if (nearEnd || !durationKnown) completePlayback(s)
      else showTruncatedEnd(s, '')
      return
    }
    s.endedChecking = true
    Api.getTorrent(s.infoHash, function (err, status) {
      if (state !== s) return
      s.endedChecking = false
      if (err) {
        if (err.status === 404) {
          showTorrentError(s, 'A fonte foi encerrada no servidor. Escolha a fonte novamente.')
          return
        }
        if (s.mode === 'direct' && fallbackToHls(s)) return
        showTruncatedEnd(s, '')
        return
      }
      s.status = status
      var ok = Boolean(status && status.streamFinished && !status.streamError)
      var hls = s.mode === 'remux' || s.mode === 'transcode'
      // Direto com duração conhecida exige estar perto do fim; sem duração
      // (contêiner estranho), o EOF do servidor é a confirmação possível.
      var directEofNoDuration = s.mode === 'direct' && !durationKnown
      if (ok && (nearEnd || hls || directEofNoDuration)) { completePlayback(s); return }
      if (hls && status && status.streamError) { showTorrentError(s, status.streamError); return }
      if (s.mode === 'direct' && fallbackToHls(s)) return
      showTruncatedEnd(s, status && status.streamError ? status.streamError : '')
    })
  }

  // -------------------------------------------------------------------------
  // Teclas do controle remoto
  // -------------------------------------------------------------------------

  function episodeStep (s, dir) {
    if (!s || s.media.type !== 'series') return
    var target = dir > 0 ? s.nextEp : s.prevEp
    if (target) { goToEpisode(s, target); return }
    if (dir > 0) UI.toast('Este é o último episódio disponível.')
    else UI.toast('Este é o primeiro episódio disponível.')
  }

  function seekQuick (s, delta) {
    if (!seekBy(s, delta)) return
    showOsd(s, (delta < 0 ? '−10 s' : '+10 s') + ' · ' + util.fmtTime(s.video.currentTime))
    wake(s)
  }

  function onLayerKey (e, code) {
    if (!state) return false
    var s = state
    var isArrow = code >= 37 && code <= 40
    var back = Nav.isBackKey(code)
    var chUp = Nav.isChannelUp(code)
    var chDown = Nav.isChannelDown(code)
    // Teclas de mídia do controle Samsung: 415 Play, 19 Pause, 10252 Play/Pause,
    // 413 Stop, 412 Retroceder, 417 Avançar.
    var toggleKey = code === 19 || code === 415 || code === 10252
    // Com ações visíveis (erro/fim), o D-pad e o OK navegam/acionam os botões
    // pelo Nav; Voltar/Stop fecham o player.
    if (s.statusHasActions) {
      if (back || code === 413) { closePlayer(); return true }
      if (isArrow || code === 13) return false
      return true
    }
    // Menu de reprodução aberto: D-pad e OK navegam pelos botões pelo Nav;
    // Voltar fecha apenas o menu (sem encerrar o vídeo).
    if (s.menuOpen) {
      if (back) { closeMenu(s); return true }
      if (isArrow || code === 13) return false
      if (chUp) { closeMenu(s); episodeStep(s, 1); return true }
      if (chDown) { closeMenu(s); episodeStep(s, -1); return true }
      if (toggleKey) { closeMenu(s); togglePlay(s); wake(s); return true }
      if (code === 412) { handleMenuAction(s, 'back'); return true }
      if (code === 417) { handleMenuAction(s, 'fwd'); return true }
      if (code === 413) { closeMenu(s); closePlayer(); return true }
      return true
    }
    if (back) { closePlayer(); return true }
    if (code === 13 || code === 32) { togglePlay(s); wake(s); return true }
    // 37/39 = setas; 412/417 = retroceder/avançar do controle (media keys)
    if (code === 37 || code === 412) { seekQuick(s, -10); return true }
    if (code === 39 || code === 417) { seekQuick(s, 10); return true }
    // Cima/baixo abrem o menu de reprodução (controles, legendas, episódios,
    // trocar fonte, sair). Nada destrutivo acontece com um toque acidental.
    if (code === 38 || code === 40) { openMenu(s); return true }
    // Play/Pause: 415 Play, 19 Pause, 10252 Play/Pause no controle Samsung
    if (toggleKey) { togglePlay(s); wake(s); return true }
    // Canal ▲/▼ (427/428): próximo / episódio anterior nas séries
    if (chUp) { episodeStep(s, 1); wake(s); return true }
    if (chDown) { episodeStep(s, -1); wake(s); return true }
    // Stop (413) encerra a reprodução e volta para a tela anterior.
    if (code === 413) { closePlayer(); return true }
    return true
  }

  // -------------------------------------------------------------------------
  // Abrir / fechar
  // -------------------------------------------------------------------------

  function closePlayer () {
    if (!state) return
    var s = state
    s.closed = true
    clearTimers()
    try { saveProgress(s, true) } catch (e) {}
    // Primeiro solta a fonte (o adaptador do AVPlay já para/fecha o player nativo
    // e desliga o modo transparente), depois garante o pause.
    try { s.video.removeAttribute('src'); s.video.load(); s.video.pause() } catch (e2) {}
    if (typeof s.video.destroy === 'function') { try { s.video.destroy() } catch (e3) {} }
    resetSubs(s)
    var pending = s.pendingHash
    var hash = s.infoHash
    s.pendingHash = ''
    s.infoHash = ''
    state = null
    Nav.pop(s.overlay)
    if (s.overlay.parentNode) s.overlay.parentNode.removeChild(s.overlay)
    if (pending) Api.removeTorrent(pending, function () {})
    if (hash) Api.removeTorrent(hash, function () {})
  }

  function open (opts) {
    if (state) closePlayer()
    var episode = opts.episode ? util.extend({}, opts.episode) : null
    if (episode && (episode.season === undefined || episode.season === null)) episode.season = opts.season !== undefined && opts.season !== null ? Number(opts.season) : 0
    if (episode) episode.season = Number(episode.season) || 0

    var overlay = document.createElement('div')
    overlay.className = 'player'
    overlay.id = 'playerOverlay'
    var sub = episode ? 'T' + util.pad2(episode.season || 0) + ' E' + util.pad2(episode.episode || 0) + (episode.title ? ' · ' + episode.title : '') : ''
    overlay.innerHTML =
      '<video id="playerVideo" class="player-video" playsinline webkit-playsinline preload="auto"></video>' +
      '<div class="player-subs hidden" id="playerSubs"></div>' +
      '<div class="player-top player-chrome">' +
        '<div class="player-title"><h3>' + esc(opts.media.name) + (sub ? ' <span class="player-sub">· ' + esc(sub) + '</span>' : '') + '</h3>' +
        '<p>' + esc(opts.stream.addonName || 'Fonte') + (opts.stream.label ? ' · ' + esc(opts.stream.label) : '') + '</p></div>' +
      '</div>' +
      '<div class="player-bottom player-chrome">' +
        '<div class="player-progress" id="playerProgress" aria-hidden="true"><div class="player-progress-track">' +
          '<div class="player-progress-buf" id="playerBuf"></div><div class="player-progress-fill" id="playerFill"></div><div class="player-progress-thumb" id="playerThumb"></div>' +
        '</div></div>' +
        '<div class="player-controls">' +
          '<div class="player-time"><span id="playerCur">0:00</span><span class="sep">/</span><span id="playerDur">--:--</span></div>' +
          '<span class="player-spacer"></span>' +
          '<span class="player-badge" id="playerModeBadge">Direto</span>' +
          '<span class="player-badge" id="playerSubBadge">Legenda: desligada</span>' +
          '<span class="player-hint"><b>OK</b> pausar · <b>◀ ▶</b> 10s · <b>▲▼</b> menu' + (opts.media.type === 'series' && episode ? ' · <b>Canal ▲▼</b> episódio' : '') + '</span>' +
        '</div>' +
      '</div>' +
      '<div class="player-paused">' + UI.icon('play') + '</div>' +
      '<div class="player-osd hidden" id="playerOsd"></div>' +
      '<div class="player-menu hidden" id="playerMenu"></div>' +
      '<div class="player-status hidden" id="playerStatus"></div>'
    ;(document.getElementById('tvOverlayRoot') || document.body).appendChild(overlay)

    // No Tizen com AVPlay, "video" é o adaptador que conduz o player nativo da
    // TV e o <video> fica oculto; sem AVPlay (navegador), é o próprio <video>.
    var videoEl = overlay.querySelector('#playerVideo')
    var video = (TV.Media && TV.Media.create) ? TV.Media.create(videoEl) : videoEl
    var avMode = Boolean(video && video.engineKind === 'avplay')
    if (avMode) util.addClass(videoEl, 'hidden')
    var s = {
      overlay: overlay,
      video: video,
      avMode: avMode,
      media: opts.media,
      episode: episode,
      season: episode ? episode.season : (opts.season !== undefined && opts.season !== null ? Number(opts.season) : null),
      stream: opts.stream,
      infoHash: '',
      pendingHash: '',
      fileIdx: null,
      ext: '',
      files: null,
      mode: 'direct',
      hlsToken: '',
      fellBack: false,
      modeStartedAt: 0,
      endedChecking: false,
      status: null,
      finished: false,
      failed: false,
      started: false,
      playingPrepared: false,
      lastStreamError: null,
      lastError: null,
      videos: opts.media.meta && Object.prototype.toString.call(opts.media.meta.videos) === '[object Array]' ? opts.media.meta.videos : null,
      metaKey: TV.data.metaKey(opts.media.type, opts.media.id),
      progressKey: TV.data.progressKey(opts.media.type, opts.media.id, episode ? episode.season : undefined, episode ? episode.episode : undefined),
      subs: [],
      subTracks: [],
      subIndex: -1,
      subGen: 0,
      subActive: null,
      subCues: [],
      shownCue: null,
      shownSubsHidden: false,
      prevEp: null,
      nextEp: null,
      statusHasActions: false,
      menuOpen: false,
      softVisible: false,
      closed: false,
      ui: {
        status: overlay.querySelector('#playerStatus'),
        menu: overlay.querySelector('#playerMenu'),
        osd: overlay.querySelector('#playerOsd'),
        fill: overlay.querySelector('#playerFill'),
        buf: overlay.querySelector('#playerBuf'),
        thumb: overlay.querySelector('#playerThumb'),
        cur: overlay.querySelector('#playerCur'),
        dur: overlay.querySelector('#playerDur'),
        modeBadge: overlay.querySelector('#playerModeBadge'),
        subBadge: overlay.querySelector('#playerSubBadge'),
        subs: overlay.querySelector('#playerSubs')
      }
    }
    state = s

    s.ui.menu.addEventListener('click', function (e) {
      var btn = util.closestWithAttr(e.target, 'data-menu')
      if (!btn || state !== s) return
      handleMenuAction(s, btn.getAttribute('data-menu'))
    })

    var initialVolume = readSavedVolume()
    try { video.volume = initialVolume; video.muted = false } catch (e) {}

    // ---- eventos do vídeo ----
    video.addEventListener('loadedmetadata', function () {
      if (state !== s) return
      s.started = true
      clearVidTimers()
      updateTimeUi(s)
      updateBufferUi(s)
      if (s.mode === 'direct' && isFinite(video.duration) && video.duration > 0) {
        var saved = Store.getProgressFor(s.progressKey)
        if (saved && !saved.finished && saved.currentTime > 15 && saved.currentTime < video.duration - 15) {
          try { video.currentTime = saved.currentTime } catch (e) {}
          UI.toast('Retomando de ' + util.fmtTime(saved.currentTime), 'ok')
        }
      }
      tryPlay(s)
    })
    video.addEventListener('durationchange', function () {
      if (state !== s) return
      updateTimeUi(s)
      updateBufferUi(s)
    })
    video.addEventListener('canplay', function () {
      if (state !== s) return
      clearVidTimers()
      if (!s.failed && !s.finished) hideStatus(s)
      refreshPaused(s)
    })
    video.addEventListener('play', function () {
      if (state !== s) return
      if (isHlsMode(s)) hlsControl(s, 'resume')
      updatePlayUi(s)
      wake(s)
    })
    video.addEventListener('playing', function () {
      if (state !== s) return
      s.started = true
      s.failed = false
      s.finished = false
      clearVidTimers()
      clearTimeout(softTimer); softTimer = null
      hideStatus(s)
      updatePlayUi(s)
      wake(s)
    })
    video.addEventListener('waiting', function () {
      if (state !== s || !s.started || s.finished || s.failed) return
      clearTimeout(softTimer)
      softTimer = setTimeout(function () {
        if (state === s && !video.paused && video.readyState < 3) {
          setStatus(s, {
            title: 'Carregando…',
            text: 'Buscando mais dados do torrent. Se demorar, escolha outra fonte com mais seeds ou um arquivo mais leve.',
            spinner: true,
            soft: true,
            stats: torrentStats(s.status)
          })
        }
      }, 900)
      armStallWatch(s)
    })
    video.addEventListener('timeupdate', function () {
      if (state !== s) return
      clearTimeout(softTimer); softTimer = null
      if (s.softVisible && video.readyState >= 3) hideStatus(s)
      updateTimeUi(s)
      if (video.readyState >= 3) clearVidTimers()
    })
    video.addEventListener('progress', function () { if (state === s) updateBufferUi(s) })
    video.addEventListener('seeked', function () { if (state === s) { updateTimeUi(s); updateBufferUi(s) } })
    video.addEventListener('pause', function () {
      if (state !== s) return
      saveProgress(s, false)
      if (isHlsMode(s) && !s.finished && !s.failed) hlsControl(s, 'pause')
      updatePlayUi(s)
      util.removeClass(overlay, 'hide-ui')
      wake(s)
    })
    video.addEventListener('ended', function () {
      if (state !== s) return
      updatePlayUi(s)
      onEnded(s)
    })
    video.addEventListener('error', function () {
      if (state !== s) return
      onVideoError(s)
    })
    video.addEventListener('volumechange', function () {
      if (state !== s) return
      if (video.volume > 0) { try { root.localStorage.setItem(VOLUME_KEY, String(video.volume)) } catch (e) {} }
    })

    updateEpisodeNav(s)
    updateModeBadge(s)
    updateSubBadge(s)
    updateTimeUi(s)
    updateBufferUi(s)

    Nav.push({
      root: overlay,
      type: 'player',
      onKey: onLayerKey,
      onBack: function () { closePlayer() }
    })

    if (opts.stream.isDirectUrl) {
      playVideoUrl(s, opts.stream.url)
    } else if (opts.stream.isTorrent && opts.stream.infoHash) {
      startTorrent(s)
    } else {
      s.failed = true
      setStatus(s, {
        title: 'Fonte não suportada',
        text: 'Este addon retornou um tipo de stream que o EmmanFlix não reproduz.',
        spinner: false,
        actions: [{ label: 'Escolher outra fonte', kind: 'primary', onClick: function () { switchSource(s) } }]
      })
    }
  }

  var softTimer = null

  TV.Player = {
    open: open,
    close: closePlayer,
    isOpen: function () { return !!state }
  }
})(window)
