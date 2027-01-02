// EmmanFlix — player em tela cheia com streaming P2P (WebTorrent) e fallback ffmpeg.
// A interface de controles é própria (play/pause, progresso, volume, tela cheia e
// navegação entre episódios), mas todo o motor de reprodução é o mesmo.

import { $, api, esc, fmtBytes, fmtTime, icons, isNativeTorrent, metaKey, nativeTorrentConfig, progressKey, store, toast } from './api.js?v=140'
import { openStreamPicker } from './picker.js?v=140'

const DIRECT_EXTS = new Set(['mp4', 'm4v', 'webm', 'mov', 'ogv'])
const SUB_EXTS = new Set(['srt', 'vtt'])
const STALL_MS = 32000
const SLOW_HINT_MS = 18000
const HIDE_UI_MS = 3000
const VOLUME_KEY = 'cl.volume.v1'

let state = null
let pollTimer = null
let progressTimer = null
let waitTimer = null
let slowTimer = null
let hideTimer = null
let nextTimer = null

export function isPlayerOpen () { return Boolean(state) }

function clearTimers () {
  clearTimeout(pollTimer); pollTimer = null
  clearInterval(progressTimer); progressTimer = null
  clearTimeout(waitTimer); waitTimer = null
  clearTimeout(slowTimer); slowTimer = null
  clearTimeout(hideTimer); hideTimer = null
  clearInterval(nextTimer); nextTimer = null
}

export function closePlayer () {
  if (!state) return
  const s = state
  clearTimers()
  try { saveProgress(s, true) } catch { /* ignora */ }
  try { s.video.pause(); s.video.removeAttribute('src'); s.video.load() } catch { /* ignora */ }
  if (s.infoHash) api.removeTorrent(s.infoHash, Boolean(s.forceServer)).catch(() => {})
  document.removeEventListener('keydown', onKeyDown)
  try {
    if (document.fullscreenElement && s.overlay.contains(document.fullscreenElement)) document.exitFullscreen?.()
  } catch { /* ignora */ }
  s.overlay.remove()
  document.body.classList.remove('no-scroll')
  state = null
  window.dispatchEvent(new CustomEvent('cl:player-closed'))
}

function pad2 (n) { return String(n ?? 0).padStart(2, '0') }

function readSavedVolume () {
  try {
    const raw = localStorage.getItem(VOLUME_KEY)
    if (raw === null) return 1
    const val = Number(raw)
    return Number.isFinite(val) && val >= 0 && val <= 1 ? val : 1
  } catch { return 1 }
}
function saveVolume (value) {
  try { localStorage.setItem(VOLUME_KEY, String(Math.round(value * 100) / 100)) } catch { /* ignora */ }
}

// ---------------------------------------------------------------------------
// Controles próprios do player
// ---------------------------------------------------------------------------

function wakePlayer (s) {
  if (!s || state !== s) return
  s.overlay.classList.remove('hide-ui')
  clearTimeout(hideTimer)
  hideTimer = setTimeout(() => {
    if (state === s && !s.video.paused && !s.finished && !s.failed) s.overlay.classList.add('hide-ui')
  }, HIDE_UI_MS)
}

function refreshBigButton (s) {
  if (!s || !s.overlay) return
  const box = $('#playerStatus', s.overlay)
  const statusHidden = !box || box.classList.contains('hidden')
  s.overlay.classList.toggle('show-big', Boolean(s.video.paused) && statusHidden && !s.failed && !s.finished)
}

function updatePlayUi (s) {
  if (!s || !s.ui) return
  const paused = s.video.paused || s.video.ended
  s.ui.toggle.innerHTML = paused ? icons.play : icons.pause
  s.ui.toggle.setAttribute('aria-label', paused ? 'Reproduzir' : 'Pausar')
  s.ui.toggle.title = paused ? 'Reproduzir (Espaço)' : 'Pausar (Espaço)'
  refreshBigButton(s)
}

function updateTimeUi (s) {
  if (!s || !s.ui) return
  const v = s.video
  const cur = Number.isFinite(v.currentTime) && v.currentTime > 0 ? v.currentTime : 0
  const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0
  const ratio = dur ? Math.min(1, Math.max(0, cur / dur)) : 0
  const pct = `${(ratio * 100).toFixed(2)}%`
  s.ui.fill.style.width = pct
  s.ui.thumb.style.left = pct
  s.ui.cur.textContent = fmtTime(cur)
  s.ui.dur.textContent = dur ? fmtTime(dur) : '--:--'
  s.ui.progress.setAttribute('aria-valuenow', String(Math.round(ratio * 100)))
  s.ui.progress.setAttribute('aria-valuetext', `${fmtTime(cur)} de ${dur ? fmtTime(dur) : '--:--'}`)
}

function updateBufferUi (s) {
  if (!s || !s.ui) return
  const v = s.video
  let end = 0
  try {
    if (v.buffered && v.buffered.length) end = v.buffered.end(v.buffered.length - 1)
  } catch { /* ignora */ }
  const dur = v.duration
  s.ui.buf.style.width = dur && Number.isFinite(dur) && dur > 0 ? `${Math.min(100, (end / dur) * 100).toFixed(2)}%` : '0%'
}

function updateVolumeUi (s) {
  if (!s || !s.ui) return
  const v = s.video
  const muted = v.muted || v.volume === 0
  s.ui.mute.innerHTML = muted ? icons.mute : icons.volume
  const label = muted ? 'Ativar som (M)' : 'Silenciar (M)'
  s.ui.mute.setAttribute('aria-label', label)
  s.ui.mute.title = label
  if (document.activeElement !== s.ui.volume) s.ui.volume.value = String(v.muted ? 0 : v.volume)
  s.ui.volume.style.setProperty('--vol', `${Math.round((v.muted ? 0 : v.volume) * 100)}%`)
}

function updateFullscreenUi (s) {
  if (!s || !s.ui) return
  const fsEl = document.fullscreenElement || document.webkitFullscreenElement
  const active = Boolean(fsEl && (fsEl === s.overlay || s.overlay.contains(fsEl)))
  s.ui.fs.innerHTML = active ? icons.fullscreenExit : icons.fullscreen
  const label = active ? 'Sair da tela cheia (F)' : 'Tela cheia (F)'
  s.ui.fs.setAttribute('aria-label', label)
  s.ui.fs.title = label
}

function togglePlay (s) {
  if (!s) return
  const v = s.video
  if (v.paused || v.ended) {
    v.play().catch(() => { /* autoplay bloqueado */ })
  } else {
    v.pause()
  }
}

function seekBy (s, delta) {
  if (!s) return
  const v = s.video
  if (!Number.isFinite(v.duration) || v.duration <= 0) return
  const target = Math.max(0, Math.min(v.duration - 0.25, (Number.isFinite(v.currentTime) ? v.currentTime : 0) + delta))
  try { v.currentTime = target } catch { /* ignora */ }
  updateTimeUi(s)
}

