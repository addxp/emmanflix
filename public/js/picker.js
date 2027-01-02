// EmmanFlix — seletor de fontes (streams) para um filme ou episódio.
// As fontes são enriquecidas com idioma/qualidade e ordenadas por uma
// pontuação de "recomendada": áudio em português, reprodução direta (MP4),
// codec H.264, 1080p/720p, mais seeds e tamanho razoável.

import { api, esc, fmtBytes, icons, isNativeOffline, offlineKey, parseStream, posterUrl, toast } from './api.js?v=140'
import { openPlayer } from './player.js?v=140'

const DIRECT_EXTS = new Set(['mp4', 'm4v', 'webm', 'mov', 'ogv'])
const PT_AUDIO_RE = /dublado|dublada|portugu[eê]s|\bpt[-_ ]?br\b|\bptbr\b|\bnacional\b|bludv|dual[.\s_-]?áudio/i

// Linha de idiomas do Torrentio (ex.: "Dual Audio / 🇬🇧 / 🇵🇹" ou só bandeiras).
// Listas enormes de bandeiras sem rótulo costumam ser de releases com muitas
// legendas — por isso só contam como áudio pt se houver "Dual/Multi Audio".
function ptAudioFromLangLine (rawTitle) {
  const lines = String(rawTitle || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
  const langLine = lines.length ? lines[lines.length - 1] : ''
  if (!/🇵🇹|🇧🇷/.test(langLine)) return false
  return /\b(dublado|dual|multi)\b/i.test(langLine)
}

const CHIP_DEFS = [
  { id: 'all', label: 'Todas', test: () => true },
  { id: 'pt', label: 'Dublado / Português', test: (p) => p._ptAudio },
  { id: 'direct', label: 'Toca direto (MP4)', test: (p) => p._direct },
  { id: 'hd', label: '1080p', test: (p) => p._is1080 }
]

let state = null

function onKeyDown (event) {
  if (event.key === 'Escape' && state) {
    event.preventDefault()
    closePicker()
  }
}

export function closePicker () {
  if (!state) return
  document.removeEventListener('keydown', onKeyDown)
  state.overlay.remove()
  state = null
}

export function isPickerOpen () { return Boolean(state) }

// ---------------------------------------------------------------------------
// Análise das fontes
// ---------------------------------------------------------------------------

function parseSeeds (text) {
  const m = /👤\s*(\d+)/.exec(text || '')
  return m ? Number(m[1]) : null
}

function parseSizeBytes (text) {
  const m = /💾\s*([\d.,]+)\s*([KMGT]?B)/i.exec(text || '')
  if (!m) return null
  const num = Number(m[1].replace(/,/g, '.'))
  if (!Number.isFinite(num)) return null
  const mult = { B: 1, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3, TB: 1024 ** 4 }[m[2].toUpperCase()] || 0
  return mult ? num * mult : null
}

function enrichStream (p) {
  const text = `${p.label} ${p.main} ${p.details} ${p.ext} ${p.filename}`
  const seeds = parseSeeds(p.details) ?? parseSeeds(p.raw?.title || '')
  const sizeBytes = parseSizeBytes(p.details) ?? parseSizeBytes(p.raw?.title || '')
  const ptAudio = PT_AUDIO_RE.test(text) || ptAudioFromLangLine(p.raw?.title)
  const direct = !p.isTorrent || DIRECT_EXTS.has(p.ext)
  const is4k = /\b(2160p|4k)\b/i.test(text)
  const is1080 = /\b(1080p|1080i|fhd)\b/i.test(text)
  const is720 = /\b720p\b/i.test(text)
  const hevc = /\b(hevc|h\.?265|x265)\b/i.test(text)
  const av1 = /\bav1\b/i.test(text)
  const h264 = /\b(h\.?264|x264)\b/i.test(text)
  const remux = /\bremux\b/i.test(text)

  let score = 0
  if (ptAudio) score += 600
  if (direct) score += 220
  if (h264) score += 90
  if (hevc) score -= 80
  if (av1) score -= 60
  if (remux) score -= 90
  if (is1080) score += 45
  else if (is720) score += 30
  if (is4k) score -= 90
  if (seeds !== null) score += Math.min(seeds, 150) * 2
  if (sizeBytes !== null) {
    const gb = sizeBytes / 1024 ** 3
    if (gb > 30) score -= 140
    else if (gb > 12) score -= 90
    else if (gb > 6) score -= 45
    else if (gb > 0 && gb <= 3.5) score += 30
  }
  return {
    ...p,
    _seeds: seeds,
    _sizeBytes: sizeBytes,
    _ptAudio: ptAudio,
    _direct: direct,
    _is1080: is1080,
    _score: score
  }
}

// Ranqueia as fontes de um episódio com a mesma pontuação do seletor. Usado
// pelo planejador "Preparar viagem" (travel.js) para escolher a melhor fonte.
export function rankStreams (streams) {
  const list = Array.isArray(streams) ? streams : []
  const parsed = list.map(parseStream).map(enrichStream)
  parsed.sort((a, b) => b._score - a._score)
  return parsed
}

export function bestOfflineStream (streams) {
  return rankStreams(streams).find((p) => p.isTorrent && p.infoHash) || null
}

// Corpo enviado ao app para baixar uma fonte (usado pelo seletor e pela fila).
export function buildOfflineBody ({ media, episode = null, season = null, picked, batch = '' }) {
  const raw = picked?.raw || {}
  const trackers = Array.isArray(raw.sources)
    ? raw.sources.filter((x) => typeof x === 'string' && x.startsWith('tracker:'))
    : []
  const epSeason = episode ? (episode.season ?? season ?? null) : null
  const epText = episode
    ? `T${String(epSeason ?? 0).padStart(2, '0')} E${String(episode.episode ?? 0).padStart(2, '0')}${episode.title ? ' · ' + episode.title : ''}`
    : ''
  return {
    infoHash: picked.infoHash,
    fileIdx: Number.isInteger(picked.fileIdx) ? picked.fileIdx : -1,
    trackers,
    name: picked.filename || picked.main || media?.name || '',
    title: media?.name || picked.main || 'Vídeo',
    subtitle: epText || (media?.type === 'series' ? 'Série' : 'Filme'),
    type: media?.type || 'movie',
    mediaId: media?.id || '',
    season: epSeason,
    episode: episode ? (episode.episode ?? null) : null,
    posterUrl: posterUrl(media?.poster, 'medium') || '',
    addonName: picked.addonName || '',
    quality: picked.label || '',
    ext: picked.ext || '',
    ...(batch ? { batch } : {})
  }
}

function filteredStreams (s) {
  const def = CHIP_DEFS.find((c) => c.id === s.chip) || CHIP_DEFS[0]
  const terms = s.filter ? s.filter.split(/\s+/).filter(Boolean) : []
  const items = s.parsed.filter((p) => {
    if (!def.test(p)) return false
    if (!terms.length) return true
    const haystack = `${p.label} ${p.main} ${p.details} ${p.addonName} ${p.ext} ${p.filename}`.toLowerCase()
    return terms.every((term) => haystack.includes(term))
  })
  // Ordenação estável: fontes com a mesma pontuação mantêm a ordem do addon.
  items.sort((a, b) => b._score - a._score)
  return items
}

// ---------------------------------------------------------------------------
// Modal
// ---------------------------------------------------------------------------

function listSkeleton (count = 5) {
  return Array.from({ length: count }, () => `<div class="stream-skeleton"><span class="sk-block sk-stream-quality"></span><span class="sk-stream-lines"><span class="sk-block sk-stream-line"></span><span class="sk-block sk-stream-line short"></span></span></div>`).join('')
}

export async function openStreamPicker ({ media, episode = null, season = null }) {
  closePicker()

  const ep = episode ? { ...episode, season: episode.season ?? season } : null
  const epText = ep
    ? `T${String(ep.season ?? 0).padStart(2, '0')} E${String(ep.episode ?? 0).padStart(2, '0')}${ep.title ? ' · ' + ep.title : ''}`
    : ''
  const requestId = `${media.type}:${ep?.id || media.id}`
  const poster = posterUrl(media.poster, 'medium')

  const overlay = document.createElement('div')
  overlay.className = 'overlay'
  overlay.setAttribute('role', 'dialog')
  overlay.setAttribute('aria-modal', 'true')
  overlay.setAttribute('aria-label', 'Escolher fonte')
  overlay.innerHTML = `
    <div class="modal picker-modal" role="document">
      <div class="modal-head">
        <div class="picker-media">
          <span class="picker-poster">${poster ? `<img src="${esc(poster)}" alt="" onerror="this.remove()">` : icons.film}</span>
          <div class="grow">
            <span class="eyebrow">Escolher fonte</span>
            <h3>${esc(media.name)}</h3>
            <p>${epText ? esc(epText) : (media.type === 'series' ? 'Série' : 'Filme')}</p>
          </div>
        </div>
        <button class="icon-btn" data-picker="close" title="Fechar (Esc)" aria-label="Fechar">${icons.close}</button>
      </div>
      <div class="modal-tools">
        <div class="field-search">
          ${icons.search}
          <input id="streamFilter" type="search" placeholder="Filtrar fontes (ex.: 720p, mp4, dublado…)" autocomplete="off" aria-label="Filtrar fontes">
        </div>
        <span class="stream-count" id="streamCount">Carregando…</span>
      </div>
      <div class="filter-chips" id="streamChips" hidden></div>
      <div class="stream-list" id="streamList">${listSkeleton()}</div>
    </div>
  `
  document.getElementById('modal-root').appendChild(overlay)
  document.addEventListener('keydown', onKeyDown)

  state = {
    overlay,
    media,
    episode: ep,
    season: ep ? ep.season : season,
    parsed: [],
    filter: '',
    chip: 'all',
    loading: true,
    error: null,
    warnings: [],
    offline: new Map(),
    offlineAvailable: isNativeOffline(),
    requestId: requestId + ':' + Date.now()
  }
  const current = state
  if (current.offlineAvailable) refreshOffline(current)

  overlay.addEventListener('mousedown', (event) => {
    if (event.target === overlay) closePicker()
  })
  overlay.querySelector('[data-picker="close"]').addEventListener('click', closePicker)
  const filterInput = overlay.querySelector('#streamFilter')
  filterInput.addEventListener('input', () => {
    if (state !== current) return
    current.filter = filterInput.value.trim().toLowerCase()
    renderList(current)
  })

  try {
    const data = await api.getStreams(media.type, ep?.id || media.id)
    if (state !== current) return
    const list = Array.isArray(data?.streams) ? data.streams : []
    current.parsed = list.map(parseStream).map(enrichStream)
    current.warnings = Array.isArray(data?.warnings) ? data.warnings : []
    current.loading = false
  } catch (err) {
    if (state !== current) return
    current.loading = false
    current.error = err.message || 'Não foi possível buscar as fontes.'
  }
  if (state !== current) return
  renderList(current)
  filterInput.focus({ preventScroll: true })
}

// Lê a lista de downloads do app (aba "Baixados") para marcar no seletor de
// fontes o que já foi baixado, o que está baixando e o que foi pausado.
async function refreshOffline (s) {
  try {
    const data = await api.offlineList()
    if (state !== s) return
    const map = new Map()
    const items = Array.isArray(data?.items) ? data.items : []
    for (const it of items) {
      if (!it || !it.infoHash) continue
      map.set(offlineKey(it.infoHash, it.fileIdx), it)
    }
    s.offline = map
    if (!s.loading && !s.error && s.parsed.length) renderList(s)
  } catch { /* sem lista offline: o botão continua como "Baixar" */ }
}

function offlineButtonHtml (s, p, i) {
  const dl = s.offline.get(offlineKey(p.infoHash, p.fileIdx))
  const st = dl?.status || ''
  let label = 'Baixar'
  let icon = icons.download
  let cls = ''
  let title = 'Baixar para assistir offline (viagens, sem internet)'
  if (st === 'completed') {
    label = 'Baixado'
    icon = icons.check
    cls = 'is-done'
    title = 'Já baixado — abra a aba “Baixados” do app'
  } else if (st === 'downloading' || st === 'queued' || st === 'finishing') {
    label = 'Baixando'
    cls = 'is-busy'
    title = 'Download em andamento em segundo plano — acompanhe na aba “Baixados” do app'
  } else if (st === 'waiting') {
    label = 'Na fila'
    cls = 'is-busy'
    title = 'Na fila de downloads — acompanhe na aba “Baixados” do app'
  } else if (st === 'waiting_wifi') {
    label = 'Wi-Fi'
    cls = 'is-busy'
    title = 'Aguardando Wi-Fi (opção “Só no Wi-Fi” ativa na aba “Baixados”)'
  } else if (st === 'waiting_charging') {
    label = 'Energia'
    cls = 'is-busy'
    title = 'Aguardando o carregador (opção “Só carregando” ativa na aba “Baixados”)'
  } else if (st === 'paused') {
    label = 'Pausado'
    cls = 'is-busy'
    title = 'Download pausado — retome na aba “Baixados” do app'
  } else if (st === 'error') {
    label = 'Tentar'
    cls = 'is-error'
    title = 'O download falhou — toque para tentar de novo'
  }
  return `<button type="button" class="stream-dl ${cls}" data-dl-index="${i}" title="${esc(title)}" aria-label="${esc(`${label} — ${p.main || p.label || 'fonte'}`)}">${icon}<span>${esc(label)}</span></button>`
}

function renderChips (s) {
  const chipsEl = s.overlay.querySelector('#streamChips')
  if (!chipsEl) return
  if (s.loading || s.error || !s.parsed.length) {
    chipsEl.hidden = true
    chipsEl.innerHTML = ''
    return
  }
  chipsEl.hidden = false
  chipsEl.innerHTML = CHIP_DEFS.map((def) => {
    const count = def.id === 'all' ? s.parsed.length : s.parsed.filter(def.test).length
    const active = s.chip === def.id
    const empty = count === 0 && def.id !== 'all'
    return `<button type="button" class="fchip ${active ? 'active' : ''}" data-chip="${def.id}" aria-pressed="${active}" ${empty ? 'disabled' : ''}>${esc(def.label)} <span class="fchip-count">${count}</span></button>`
  }).join('')
  chipsEl.querySelectorAll('[data-chip]').forEach((btn) => btn.addEventListener('click', () => {
    if (state !== s) return
    s.chip = btn.dataset.chip
    renderList(s)
  }))
}

function renderList (s) {
  if (state !== s) return
  const listEl = s.overlay.querySelector('#streamList')
  const countEl = s.overlay.querySelector('#streamCount')
  renderChips(s)

  if (s.loading) {
    countEl.textContent = 'Carregando…'
    listEl.innerHTML = listSkeleton()
    return
  }
  if (s.error) {
    countEl.textContent = '0 fontes'
    listEl.innerHTML = `<div class="empty"><b>Falha ao buscar fontes.</b><br>${esc(s.error)}</div>`
    return
  }
  if (!s.parsed.length) {
    countEl.textContent = '0 fontes'
    const warn = s.warnings.length ? `<br>Addons com erro: ${esc(s.warnings.join(' · '))}` : ''
    listEl.innerHTML = `<div class="empty"><b>Nenhuma fonte encontrada para este título.</b><br>Pode ser que o addon de fontes não tenha resultados para ele, ou que os provedores configurados estejam indisponíveis no momento.${warn}</div>`
    return
  }

  const items = filteredStreams(s)
  countEl.textContent = items.length === s.parsed.length
    ? `${s.parsed.length} ${s.parsed.length === 1 ? 'fonte' : 'fontes'}`
    : `${items.length} de ${s.parsed.length} fontes`

  if (!items.length) {
    listEl.innerHTML = '<div class="empty">Nenhuma fonte com esses filtros. Escolha “Todas” ou limpe o campo de busca para ver as demais.</div>'
    return
  }

  const ffmpegAvailable = document.documentElement.dataset.ffmpeg !== '0'
  listEl.innerHTML = items.map((p, i) => {
    const ext = p.ext ? p.ext.toUpperCase() : ''
    const direct = p._direct
    const extTag = ext
      ? `<span class="tag ${direct ? 'direct' : 'mkv'}" title="${direct ? 'Reprodução direta no navegador' : 'Remux/transcodificação automática via ffmpeg'}">${esc(ext)}${!direct && ffmpegAvailable ? ' · auto' : ''}</span>`
      : ''
    const ptTag = p._ptAudio
      ? '<span class="tag pt" title="Fonte com áudio em português (dublado ou dual áudio)">Dublado / PT</span>'
      : ''
    const sizeNote = p._sizeBytes && p._sizeBytes > 8 * 1024 ** 3
      ? `<span class="tag warn" title="Arquivos muito grandes demoram mais para iniciar e podem travar em conexões lentas">${esc(fmtBytes(p._sizeBytes))} · pesado</span>`
      : ''
    const details = p.details ? `<span class="stream-detail">${esc(p.details)}</span>` : ''
    const itemHtml = `
      <button class="stream-item" data-index="${i}" title="Reproduzir esta fonte">
        <span class="stream-quality">${esc(p.label || 'Fonte')}</span>
        <span class="stream-main">
          <span class="stream-name">${esc(p.main || p.filename || 'Stream')}</span>
          <span class="stream-meta">${ptTag}${extTag}${sizeNote}${details}</span>
        </span>
        <span class="stream-side">
          <span class="stream-addon">${esc(p.addonName)}</span>
          <span class="stream-go">${icons.play}</span>
        </span>
      </button>
    `
    // Botão "Baixar" (assistir offline): só no app Android com suporte a downloads
    // e apenas para fontes torrent. No navegador/PC/TV nada muda.
    if (!s.offlineAvailable || !p.isTorrent || !p.infoHash) return itemHtml
    return `<div class="stream-row">${itemHtml}${offlineButtonHtml(s, p, i)}</div>`
  }).join('')

  listEl.querySelectorAll('.stream-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      const picked = items[Number(btn.dataset.index)]
      if (!picked) return
      pickStream(s, picked)
    })
  })
  listEl.querySelectorAll('.stream-dl').forEach((btn) => {
    btn.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      const picked = items[Number(btn.dataset.dlIndex)]
      if (!picked) return
      startOfflineDownload(s, picked, btn)
    })
  })
}