function setVolume (s, value) {
  if (!s) return
  const v = s.video
  const next = Math.max(0, Math.min(1, value))
  v.volume = next
  v.muted = next === 0
  if (next > 0) saveVolume(next)
  updateVolumeUi(s)
}

function toggleMute (s) {
  if (!s) return
  const v = s.video
  if (v.muted || v.volume === 0) {
    v.muted = false
    if (v.volume === 0) v.volume = readSavedVolume() || 0.6
  } else {
    v.muted = true
  }
  updateVolumeUi(s)
}

function toggleFullscreen (s) {
  if (!s) return
  const el = s.overlay
  const fsEl = document.fullscreenElement || document.webkitFullscreenElement
  if (fsEl) {
    try { (document.exitFullscreen || document.webkitExitFullscreen)?.call(document) } catch { /* ignora */ }
    return
  }
  if (el.requestFullscreen) {
    el.requestFullscreen().catch(() => { try { s.video.webkitEnterFullscreen?.() } catch { /* ignora */ } })
  } else if (s.video.webkitEnterFullscreen) {
    try { s.video.webkitEnterFullscreen() } catch { /* ignora */ }
  }
}

function onFullscreenChange () {
  if (state) updateFullscreenUi(state)
}
document.addEventListener('fullscreenchange', onFullscreenChange)
document.addEventListener('webkitfullscreenchange', onFullscreenChange)

function onKeyDown (event) {
  if (!state) return
  if (event.key === 'Escape') {
    if (document.fullscreenElement) return // deixa o navegador sair da tela cheia primeiro
    event.preventDefault()
    closePlayer()
    return
  }
  if (event.ctrlKey || event.metaKey || event.altKey) return
  const s = state
  const tag = (event.target?.tagName || '').toLowerCase()
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return
  if ((event.key === ' ' || event.key === 'Enter') && tag === 'button') return
  if (event.key === ' ' || event.key === 'k' || event.key === 'K') {
    event.preventDefault()
    togglePlay(s)
    wakePlayer(s)
  } else if (event.key === 'ArrowRight') {
    event.preventDefault()
    seekBy(s, 10)
    wakePlayer(s)
  } else if (event.key === 'ArrowLeft') {
    event.preventDefault()
    seekBy(s, -10)
    wakePlayer(s)
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    setVolume(s, (s.video.muted ? 0 : s.video.volume) + 0.05)
    wakePlayer(s)
  } else if (event.key === 'ArrowDown') {
    event.preventDefault()
    setVolume(s, (s.video.muted ? 0 : s.video.volume) - 0.05)
    wakePlayer(s)
  } else if (event.key === 'm' || event.key === 'M') {
    toggleMute(s)
    wakePlayer(s)
  } else if (event.key === 'f' || event.key === 'F') {
    toggleFullscreen(s)
  }
}

// ---------------------------------------------------------------------------
// Overlay de status (carregando / erro / próximo episódio)
// ---------------------------------------------------------------------------

function setStatus ({ title, text = '', spinner = true, stats = [], actions = [], extraHtml = '', soft = false }) {
  if (!state) return
  const box = $('#playerStatus', state.overlay)
  if (!box) return
  box.classList.remove('hidden')
  box.classList.toggle('soft', Boolean(soft))
  box.innerHTML = `
    ${spinner ? '<span class="spinner big-spinner"></span>' : ''}
    <h4>${esc(title || '')}</h4>
    ${text ? `<p>${text}</p>` : ''}
    ${stats.length ? `<div class="stats">${stats.map((s) => `<span>${esc(s)}</span>`).join('')}</div>` : ''}
    ${extraHtml}
    ${actions.length ? `<div class="actions">${actions.map((a, i) => `<button class="btn btn-sm ${a.kind === 'primary' ? 'btn-primary' : 'btn-glass'}" data-act="${i}">${esc(a.label)}</button>`).join('')}</div>` : ''}
  `
  box.querySelectorAll('[data-act]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = actions[Number(btn.dataset.act)]
      if (action?.onClick) action.onClick()
    })
  })
  refreshBigButton(state)
}

function hideStatus () {
  const box = state && $('#playerStatus', state.overlay)
  if (box) box.classList.add('hidden')
  if (state) refreshBigButton(state)
}

function updateStats (status) {
  if (!state) return
  const box = $('#playerStatus', state.overlay)
  if (!box || box.classList.contains('hidden')) return
  const holder = box.querySelector('.stats')
  if (!holder) return
  const stats = torrentStats(status)
  holder.innerHTML = stats.map((s) => `<span>${esc(s)}</span>`).join('')
}

function torrentStats (status) {
  if (!status) return []
  const peers = status.numPeers || 0
  const items = [`${peers} ${peers === 1 ? 'peer' : 'peers'}`]
  if (status.downloadSpeed) items.push(`${fmtBytes(status.downloadSpeed)}/s`)
  if (status.ready) {
    if (status.bufferedBytes) items.push(`${fmtBytes(status.bufferedBytes)} ${status.engine === 'native' ? 'baixado' : 'no buffer'}`)
    else if (status.progress) items.push(`${Math.round((status.progress || 0) * 100)}% ${status.engine === 'native' ? 'baixado' : 'em cache'}`)
  }
  return items
}

// ---------------------------------------------------------------------------
// Progresso assistido
// ---------------------------------------------------------------------------

function saveProgress (s, force = false) {
  const video = s.video
  const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0
  const currentTime = Number.isFinite(video.currentTime) ? video.currentTime : 0
  if (!s.media || !duration) return
  if (!force && currentTime < 5) return
  const entry = {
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
    currentTime,
    duration,
    finished: Boolean(s.finished)
  }
  store.saveProgress(entry)
  window.dispatchEvent(new CustomEvent('cl:progress'))
}

function normalizedVideos (s) {
  const raw = s.videos || s.media?.meta?.videos
  if (!Array.isArray(raw)) return []
  return raw
    .filter((v) => v && Number(v.episode) > 0)
    .map((v) => ({ ...v, season: Number(v.season) || 0, episode: Number(v.episode) || 0 }))
}

function findNextEpisode (videos, current) {
  if (!Array.isArray(videos) || !current) return null
  const curS = Number(current.season)
  const curE = Number(current.episode)
  const candidates = videos
    .filter((v) => v && Number(v.episode) > 0)
    .map((v) => ({ ...v, season: Number(v.season), episode: Number(v.episode) }))
    .filter((v) => v.season > curS || (v.season === curS && v.episode > curE))
    .sort((a, b) => a.season - b.season || a.episode - b.episode)
  return candidates[0] || null
}

function findPrevEpisode (videos, current) {
  if (!Array.isArray(videos) || !current) return null
  const curS = Number(current.season)
  const curE = Number(current.episode)
  const candidates = videos
    .filter((v) => v && Number(v.episode) > 0)
    .map((v) => ({ ...v, season: Number(v.season), episode: Number(v.episode) }))
    .filter((v) => v.season < curS || (v.season === curS && v.episode < curE))
    .sort((a, b) => b.season - a.season || b.episode - a.episode)
  return candidates[0] || null
}

function updateEpisodeNav (s) {
  if (!s || !s.ui) return
  const isSeries = s.media.type === 'series' && s.episode
  if (!isSeries) {
    s.ui.prev.hidden = true
    s.ui.next.hidden = true
    s.prevEp = null
    s.nextEp = null
    return
  }
  const videos = normalizedVideos(s)
  if (!videos.length) {
    s.ui.prev.hidden = true
    s.ui.next.hidden = true
    s.prevEp = null
    s.nextEp = null
    return
  }
  const prev = findPrevEpisode(videos, s.episode)
  const next = findNextEpisode(videos, s.episode)
  s.prevEp = prev
  s.nextEp = next
  s.ui.prev.hidden = false
  s.ui.next.hidden = false
  s.ui.prev.disabled = !prev
  s.ui.next.disabled = !next
  const prevLabel = prev ? `Episódio anterior · T${pad2(prev.season)} E${pad2(prev.episode)}` : 'Sem episódio anterior'
  const nextLabel = next ? `Próximo episódio · T${pad2(next.season)} E${pad2(next.episode)}` : 'Sem próximo episódio'
  s.ui.prev.title = prevLabel
  s.ui.prev.setAttribute('aria-label', prevLabel)
  s.ui.next.title = nextLabel
  s.ui.next.setAttribute('aria-label', nextLabel)
}

function goToEpisode (s, target) {
  if (!s || !target) return
  const mediaCopy = { ...s.media, meta: s.videos ? { ...(s.media.meta || {}), videos: s.videos } : s.media.meta }
  closePlayer()
  openStreamPicker({ media: mediaCopy, episode: target, season: target.season })
}

// ---------------------------------------------------------------------------
// Abertura do player
// ---------------------------------------------------------------------------