// Inicia o download offline no celular (o app salva em armazenamento interno e
// mostra o progresso na aba "Baixados"; aqui só marcamos o estado na lista).
async function startOfflineDownload (s, p, btn) {
  if (btn.dataset.busy === '1' || btn.disabled) return
  const key = offlineKey(p.infoHash, p.fileIdx)
  const existing = s.offline.get(key)
  if (existing) {
    const st = existing.status
    if (st === 'completed') {
      toast('Este vídeo já está baixado — abra a aba “Baixados” do app.')
      return
    }
    if (st === 'downloading' || st === 'queued' || st === 'finishing' || st === 'waiting' || st === 'waiting_wifi' || st === 'waiting_charging') {
      toast('Download em andamento em segundo plano — acompanhe na aba “Baixados” do app.')
      return
    }
    if (st === 'paused') {
      toast('Download pausado — retome na aba “Baixados” do app.')
      return
    }
  }
  const body = buildOfflineBody({ media: s.media, episode: s.episode, season: s.season, picked: p })
  btn.dataset.busy = '1'
  btn.disabled = true
  btn.classList.add('is-busy')
  const labelEl = btn.querySelector('span')
  const prevLabel = labelEl ? labelEl.textContent : ''
  if (labelEl) labelEl.textContent = 'Iniciando…'
  try {
    const res = await api.offlineAdd(body)
    if (state !== s) return
    if (!res || !res.ok) throw new Error(res?.error || 'Não foi possível iniciar o download.')
    const item = res.item || { ...body, status: 'queued', progress: 0 }
    s.offline.set(key, item)
    const st = item.status || 'queued'
    if (st === 'completed') toast('Este vídeo já está baixado — abra a aba “Baixados” do app.')
    else if (st === 'paused') toast('Download adicionado (pausado) — retome na aba “Baixados” do app.')
    else if (st === 'waiting_wifi') toast('Adicionado à fila — aguardando Wi-Fi (opção “Só no Wi-Fi” na aba “Baixados”).')
    else if (st === 'waiting_charging') toast('Adicionado à fila — aguardando o carregador (opção “Só carregando”).')
    else if (st === 'waiting') toast('Adicionado à fila — o download segue em segundo plano; acompanhe na aba “Baixados”.')
    else toast('Download iniciado em segundo plano — acompanhe na aba “Baixados” do app.')
    renderList(s)
  } catch (err) {
    if (state !== s) return
    toast(err?.message || 'Não foi possível iniciar o download.', 'error')
    if (labelEl) labelEl.textContent = prevLabel
    btn.classList.remove('is-busy')
    btn.disabled = false
    btn.dataset.busy = ''
  }
}

function pickStream (s, picked) {
  const { media, episode, season } = s
  closePicker()
  openPlayer({ media, episode, season: episode ? episode.season ?? season : season, stream: picked })
}