export function openPlayer ({ media, episode = null, season = null, stream }) {
  if (state) closePlayer()

  const overlay = document.createElement('div')
  overlay.className = 'player'
  overlay.id = 'playerOverlay'
  const sub = episode
    ? `T${pad2(episode.season ?? season ?? 0)} E${pad2(episode.episode ?? 0)}${episode.title ? ' · ' + episode.title : ''}`
    : ''
  overlay.innerHTML = `
    <div class="player-stage" data-player="stage">
      <video id="playerVideo" playsinline preload="auto"></video>
      <button class="player-bigbtn" data-player="bigtoggle" tabindex="-1" aria-hidden="true">${icons.play}</button>
      <div class="player-status hidden" id="playerStatus"></div>
    </div>
    <div class="player-top player-chrome">
      <button class="icon-btn player-icon" data-player="back" title="Voltar (Esc)" aria-label="Voltar">${icons.back}</button>
      <div class="player-title">
        <h3>${esc(media.name)}${sub ? ` <span class="player-sub">· ${esc(sub)}</span>` : ''}</h3>
        <p>${esc(stream.addonName || 'Fonte')}${stream.label ? ' · ' + esc(stream.label) : ''}</p>
      </div>
      <div class="player-actions">
        <button class="pill-btn" data-player="native" hidden title="Abrir no player nativo (MKV/HEVC, faixas de áudio, legendas, velocidade e PiP)">${icons.play}<span class="label">Player nativo</span></button>
        <button class="pill-btn" data-player="transcode" hidden title="Transcodificar vídeo para H.264">${icons.refresh}<span class="label">Forçar transcodificação</span></button>
        <button class="pill-btn" data-player="sources" title="Trocar fonte">${icons.film}<span class="label">Trocar fonte</span></button>
      </div>
    </div>
    <div class="player-bottom player-chrome">
      <div class="player-progress" id="playerProgress" role="slider" aria-label="Progresso do vídeo" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" tabindex="0">
        <div class="player-progress-track">
          <div class="player-progress-buf" id="playerBuf"></div>
          <div class="player-progress-fill" id="playerFill"></div>
          <div class="player-progress-thumb" id="playerThumb"></div>
        </div>
      </div>
      <div class="player-controls">
        <button class="pbtn pbtn-main" data-player="toggle" aria-label="Reproduzir" title="Reproduzir (Espaço)">${icons.play}</button>
        <button class="pbtn" data-player="prev" hidden aria-label="Episódio anterior" title="Episódio anterior">${icons.prev}</button>
        <button class="pbtn" data-player="next" hidden aria-label="Próximo episódio" title="Próximo episódio">${icons.next}</button>
        <div class="player-time"><span id="playerCur">0:00</span><span class="sep">/</span><span id="playerDur">--:--</span></div>
        <div class="player-volume">
          <button class="pbtn" data-player="mute" aria-label="Silenciar" title="Silenciar (M)">${icons.volume}</button>
          <input type="range" id="playerVolume" min="0" max="1" step="0.01" value="1" aria-label="Volume">
        </div>
        <span class="player-spacer"></span>
        <button class="pbtn" data-player="fullscreen" aria-label="Tela cheia" title="Tela cheia (F)">${icons.fullscreen}</button>
      </div>
    </div>
  `
  document.getElementById('player-root').appendChild(overlay)
  document.body.classList.add('no-scroll')

  const video = $('#playerVideo', overlay)
  const s = {
    overlay,
    video,
    media,
    episode: episode ? { ...episode, season: episode.season ?? season } : null,
    stream,
    infoHash: null,
    fileIdx: null,
    forceServer: false,
    ext: '',
    mode: 'direct',
    status: null,
    finished: false,
    failed: false,
    started: false,
    playingPrepared: false,
    lastStreamError: null,
    lastError: null,
    videos: media.meta?.videos || null,
    metaKey: metaKey(media.type, media.id),
    progressKey: progressKey(media.type, media.id, episode ? (episode.season ?? season) : undefined, episode ? episode.episode : undefined),
    softTimer: null,
    prevEp: null,
    nextEp: null,
    ui: {
      toggle: overlay.querySelector('[data-player="toggle"]'),
      big: overlay.querySelector('[data-player="bigtoggle"]'),
      prev: overlay.querySelector('[data-player="prev"]'),
      next: overlay.querySelector('[data-player="next"]'),
      mute: overlay.querySelector('[data-player="mute"]'),
      volume: overlay.querySelector('#playerVolume'),
      fs: overlay.querySelector('[data-player="fullscreen"]'),
      progress: overlay.querySelector('#playerProgress'),
      fill: overlay.querySelector('#playerFill'),
      buf: overlay.querySelector('#playerBuf'),
      thumb: overlay.querySelector('#playerThumb'),
      cur: overlay.querySelector('#playerCur'),
      dur: overlay.querySelector('#playerDur')
    }
  }
  state = s

  // Volume inicial salvo no navegador.
  const initialVolume = readSavedVolume()
  video.volume = initialVolume
  video.muted = false

  // ---- botões do topo ----
  overlay.querySelector('[data-player="back"]').addEventListener('click', closePlayer)
  overlay.querySelector('[data-player="sources"]').addEventListener('click', () => {
    const mediaCopy = { ...s.media, meta: s.videos ? { ...(s.media.meta || {}), videos: s.videos } : s.media.meta }
    closePlayer()
    openStreamPicker({ media: mediaCopy, episode, season })
  })
  overlay.querySelector('[data-player="transcode"]').addEventListener('click', () => {
    if (!s.infoHash || (!s.fileIdx && s.fileIdx !== 0)) return
    switchSourceMode('transcode')
  })
  const nativeBtn = overlay.querySelector('[data-player="native"]')
  if (nativeBtn) {
    if (api.nativePlayerAvailable() && (stream.isDirectUrl || (stream.isTorrent && stream.infoHash))) {
      nativeBtn.hidden = false
    }
    nativeBtn.addEventListener('click', () => {
      if (state === s) openInNativePlayer(s)
    })
  }

  // ---- controles inferiores ----
  s.ui.toggle.addEventListener('click', () => { togglePlay(s); wakePlayer(s) })
  s.ui.big.addEventListener('click', () => { togglePlay(s); wakePlayer(s) })
  s.ui.prev.addEventListener('click', () => { if (s.prevEp) goToEpisode(s, s.prevEp) })
  s.ui.next.addEventListener('click', () => { if (s.nextEp) goToEpisode(s, s.nextEp) })
  s.ui.mute.addEventListener('click', () => { toggleMute(s); wakePlayer(s) })
  s.ui.fs.addEventListener('click', () => { toggleFullscreen(s); wakePlayer(s) })
  s.ui.volume.addEventListener('input', () => {
    const value = Number(s.ui.volume.value)
    if (!Number.isFinite(value)) return
    video.volume = Math.max(0, Math.min(1, value))
    video.muted = video.volume === 0
    if (video.volume > 0) saveVolume(video.volume)
    updateVolumeUi(s)
    wakePlayer(s)
  })

  // ---- barra de progresso (clique e arraste) ----
  const ui = s.ui
  let dragging = false
  const ratioFromEvent = (event) => {
    const rect = ui.progress.getBoundingClientRect()
    const clientX = event.touches ? event.touches[0].clientX : event.clientX
    return Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)))
  }
  const applySeek = (ratio) => {
    const dur = video.duration
    if (!Number.isFinite(dur) || dur <= 0) return
    try { video.currentTime = ratio * dur } catch { /* ignora */ }
    ui.fill.style.width = `${(ratio * 100).toFixed(2)}%`
    ui.thumb.style.left = `${(ratio * 100).toFixed(2)}%`
    ui.cur.textContent = fmtTime(ratio * dur)
  }
  ui.progress.addEventListener('pointerdown', (event) => {
    if (!Number.isFinite(video.duration) || video.duration <= 0) return
    dragging = true
    ui.progress.classList.add('dragging')
    try { ui.progress.setPointerCapture(event.pointerId) } catch { /* ignora */ }
    applySeek(ratioFromEvent(event))
    wakePlayer(s)
    event.preventDefault()
  })
  ui.progress.addEventListener('pointermove', (event) => {
    if (!dragging) return
    applySeek(ratioFromEvent(event))
  })
  const endDrag = (event) => {
    if (!dragging) return
    dragging = false
    ui.progress.classList.remove('dragging')
    try { ui.progress.releasePointerCapture(event.pointerId) } catch { /* ignora */ }
  }
  ui.progress.addEventListener('pointerup', endDrag)
  ui.progress.addEventListener('pointercancel', endDrag)

  // ---- clique no palco: play/pause; duplo clique: tela cheia ----
  const stage = overlay.querySelector('[data-player="stage"]')
  stage.addEventListener('click', (event) => {
    const box = event.target.closest('.player-status')
    if (box && !box.classList.contains('hidden')) return
    togglePlay(s)
    wakePlayer(s)
  })
  stage.addEventListener('dblclick', (event) => {
    const box = event.target.closest('.player-status')
    if (box && !box.classList.contains('hidden')) return
    toggleFullscreen(s)
  })

  // ---- auto-ocultar controles ----
  overlay.addEventListener('mousemove', () => wakePlayer(s))
  overlay.addEventListener('touchstart', () => wakePlayer(s), { passive: true })

  // ---- eventos de volume / tela cheia / navegação de episódios ----
  video.addEventListener('volumechange', () => { if (state === s) updateVolumeUi(s) })
  updateVolumeUi(s)
  updatePlayUi(s)
  updateTimeUi(s)
  updateBufferUi(s)
  updateFullscreenUi(s)
  updateEpisodeNav(s)

  if (media.type === 'series' && !s.videos) {
    api.getMeta('series', media.id).then((data) => {
      if (state !== s) return
      const metaData = data?.meta
      if (metaData) {
        s.videos = metaData.videos || []
        if (!s.media.meta) s.media.meta = metaData
      }
      updateEpisodeNav(s)
    }).catch(() => { /* navegação entre episódios fica indisponível */ })
  }

  // ---- eventos do vídeo ----
  video.addEventListener('loadedmetadata', () => {
    if (state !== s) return
    s.started = true
    clearTimeout(slowTimer); slowTimer = null
    clearTimeout(waitTimer); waitTimer = null
    updateTimeUi(s)
    updateBufferUi(s)
    if (s.mode === 'direct' && Number.isFinite(video.duration)) {
      const saved = store.getProgressFor(s.progressKey)
      if (saved && !saved.finished && saved.currentTime > 15 && saved.currentTime < video.duration - 15) {
        try { video.currentTime = saved.currentTime } catch { /* ignora */ }
        toast(`Retomando de ${fmtTime(saved.currentTime)}`, 'ok')
      }
    }
    video.play().catch(() => { /* autoplay bloqueado: usuário aperta play */ })
  })
  video.addEventListener('durationchange', () => {
    if (state !== s) return
    updateTimeUi(s)
    updateBufferUi(s)
  })
  video.addEventListener('canplay', () => {
    if (state !== s) return
    clearTimeout(waitTimer); waitTimer = null
    if (!s.failed) hideStatus()
  })
  video.addEventListener('play', () => {
    if (state !== s) return
    updatePlayUi(s)
    wakePlayer(s)
  })
  video.addEventListener('playing', () => {
    if (state !== s) return
    s.started = true
    s.failed = false
    clearTimeout(waitTimer); waitTimer = null
    clearTimeout(slowTimer); slowTimer = null
    clearTimeout(s.softTimer)
    hideStatus()
    updatePlayUi(s)
    wakePlayer(s)
  })
  video.addEventListener('waiting', () => {
    if (state !== s || !s.started || s.finished || s.failed) return
    clearTimeout(s.softTimer)
    s.softTimer = setTimeout(() => {
      if (state === s && !video.paused && video.readyState < 3) {
        setStatus({
          title: 'Carregando…',
          text: 'Buscando mais dados do torrent. Se demorar, escolha outra fonte com mais seeds ou um arquivo mais leve.',
          soft: true,
          stats: torrentStats(s.status)
        })
      }
    }, 900)
    armStallWatch(s)
  })
  video.addEventListener('timeupdate', () => {
    if (state !== s) return
    clearTimeout(s.softTimer)
    updateTimeUi(s)
    if (video.readyState >= 3) {
      clearTimeout(waitTimer); waitTimer = null
      clearTimeout(slowTimer); slowTimer = null
    }
  })
  video.addEventListener('progress', () => { if (state === s) updateBufferUi(s) })
  video.addEventListener('seeked', () => { if (state === s) { updateTimeUi(s); updateBufferUi(s) } })
  video.addEventListener('pause', () => {
    if (state !== s) return
    saveProgress(s)
    updatePlayUi(s)
    s.overlay.classList.remove('hide-ui')
  })
  video.addEventListener('ended', () => {
    if (state !== s) return
    updatePlayUi(s)
    onEnded(s)
  })
  video.addEventListener('error', () => {
    if (state !== s) return
    onVideoError(s)
  })

  document.addEventListener('keydown', onKeyDown)

  // ---- inicia a reprodução ----
  if (stream.isDirectUrl) {
    s.mode = 'url'
    playVideoUrl(s, stream.url, { direct: false })
  } else if (stream.isTorrent && stream.infoHash) {
    startTorrent(s)
  } else {
    setStatus({
      title: 'Fonte não suportada',
      text: 'Este addon retornou um tipo de stream que o EmmanFlix ainda não reproduz.',
      spinner: false,
      actions: [{ label: 'Escolher outra fonte', kind: 'primary', onClick: switchSourceFromPlayer }]
    })
  }
}

// ---------------------------------------------------------------------------
// Player nativo (ExoPlayer) do app Android: abre a mesma fonte (URL local do
// torrent no celular ou URL direta) no player nativo, que toca MKV/HEVC, mostra
// faixas de áudio/legendas, velocidade, PiP e áudio em segundo plano.
// ---------------------------------------------------------------------------

function nativeStreamPayload (s) {
  if (!s || !api.nativePlayerAvailable()) return null
  const title = s.media?.name || 'Vídeo'
  const ep = s.episode
  const subtitle = ep
    ? `T${pad2(ep.season ?? s.season ?? 0)} E${pad2(ep.episode ?? 0)}${ep.title ? ' · ' + ep.title : ''}`
    : ''
  const pos = Number.isFinite(s.video?.currentTime) && s.video.currentTime > 0 ? Math.floor(s.video.currentTime) : 0
  if (s.infoHash && isNativeTorrent() && !s.forceServer) {
    const idx = (s.fileIdx === 0 || s.fileIdx) ? s.fileIdx : (Number.isInteger(s.stream?.fileIdx) ? s.stream.fileIdx : 0)
    const subs = (s.subs || []).map((sub) => ({
      label: sub.label || 'Legenda',
      lang: sub.lang || 'und',
      url: api.torrentSubsUrl(s.infoHash, sub.index, false),
      mime: sub.ext === 'vtt' ? 'text/vtt' : 'application/x-subrip'
    }))
    return { url: api.torrentStreamUrl(s.infoHash, idx, '', false), title, subtitle, pos, subs }
  }
  if (!s.infoHash && s.stream?.isDirectUrl && /^https?:\/\//i.test(s.stream.url)) {
    return { url: s.stream.url, title, subtitle, pos, subs: [] }
  }
  return null
}

async function openInNativePlayer (s) {
  const payload = nativeStreamPayload(s)
  if (!payload) {
    toast('O player nativo ainda não está pronto para esta fonte. Aguarde o torrent preparar ou escolha outra fonte.', 'err')
    return
  }
  try {
    const res = await api.openNativeStream(payload)
    if (!res || !res.ok) throw new Error(res?.error || 'Não foi possível abrir o player nativo.')
    try { s.video.pause() } catch { /* ignora */ }
    toast('Abrindo no player nativo…', 'ok')
  } catch (err) {
    toast(err?.message || 'Não foi possível abrir o player nativo.', 'err')
  }
}

function switchSourceFromPlayer () {
  if (!state) return
  const s = state
  const mediaCopy = { ...s.media, meta: s.videos ? { ...(s.media.meta || {}), videos: s.videos } : s.media.meta }
  const episode = s.episode
  const season = episode ? episode.season : null
  closePlayer()
  openStreamPicker({ media: mediaCopy, episode, season })
}

// ---------------------------------------------------------------------------
// Vigilância de travamento (buffer parado por muito tempo)
// ---------------------------------------------------------------------------

function armStallWatch (s) {
  clearTimeout(waitTimer)
  waitTimer = setTimeout(() => {
    if (state !== s || s.finished || s.failed) return
    const v = s.video
    if (v.readyState >= 3 || v.paused) return
    if (s.infoHash) {
      showTorrentError(s, 'Os peers pararam de enviar dados para esta fonte. Tente uma fonte com mais seeds, um arquivo MP4 ou mais leve.')
    } else {
      setStatus({
        title: 'O vídeo está demorando para carregar',
        text: 'A fonte selecionada não respondeu a tempo.',
        spinner: false,
        actions: [{ label: 'Escolher outra fonte', kind: 'primary', onClick: switchSourceFromPlayer }]
      })
    }
  }, STALL_MS)
}

function armSlowHint (s) {
  clearTimeout(slowTimer)
  slowTimer = setTimeout(() => {
    if (state !== s || s.started || s.finished || s.failed) return
    const retryHint = () => {
      if (state !== s) return
      setStatus({
        title: 'Preparando reprodução…',
        text: 'Aguardando os primeiros dados dos peers…',
        spinner: true,
        stats: torrentStats(s.status)
      })
      armSlowHint(s)
    }
    setStatus({
      title: 'Ainda buscando dados…',
      text: 'Os peers estão demorando para enviar os primeiros trechos. Fontes com mais seeds (👤) ou em MP4 costumam iniciar mais rápido.',
      spinner: true,
      stats: torrentStats(s.status),
      actions: [
        { label: 'Escolher outra fonte', kind: 'primary', onClick: switchSourceFromPlayer },
        { label: 'Continuar aguardando', onClick: retryHint }
      ]
    })
  }, SLOW_HINT_MS)
}

// ---------------------------------------------------------------------------
// Reprodução via URL direta (addons que devolvem "url")
// ---------------------------------------------------------------------------

function playVideoUrl (s, url, { direct = false } = {}) {
  s.failed = false
  setStatus({ title: 'Carregando vídeo…', text: 'Abrindo a fonte selecionada.' })
  clearTimeout(pollTimer); pollTimer = null
  s.video.src = url
  s.video.load()
  clearInterval(progressTimer)
  progressTimer = setInterval(() => { if (state === s) saveProgress(s) }, 5000)
}

// ---------------------------------------------------------------------------
// Reprodução via torrent
// ---------------------------------------------------------------------------

async function startTorrent (s) {
  const stream = s.stream
  const raw = stream.raw || {}
  const trackers = Array.isArray(raw.sources) ? raw.sources.filter((x) => typeof x === 'string' && x.startsWith('tracker:')) : []
  s.failed = false
  s.lastStreamError = null
  s.lastError = null
  clearTimeout(pollTimer); pollTimer = null
  clearTimeout(slowTimer); slowTimer = null
  let connectText = 'Buscando metadados e peers. Isso pode levar alguns segundos.'
  if (isNativeTorrent() && !s.forceServer) {
    const cfg = nativeTorrentConfig()
    connectText = cfg && cfg.network === 'mobile'
      ? 'Buscando metadados e peers. Você está em dados móveis: o vídeo será baixado dos peers direto no celular — use Wi-Fi para economizar dados.'
      : 'Buscando metadados e peers. Motor torrent do celular: o vídeo é baixado direto dos peers no aparelho e apagado ao fechar o player.'
  }
  setStatus({ title: 'Conectando ao torrent…', text: connectText })

  try {
    const status = await api.addTorrent({
      infoHash: stream.infoHash,
      fileIdx: stream.fileIdx,
      trackers,
      name: stream.filename || stream.main || ''
    }, s.forceServer)
    if (state !== s) return
    s.infoHash = stream.infoHash
    s.status = status
    applyTorrentStatus(s, status)
    if (state === s && !s.finished) schedulePoll(s, 1200)
  } catch (err) {
    if (state === s) showTorrentError(s, err.message || 'Não foi possível iniciar o torrent.')
  }
}

// Continua consultando o servidor mesmo depois que o vídeo começou: assim
// erros tardios (torrent sem peers, tempo esgotado, queda do stream) aparecem
// na tela em vez de deixar o player parado em “Carregando…” para sempre.
function schedulePoll (s, delay) {
  clearTimeout(pollTimer)
  pollTimer = setTimeout(async () => {
    if (state !== s || s.finished) return
    const hash = s.infoHash
    if (!hash) return
    let next
    try {
      next = await api.getTorrent(hash, s.forceServer)
    } catch (err) {
      if (state !== s) return
      if (err.status === 404) {
        showTorrentError(s, isNativeTorrent() && !s.forceServer
          ? 'A fonte foi encerrada no celular. Escolha a fonte novamente.'
          : 'A fonte foi encerrada no servidor. Escolha a fonte novamente.')
        return
      }
      schedulePoll(s, 2500)
      return
    }
    if (state !== s) return
    if (s.finished) return
    s.status = next
    applyTorrentStatus(s, next)
    if (state === s && !s.finished) schedulePoll(s, next.ready ? 3000 : 1200)
  }, delay)
}

function applyTorrentStatus (s, status) {
  if (!status.ready) {
    if (status.error) { showTorrentError(s, status.error); return }
    updateStats(status)
    const box = $('#playerStatus', s.overlay)
    if (box && !box.classList.contains('hidden')) {
      const text = box.querySelector('p')
      const nativeHint = isNativeTorrent() && !s.forceServer
        ? (nativeTorrentConfig()?.network === 'mobile'
            ? ' O vídeo será baixado direto no celular pelos dados móveis — use Wi-Fi para economizar dados.'
            : ' O vídeo é baixado direto dos peers no celular (motor nativo) e apagado ao fechar o player.')
        : ''
      if (text) text.innerHTML = `${esc(status.name ? `“${status.name}” — ` : '')}Buscando metadados e peers. Isso pode levar alguns segundos.${nativeHint}`
    }
    return
  }

  if (!s.playingPrepared) {
    if (status.error) { showTorrentError(s, status.error); return }
    const files = status.files || []
    const selected = status.selectedFile || files[status.selectedFileIdx]
    if (!selected) { showTorrentError(s, 'Nenhum arquivo reproduzível foi encontrado neste torrent.'); return }
    s.fileIdx = status.selectedFileIdx
    s.ext = selected.ext || ''
    s.files = files
    prepareAndPlay(s, selected)
    return
  }

  // Já reproduzindo: trata erros que só apareceram depois (ex.: stream falhou).
  if (status.streamError && status.streamError !== s.lastStreamError) {
    s.lastStreamError = status.streamError
    const v = s.video
    if (v.error || v.readyState === 0) { showTorrentError(s, status.streamError); return }
  }
  if (status.error && status.error !== s.lastError) {
    s.lastError = status.error
    const v = s.video
    if (v.error || (!s.started && v.readyState < 2)) { showTorrentError(s, status.error); return }
  }
  updateStats(status)
}

function showTorrentError (s, message) {
  clearTimeout(pollTimer); pollTimer = null
  clearTimeout(waitTimer); waitTimer = null
  clearTimeout(slowTimer); slowTimer = null
  s.failed = true
  const clean = String(message || 'O torrent não respondeu. Ele pode estar sem peers no momento.').replace(/<[^>]*>/g, '')
  const nativeMode = isNativeTorrent() && !s.forceServer
  setStatus({
    title: 'Não foi possível abrir esta fonte',
    text: esc(clean),
    spinner: false,
    stats: torrentStats(s.status),
    actions: [
      ...(nativeMode ? [{ label: 'Tentar pelo servidor', kind: 'primary', onClick: switchToServerStream }] : []),
      { label: 'Escolher outra fonte', kind: nativeMode ? 'ghost' : 'primary', onClick: switchSourceFromPlayer },
      { label: 'Tentar novamente', onClick: retryTorrent },
      ...(s.infoHash && s.mode === 'remux' ? [{ label: 'Forçar transcodificação', onClick: () => switchSourceMode('transcode') }] : [])
    ]
  })
}

// O aparelho não conseguiu reproduzir o arquivo (codec/contêiner ou pouco espaço):
// encerra o torrent nativo e recomeça a mesma fonte pelo WebTorrent do servidor,
// que remuxa/transcodifica com o ffmpeg da nuvem.
function switchToServerStream () {
  const s = state
  if (!s || !s.stream) return
  const infoHash = s.infoHash
  clearTimers()
  try { s.video.pause(); s.video.removeAttribute('src'); s.video.load() } catch { /* ignora */ }
  if (infoHash) api.removeTorrent(infoHash).catch(() => {})
  s.forceServer = true
  s.infoHash = null
  s.fileIdx = null
  s.playingPrepared = false
  s.started = false
  s.finished = false
  s.failed = false
  s.mode = 'direct'
  s.lastStreamError = null
  s.lastError = null
  s.status = null
  startTorrent(s)
}

function retryTorrent () {
  const s = state
  if (!s) return
  if (!s.infoHash) { switchSourceFromPlayer(); return }
  s.failed = false
  s.playingPrepared = false
  s.started = false
  s.finished = false
  s.lastStreamError = null
  s.lastError = null
  clearInterval(progressTimer); progressTimer = null
  try { s.video.pause(); s.video.removeAttribute('src'); s.video.load() } catch { /* ignora */ }
  startTorrent(s)
}

function subtitleTracks (s, files) {
  if (!Array.isArray(files)) return []
  const subs = files
    .filter((f) => SUB_EXTS.has(f.ext))
    .map((f) => {
      const lower = f.name.toLowerCase()
      let lang = 'und'
      let label = f.name
      if (/(^|[.\s_-])(pt[-_]?br|pob|ptbr)([.\s_-]|$)|portugu[eê]s|brazil|dublado/.test(lower)) { lang = 'pt-BR'; label = 'Português' }
      else if (/(^|[.\s_-])(pt|por)([.\s_-]|$)|portuguese/.test(lower)) { lang = 'pt'; label = 'Português' }
      else if (/(^|[.\s_-])(en|eng)([.\s_-]|$)|english/.test(lower)) { lang = 'en'; label = 'English' }
      else if (/(^|[.\s_-])(es|spa|esp)([.\s_-]|$)|spanish|español/.test(lower)) { lang = 'es'; label = 'Español' }
      else if (/(^|[.\s_-])(fr|fre|fra)([.\s_-]|$)|french/.test(lower)) { lang = 'fr'; label = 'Français' }
      else if (/(^|[.\s_-])(de|ger|deu)([.\s_-]|$)|german/.test(lower)) { lang = 'de'; label = 'Deutsch' }
      return { ...f, lang, label }
    })
  const priority = { 'pt-BR': 0, pt: 1, en: 2, es: 4, fr: 5, de: 6 }
  subs.sort((a, b) => (priority[a.lang] ?? 9) - (priority[b.lang] ?? 9))
  return subs
}

function prepareAndPlay (s, file) {
  const hash = s.infoHash
  const idx = s.fileIdx
  const forceServer = Boolean(s.forceServer)
  const native = isNativeTorrent() && !forceServer
  const ffmpegAvailable = native ? false : s.status?.ffmpeg?.available

  s.playingPrepared = true
  s.failed = false
  s.lastStreamError = null

  if (native) {
    // Método 2: o app baixa o torrent e serve o arquivo em http://127.0.0.1:<porta>.
    // Não há ffmpeg no celular; o player tenta reproduzir o arquivo como está.
    s.mode = 'direct'
    s.video.src = api.torrentStreamUrl(hash, idx, '', forceServer)
  } else if (s.mode === 'transcode') {
    s.video.src = api.torrentStreamUrl(hash, idx, '?mode=transcode', forceServer)
  } else if (DIRECT_EXTS.has(s.ext)) {
    s.mode = 'direct'
    s.video.src = api.torrentStreamUrl(hash, idx, '', forceServer)
  } else if (ffmpegAvailable) {
    s.mode = 'remux'
    s.video.src = api.torrentStreamUrl(hash, idx, '?mode=remux', forceServer)
  } else {
    setStatus({
      title: `Formato .${String(s.ext || '').toUpperCase()} não suportado pelo navegador`,
      text: 'Instale o ffmpeg (ou rode <code>npm install</code> novamente para baixar o embutido) e reinicie o servidor, ou escolha uma fonte em MP4.',
      spinner: false,
      actions: [{ label: 'Escolher outra fonte', kind: 'primary', onClick: switchSourceFromPlayer }]
    })
    return
  }

  const isFfmpeg = !native && (s.mode === 'remux' || s.mode === 'transcode')
  const transcodeBtn = s.overlay.querySelector('[data-player="transcode"]')
  if (transcodeBtn) {
    if (native) {
      transcodeBtn.hidden = true
    } else if (s.mode === 'remux') {
      transcodeBtn.hidden = false
      transcodeBtn.disabled = false
      transcodeBtn.querySelector('.label').textContent = 'Forçar transcodificação'
    } else if (s.mode === 'transcode') {
      transcodeBtn.hidden = false
      transcodeBtn.disabled = true
      transcodeBtn.querySelector('.label').textContent = 'Transcodificação ativa'
    } else {
      transcodeBtn.hidden = true
    }
  }

  setStatus({
    title: 'Preparando reprodução…',
    text: native
      ? 'Baixando os primeiros trechos direto dos peers no celular. O vídeo começa assim que eles chegam.'
      : isFfmpeg && s.mode === 'remux'
        ? 'Convertendo o contêiner em tempo real (ffmpeg). O vídeo começa assim que os primeiros trechos chegam.'
        : isFfmpeg
          ? 'Transcodificando para H.264 em tempo real. Pode levar alguns segundos e usar bastante CPU.'
          : 'Carregando os primeiros trechos do arquivo.',
    spinner: true
  })

  // Legendas externas presentes no torrent
  s.subs = subtitleTracks(s, s.files)
  s.video.querySelectorAll('track').forEach((t) => t.remove())
  s.subs.forEach((sub) => {
    const track = document.createElement('track')
    track.kind = 'subtitles'
    track.label = sub.label
    track.srclang = sub.lang === 'und' ? 'und' : sub.lang
    track.src = api.torrentSubsUrl(hash, sub.index, forceServer)
    s.video.appendChild(track)
  })

  s.video.load()
  if (s._onMeta) s.video.removeEventListener('loadedmetadata', s._onMeta)
  s._onMeta = () => {
    if (state !== s) return
    try {
      const tracks = s.video.textTracks
      // Só liga a legenda automaticamente quando a primeira (prioritária) é em português.
      const first = s.subs?.[0]
      const showFirst = Boolean(first && (first.lang === 'pt-BR' || first.lang === 'pt'))
      for (let i = 0; i < tracks.length; i++) tracks[i].mode = (showFirst && i === 0) ? 'showing' : 'disabled'
    } catch { /* ignora */ }
  }
  s.video.addEventListener('loadedmetadata', s._onMeta, { once: true })

  clearInterval(progressTimer)
  progressTimer = setInterval(() => { if (state === s) saveProgress(s) }, 5000)

  armSlowHint(s)
  window.dispatchEvent(new CustomEvent('cl:playing', { detail: { infoHash: hash } }))
}

function switchSourceMode (mode) {
  const s = state
  if (!s || !s.infoHash || (isNativeTorrent() && !s.forceServer)) return
  s.playingPrepared = false
  s.mode = mode
  s.failed = false
  clearTimeout(waitTimer); waitTimer = null
  clearTimeout(slowTimer); slowTimer = null
  try { s.video.pause() } catch { /* ignora */ }
  prepareAndPlay(s, s.files?.[s.fileIdx] || {})
}

function onVideoError (s) {
  if (!state || state !== s) return
  clearInterval(progressTimer)
  progressTimer = null
  clearTimeout(waitTimer); waitTimer = null
  clearTimeout(slowTimer); slowTimer = null
  if (isNativeTorrent() && !s.forceServer) {
    s.failed = true
    setStatus({
      title: 'Erro ao reproduzir',
      text: 'O celular não conseguiu reproduzir este arquivo (codec/contêiner incompatível com o player do aparelho) ou os peers não enviaram dados a tempo. Tente pelo servidor (o ffmpeg da nuvem remuxa/transcodifica) ou escolha uma fonte em MP4 (H.264/AAC).',
      spinner: false,
      stats: torrentStats(s.status),
      actions: [
        ...(api.nativePlayerAvailable() ? [{ label: 'Abrir no player nativo', kind: 'primary', onClick: () => openInNativePlayer(s) }] : []),
        { label: 'Tentar pelo servidor', kind: api.nativePlayerAvailable() ? 'ghost' : 'primary', onClick: switchToServerStream },
        { label: 'Escolher outra fonte', onClick: switchSourceFromPlayer }
      ]
    })
    return
  }
  if (s.mode === 'remux') {
    showRemuxError(s)
    return
  }
  s.failed = true
  const canNativeDirect = !s.infoHash && s.stream.isDirectUrl && api.nativePlayerAvailable()
  setStatus({
    title: 'Erro ao reproduzir',
    text: s.mode === 'direct'
      ? 'O navegador não conseguiu reproduzir este arquivo (codec/contêiner incompatível) ou os peers não enviaram dados a tempo. Tente transcodificar ou escolha outra fonte.'
      : 'A fonte selecionada não pôde ser reproduzida. Tente novamente ou escolha outra fonte.',
    spinner: false,
    stats: torrentStats(s.status),
    actions: [
      ...(canNativeDirect ? [{ label: 'Abrir no player nativo', kind: 'primary', onClick: () => openInNativePlayer(s) }] : []),
      ...(s.infoHash && s.mode === 'direct' && s.files && s.files[s.fileIdx]?.ext !== 'webm' ? [{ label: 'Tentar transcodificar', kind: canNativeDirect ? 'ghost' : 'primary', onClick: () => switchSourceMode('transcode') }] : []),
      { label: 'Escolher outra fonte', kind: s.infoHash ? 'ghost' : (canNativeDirect ? 'ghost' : 'primary'), onClick: switchSourceFromPlayer },
      ...(!s.infoHash && s.stream.isDirectUrl ? [{ label: 'Tentar novamente', onClick: () => playVideoUrl(s, s.stream.url, { direct: true }) }] : [])
    ]
  })
}

function showRemuxError (s) {
  s.failed = true
  setStatus({
    title: 'Não foi possível remuxar este arquivo',
    text: 'O codec de vídeo pode ser incompatível com o navegador (ex.: HEVC/Dolby Vision) ou os peers pararam de responder. Tente forçar a transcodificação para H.264 — usa mais CPU, mas costuma funcionar.',
    spinner: false,
    stats: torrentStats(s.status),
    actions: [
      { label: 'Forçar transcodificação', kind: 'primary', onClick: () => switchSourceMode('transcode') },
      { label: 'Escolher outra fonte', onClick: switchSourceFromPlayer }
    ]
  })
}

// ---------------------------------------------------------------------------
// Fim da reprodução / próximo episódio
// ---------------------------------------------------------------------------

async function onEnded (s) {
  if (state !== s) return
  s.finished = true
  clearInterval(progressTimer)
  progressTimer = null
  clearTimeout(pollTimer)
  pollTimer = null
  clearTimeout(waitTimer); waitTimer = null
  clearTimeout(slowTimer); slowTimer = null
  saveProgress(s, true)
  hideStatus()
  updatePlayUi(s)

  if (s.media.type !== 'series' || !s.episode) {
    setStatus({
      title: 'Fim do filme',
      text: 'Você pode voltar ao catálogo ou escolher outra fonte quando quiser.',
      spinner: false,
      actions: [{ label: 'Voltar', kind: 'primary', onClick: closePlayer }]
    })
    return
  }

  // Obtém a lista de episódios (meta) para descobrir o próximo.
  let videos = s.videos
  if (!videos) {
    try {
      setStatus({ title: 'Buscando próximo episódio…', spinner: true })
      const data = await api.getMeta('series', s.media.id)
      if (state !== s) return
      videos = data?.meta?.videos || []
      s.videos = videos
      s.media.meta = data?.meta || s.media.meta
      updateEpisodeNav(s)
    } catch { videos = null }
  }
  if (state !== s) return
  const next = findNextEpisode(videos, s.episode)
  if (!next) {
    setStatus({
      title: 'Você terminou esta série!',
      text: 'Não há mais episódios depois deste.',
      spinner: false,
      actions: [{ label: 'Voltar', kind: 'primary', onClick: switchSourceFromPlayer }]
    })
    return
  }

  let remaining = 6
  const render = () => {
    if (state !== s) return
    const title = `A seguir: T${pad2(next.season)} E${pad2(next.episode)}${next.title ? ' — ' + next.title : ''}`
    setStatus({
      title: 'Episódio concluído',
      text: `${esc(title)}<br>Iniciando automaticamente em <b>${remaining}s</b>…`,
      spinner: false,
      actions: [
        { label: 'Assistir agora', kind: 'primary', onClick: () => { clearInterval(nextTimer); goToEpisode(s, next) } },
        { label: 'Cancelar', onClick: () => { clearInterval(nextTimer); nextTimer = null; hideStatus() } }
      ]
    })
  }
  render()
  clearInterval(nextTimer)
  nextTimer = setInterval(() => {
    remaining -= 1
    if (remaining <= 0) { clearInterval(nextTimer); nextTimer = null; goToEpisode(s, next) } else render()
  }, 1000)
}
