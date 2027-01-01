// EmmanFlix — camada de dados do cliente: API, armazenamento local e utilitários.

export const $ = (sel, root = document) => root.querySelector(sel)
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)]

export function esc (value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}

export const icons = {
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.14v13.72a1 1 0 0 0 1.52.85l11.2-6.86a1 1 0 0 0 0-1.7L9.52 4.29A1 1 0 0 0 8 5.14Z"/></svg>',
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6V5Z"/></svg>',
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.2 16.2 4.8 11.8l-1.4 1.4 5.8 5.8L21 7.2l-1.4-1.4-10.4 10.4Z"/></svg>',
  info: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 2a8 8 0 1 1 0 16 8 8 0 0 1 0-16Zm-1 6v6h2v-6h-2Zm0-4v2h2V6h-2Z"/></svg>',
  star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2Z"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12 19 6.4 17.6 5 12 10.6 6.4 5Z"/></svg>',
  back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15.4 5.6 13.99 4.2 6.2 12l7.8 7.8 1.4-1.4L9 12l6.4-6.4Z"/></svg>',
  left: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15.4 5.6 13.99 4.2 6.2 12l7.8 7.8 1.4-1.4L9 12l6.4-6.4Z"/></svg>',
  right: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8.6 5.6 1.4-1.4 7.8 7.8-7.8 7.8-1.4-1.4L15 12 8.6 5.6Z"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5V2L7 6l5 4V7a5 5 0 1 1-4.9 6h-2A7 7 0 1 0 12 5Z"/></svg>',
  link: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.6 13.4a1 1 0 0 1 0-1.4l3.5-3.5a1 1 0 0 1 1.4 1.4l-3.5 3.5a1 1 0 0 1-1.4 0Zm-1.4 1.4a4 4 0 0 1 0-5.6l3.5-3.6a4 4 0 0 1 5.7 5.7l-1.9 1.9-1.4-1.4 1.9-2a2 2 0 0 0-2.8-2.8L10.6 9.6a2 2 0 0 0 0 2.8l-1.4 1.4Zm5.6-1.4a4 4 0 0 1 0 5.6l-3.5 3.6a4 4 0 0 1-5.7-5.7l1.9-1.9 1.4 1.4-1.9 2a2 2 0 0 0 2.8 2.8l5.6-5.6a2 2 0 0 0 0-2.8l1.4-1.4Z"/></svg>',
  film: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 3h16a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Zm1 2v14h14V5H5Zm2 2h2v2H7V7Zm8 0h2v2h-2V7ZM7 11h2v2H7v-2Zm8 0h2v2h-2v-2ZM7 15h2v2H7v-2Zm8 0h2v2h-2v-2Z"/></svg>',
  download: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 3h2v10.2l3.3-3.3 1.4 1.4L12 17l-5.7-5.7 1.4-1.4 3.3 3.3V3ZM5 19h14v2H5v-2Z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7V5Zm6 0h4v14h-4V5Z"/></svg>',
  volume: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4Zm12.5 3a4.5 4.5 0 0 0-2.5-4.03v8.06A4.5 4.5 0 0 0 16.5 12Zm-2.5-8v2.06a6.5 6.5 0 0 1 0 11.88V20a8.5 8.5 0 0 0 0-16Z"/></svg>',
  mute: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4Zm12.3 0-1.4 1.4 1.6 1.6-1.6 1.6 1.4 1.4 1.6-1.6 1.6 1.6 1.4-1.4-1.6-1.6 1.6-1.6-1.4-1.4-1.6 1.6-1.6-1.6Z"/></svg>',
  fullscreen: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h6v2H6v4H4V4Zm10 0h6v6h-2V6h-4V4ZM4 14h2v4h4v2H4v-6Zm14 0h2v6h-6v-2h4v-4Z"/></svg>',
  fullscreenExit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4h2v6H4V8h4V4Zm6 0h2v4h4v2h-6V4ZM4 14h6v6H8v-4H4v-2Zm10 0h6v2h-4v4h-2v-6Z"/></svg>',
  prev: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h2v14H7V5Zm3.5 7 8.5 6V6l-8.5 6Z"/></svg>',
  next: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5h2v14h-2V5ZM13.5 12 5 6v12l8.5-6Z"/></svg>',
  trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3h6l1 2h4v2H4V5h4l1-2Zm-3 6h12l-1 12H7L6 9Zm4 2v8h2v-8h-2Zm4 0v8h2v-8h-2Z"/></svg>',
  search: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 3a7 7 0 1 0 4.24 12.56l4.6 4.6 1.41-1.42-4.6-4.6A7 7 0 0 0 10 3Zm0 2a5 5 0 1 1 0 10 5 5 0 0 1 0-10Z"/></svg>',
  compass: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 2a8 8 0 1 1 0 16 8 8 0 0 1 0-16Zm4.2 3.8-3.1 6.3-6.3 3.1 3.1-6.3 6.3-3.1Z"/></svg>',
  clock: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 2a8 8 0 1 1 0 16 8 8 0 0 1 0-16Zm-1 3v6l5 3 1-1.7-4-2.3V7h-2Z"/></svg>'
}

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------

async function getJson (url, options = {}) {
  let res
  try {
    res = await fetch(url, { ...options, headers: { Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) } })
  } catch {
    throw new Error('Sem conexão com o servidor do EmmanFlix')
  }
  let data = null
  try { data = await res.json() } catch { /* corpo vazio */ }
  if (!res.ok) {
    const err = new Error(data?.message || data?.error || `Erro ${res.status}`)
    err.status = res.status
    err.code = data?.error
    throw err
  }
  return data
}

// ---------------------------------------------------------------------------
// Motor de torrent nativo do app Android (método 2)
// No celular, o app expõe window.EmmanNative; quando presente, o torrent é
// baixado e servido direto no aparelho (127.0.0.1), sem passar pelo servidor.
// ---------------------------------------------------------------------------

let nativeChecked = false
let nativeInfo = null

function nativeEngine () {
  if (!nativeChecked) {
    nativeChecked = true
    try {
      const nb = typeof window !== 'undefined' ? window.EmmanNative : null
      if (nb && typeof nb.version === 'function' && nb.version() === 'native-torrent-1') {
        nativeInfo = { nb, cfg: {} }
      }
    } catch { nativeInfo = null }
  }
  return nativeInfo
}

export function isNativeTorrent () { return Boolean(nativeEngine()) }

export function nativeTorrentConfig () {
  const ne = nativeEngine()
  if (!ne) return null
  try { ne.cfg = JSON.parse(ne.nb.config()) } catch { /* mantém a última config */ }
  return ne.cfg
}

function nativeStreamBase (infoHash, forceServer = false) {
  const ne = forceServer ? null : nativeEngine()
  if (!ne) return ''
  try { return String(ne.nb.streamBase(String(infoHash)) || '') } catch { return '' }
}

// ---------------------------------------------------------------------------
// Downloads para assistir offline (app Android a partir da 1.4.0)
// O botão "Baixar" só aparece quando o app expõe a capacidade offline.
// ---------------------------------------------------------------------------

function nativeOfflineBridge () {
  const ne = nativeEngine()
  if (!ne) return null
  try {
    if (typeof ne.nb.offlineVersion === 'function' && ne.nb.offlineVersion() === 'offline-1') return ne.nb
  } catch { /* sem suporte offline */ }
  return null
}

export function isNativeOffline () { return Boolean(nativeOfflineBridge()) }

// Player nativo (ExoPlayer) e atualização dentro do app: ficam disponíveis no
// app Android a partir da 1.5.0, mesmo quando o motor torrent está desativado.
export function isNativePlayer () {
  try {
    const nb = typeof window !== 'undefined' ? window.EmmanNative : null
    return Boolean(nb && typeof nb.nativePlayerVersion === 'function' && nb.nativePlayerVersion() === 'native-player-1')
  } catch { return false }
}

function appBridge () {
  try {
    const nb = typeof window !== 'undefined' ? window.EmmanNative : null
    if (nb && typeof nb.appVersion === 'function') return nb
  } catch { /* ignora */ }
  return null
}

export function offlineKey (infoHash, fileIdx) {
  const idx = Number.isInteger(fileIdx) ? fileIdx : -1
  return `${String(infoHash || '').toLowerCase()}:${idx}`
}

function offlineCall (method, arg) {
  const nb = nativeOfflineBridge()
  if (!nb) return Promise.reject(new Error('Downloads offline disponíveis apenas no app Android do EmmanFlix.'))
  try {
    const raw = arg === undefined ? nb[method]() : nb[method](arg)
    return Promise.resolve(JSON.parse(raw || '{}'))
  } catch (err) {
    return Promise.reject(new Error(err?.message || 'Falha nos downloads offline.'))
  }
}

export const api = {
  isNativeTorrent,
  isNativeOffline,
  // Baixa o torrent no celular para assistir offline depois (aba "Baixados").
  offlineAdd (body) {
    const nb = nativeOfflineBridge()
    if (!nb) return Promise.reject(new Error('Downloads offline disponíveis apenas no app Android do EmmanFlix.'))
    try {
      return Promise.resolve(JSON.parse(nb.offlineAdd(JSON.stringify(body || {}))))
    } catch (err) {
      return Promise.reject(new Error(err?.message || 'Não foi possível iniciar o download.'))
    }
  },
  offlineList () {
    const nb = nativeOfflineBridge()
    if (!nb) return Promise.resolve({ items: [], freeBytes: 0, engine: false })
    try { return Promise.resolve(JSON.parse(nb.offlineList() || '{}')) } catch { return Promise.resolve({ items: [], freeBytes: 0, engine: false }) }
  },
  offlinePause: (id) => offlineCall('offlinePause', String(id)),
  offlineResume: (id) => offlineCall('offlineResume', String(id)),
  offlineRemove: (id) => offlineCall('offlineRemove', String(id)),
  // Fila "Preparar viagem": adiciona vários episódios, lê e altera as opções
  // (limite de downloads simultâneos, "só no Wi-Fi", "só carregando").
  offlineAddBatch (items) {
    const nb = nativeOfflineBridge()
    if (!nb) return Promise.reject(new Error('Downloads offline disponíveis apenas no app Android do EmmanFlix.'))
    try {
      return Promise.resolve(JSON.parse(nb.offlineAddBatch(JSON.stringify(items || []))))
    } catch (err) {
      return Promise.reject(new Error(err?.message || 'Não foi possível adicionar os downloads.'))
    }
  },
  offlineSettings () {
    const nb = nativeOfflineBridge()
    if (!nb) return Promise.resolve({ ok: false, error: 'Downloads offline disponíveis apenas no app Android do EmmanFlix.' })
    try { return Promise.resolve(JSON.parse(nb.offlineSettings() || '{}')) } catch { return Promise.resolve({ ok: false }) }
  },
  offlineConfigure (patch) {
    const nb = nativeOfflineBridge()
    if (!nb) return Promise.reject(new Error('Downloads offline disponíveis apenas no app Android do EmmanFlix.'))
    try {
      return Promise.resolve(JSON.parse(nb.offlineConfigure(JSON.stringify(patch || {}))))
    } catch (err) {
      return Promise.reject(new Error(err?.message || 'Não foi possível salvar as configurações.'))
    }
  },
  offlinePauseAll: () => offlineCall('offlinePauseAll'),
  // Player nativo (ExoPlayer): abre um stream (URL local do torrent ou URL direta).
  nativePlayerAvailable: isNativePlayer,
  openNativeStream (payload) {
    const nb = appBridge()
    if (!nb || typeof nb.openNativeStream !== 'function') {
      return Promise.reject(new Error('Player nativo disponível apenas no app Android do EmmanFlix.'))
    }
    try {
      return Promise.resolve(JSON.parse(nb.openNativeStream(JSON.stringify(payload || {}))))
    } catch (err) {
      return Promise.reject(new Error(err?.message || 'Não foi possível abrir o player nativo.'))
    }
  },
  // Atualização dentro do app (consulta /api/app/version e baixa o APK).
  appVersion () {
    const nb = appBridge()
    try { return nb ? String(nb.appVersion() || '') : '' } catch { return '' }
  },
  updateStatus () {
    const nb = appBridge()
    if (!nb || typeof nb.updateStatus !== 'function') return null
    try { return JSON.parse(nb.updateStatus() || '{}') } catch { return null }
  },
  checkUpdate () {
    const nb = appBridge()
    if (!nb || typeof nb.checkUpdate !== 'function') {
      return Promise.reject(new Error('Atualização dentro do app disponível apenas no app Android do EmmanFlix.'))
    }
    try { return Promise.resolve(JSON.parse(nb.checkUpdate() || '{}')) } catch (err) {
      return Promise.reject(new Error(err?.message || 'Não foi possível verificar atualizações.'))
    }
  },
  startUpdate () {
    const nb = appBridge()
    if (!nb || typeof nb.startUpdate !== 'function') {
      return Promise.reject(new Error('Atualização dentro do app disponível apenas no app Android do EmmanFlix.'))
    }
    try { return Promise.resolve(JSON.parse(nb.startUpdate() || '{}')) } catch (err) {
      return Promise.reject(new Error(err?.message || 'Não foi possível iniciar a atualização.'))
    }
  },
  nativeConfig: nativeTorrentConfig,
  torrentStreamUrl (infoHash, fileIdx, query = '', forceServer = false) {
    const base = nativeStreamBase(infoHash, forceServer)
    if (base) return `${base}/stream/${fileIdx}${query}`
    return `/api/torrent/${infoHash}/stream/${fileIdx}${query}`
  },
  torrentSubsUrl (infoHash, fileIdx, forceServer = false) {
    const base = nativeStreamBase(infoHash, forceServer)
    if (base) return `${base}/subs/${fileIdx}.vtt`
    return `/api/torrent/${infoHash}/subs/${fileIdx}.vtt`
  },
  getManifests: () => getJson('/api/manifests'),
  // Títulos em pt-BR (dicionário do servidor + tradução automática).
  localizeTitles: (texts) => getJson('/api/localize', { method: 'POST', body: JSON.stringify({ texts }) }),
  getCollections: () => getJson('/api/collections'),
  getCollection: (id) => getJson(`/api/collection?${new URLSearchParams({ id })}`),
  getCatalog (addon, type, id, extra = {}) {
    const parts = []
    for (const [k, v] of Object.entries(extra)) {
      if (v === undefined || v === null || v === '') continue
      parts.push(`${k}=${encodeURIComponent(v)}`)
    }
    const qs = new URLSearchParams({ addon, type, id, extra: parts.join('&') })
    return getJson(`/api/catalog?${qs}`)
  },
  getMeta: (type, id, addon) => getJson(`/api/meta?${new URLSearchParams({ type, id, ...(addon ? { addon } : {}) })}`),
  search: (q) => getJson(`/api/search?${new URLSearchParams({ q })}`),
  getStreams: (type, id) => getJson(`/api/stream?${new URLSearchParams({ type, id })}`),
  // forceServer = true ignora o motor nativo do celular e usa o WebTorrent do
  // servidor (botão "Tentar pelo servidor" quando o aparelho não reproduz o arquivo).
  addTorrent (body, forceServer = false) {
    const ne = forceServer ? null : nativeEngine()
    if (ne) {
      try {
        return Promise.resolve(JSON.parse(ne.nb.addTorrent(JSON.stringify(body || {}))))
      } catch (err) {
        return Promise.reject(new Error(err?.message || 'Não foi possível iniciar o torrent no celular.'))
      }
    }
    return getJson('/api/torrent', { method: 'POST', body: JSON.stringify(body) })
  },
  getTorrent (infoHash, forceServer = false) {
    const ne = forceServer ? null : nativeEngine()
    if (ne) {
      try {
        const status = JSON.parse(ne.nb.torrentStatus(String(infoHash)))
        if (status && status.missing) {
          const err = new Error('Torrent não encontrado')
          err.status = 404
          throw err
        }
        return Promise.resolve(status)
      } catch (err) {
        if (err instanceof Error && err.status) return Promise.reject(err)
        return Promise.reject(new Error(err?.message || 'Falha ao consultar o torrent no celular.'))
      }
    }
    return getJson(`/api/torrent/${infoHash}`)
  },
  removeTorrent (infoHash, forceServer = false) {
    const ne = forceServer ? null : nativeEngine()
    if (ne) {
      try { ne.nb.removeTorrent(String(infoHash)) } catch { /* ignora */ }
      return Promise.resolve({ ok: true })
    }
    return getJson(`/api/torrent/${infoHash}`, { method: 'DELETE' })
  },
  translate: (texts) => getJson('/api/translate', { method: 'POST', body: JSON.stringify({ texts }) }),
  getCertification: (imdb) => getJson(`/api/certification?${new URLSearchParams({ imdb })}`)
}

// Converte o valor do ClassInd ("10", "14", "L"...) em rótulo legível.
export function certLabel (raw) {
  const value = String(raw ?? '').trim()
  if (!value) return ''
  const up = value.toUpperCase()
  if (up === 'L' || up === 'LIVRE' || up === 'FREE') return 'Livre'
  if (/^\d{1,2}$/.test(value)) return `${Number(value)} anos`
  return value
}

// Tradução de textos (sinopses e descrições de episódios) para pt-BR, com
// cache no cliente para não repetir pedidos ao servidor.
const trCache = new Map()
export async function translateTexts (texts) {
  const arr = (Array.isArray(texts) ? texts : [texts]).map((t) => String(t ?? ''))
  const missing = [...new Set(arr.filter((t) => t.trim() && !trCache.has(t)))]
  if (missing.length) {
    try {
      const data = await api.translate(missing)
      const list = Array.isArray(data?.translations) ? data.translations : []
      missing.forEach((t, i) => {
        const val = typeof list[i] === 'string' && list[i].trim() ? list[i] : t
        trCache.set(t, val)
      })
    } catch { /* sem tradução: mantém o texto original */ }
  }
  return arr.map((t) => trCache.get(t) ?? t)
}

// ---------------------------------------------------------------------------
// Imagens do catálogo Metahub
// ---------------------------------------------------------------------------

export function posterUrl (url, size = 'medium') {
  if (!url) return ''
  return url.replace(/\/(poster)\/(small|medium|large)\//, `/$1/${size}/`)
}
export function backdropUrl (url, size = 'large') {
  if (!url) return ''
  return url.replace(/\/(background)\/(small|medium|large)\//, `/$1/${size}/`)
}

// ---------------------------------------------------------------------------
// Armazenamento local (minha lista + progresso)
// ---------------------------------------------------------------------------

const LIST_KEY = 'cl.list.v1'
const PROGRESS_KEY = 'cl.progress.v1'
const MAX_PROGRESS = 300

function readJson (key, fallback) {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    const value = JSON.parse(raw)
    return value ?? fallback
  } catch { return fallback }
}
function writeJson (key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* armazenamento cheio/indisponível */ }
}

export function metaKey (type, id) { return `${type}:${id}` }
export function progressKey (type, id, season, episode) {
  return season !== undefined && episode !== undefined && season !== null ? `${type}:${id}:${season}:${episode}` : `${type}:${id}`
}

export const store = {
  getList () {
    const list = readJson(LIST_KEY, [])
    return Array.isArray(list) ? list : []
  },
  isInList (type, id) {
    return this.getList().some((item) => item.type === type && item.id === id)
  },
  toggleList (item) {
    const list = this.getList()
    const idx = list.findIndex((x) => x.type === item.type && x.id === item.id)
    if (idx >= 0) {
      list.splice(idx, 1)
      writeJson(LIST_KEY, list)
      return false
    }
    list.unshift({ type: item.type, id: item.id, name: item.name, poster: item.poster || '', background: item.background || '', addedAt: Date.now() })
    writeJson(LIST_KEY, list)
    return true
  },
  getProgress () {
    const data = readJson(PROGRESS_KEY, {})
    return data && typeof data === 'object' ? data : {}
  },
  getProgressFor (key) {
    return this.getProgress()[key] || null
  },
  saveProgress (entry) {
    const data = this.getProgress()
    data[entry.key] = { ...entry, updatedAt: Date.now() }
    const keys = Object.keys(data)
    if (keys.length > MAX_PROGRESS) {
      keys.sort((a, b) => (data[a].updatedAt || 0) - (data[b].updatedAt || 0))
      for (const k of keys.slice(0, keys.length - MAX_PROGRESS)) delete data[k]
    }
    writeJson(PROGRESS_KEY, data)
  },
  removeProgress (key) {
    const data = this.getProgress()
    if (key in data) { delete data[key]; writeJson(PROGRESS_KEY, data) }
  },
  // Renomeia itens salvos (Minha Lista e histórico) quando o título em inglês
  // passa a ter uma versão em pt-BR. `map` = { nomeAntigo: nomeNovo }.
  renameItems (map) {
    if (!map || typeof map !== 'object') return
    let changedList = false
    const list = this.getList()
    for (const item of list) {
      const next = map[item?.name]
      if (next && next !== item.name) { item.name = next; changedList = true }
    }
    if (changedList) writeJson(LIST_KEY, list)
    let changedProgress = false
    const progress = this.getProgress()
    for (const entry of Object.values(progress)) {
      const next = map[entry?.name]
      if (next && next !== entry.name) { entry.name = next; changedProgress = true }
    }
    if (changedProgress) writeJson(PROGRESS_KEY, progress)
  },
  // Um item por título (o episódio mais recente), para a fileira "Continuar assistindo".
  continueWatching () {
    const data = Object.values(this.getProgress())
    const byTitle = new Map()
    for (const entry of data) {
      if (!entry || !entry.duration || entry.finished) continue
      const ratio = entry.currentTime / entry.duration
      if (entry.currentTime < 15 || ratio >= 0.97) continue
      const prev = byTitle.get(entry.metaKey)
      if (!prev || entry.updatedAt > prev.updatedAt) byTitle.set(entry.metaKey, entry)
    }
    return [...byTitle.values()].sort((a, b) => b.updatedAt - a.updatedAt)
  }
}

// ---------------------------------------------------------------------------
// Utilitários de apresentação
// ---------------------------------------------------------------------------

export function fmtTime (seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const s = Math.floor(seconds % 60)
  const m = Math.floor((seconds / 60) % 60)
  const h = Math.floor(seconds / 3600)
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`
}

export function fmtDuration (seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return ''
  const total = Math.round(seconds)
  const h = Math.floor(total / 3600)
  const m = Math.round((total % 3600) / 60)
  if (h > 0) return m > 0 ? `${h}h ${m}min` : `${h}h`
  return `${Math.max(1, m)}min`
}

export function fmtBytes (bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let v = bytes
  let i = 0
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++ }
  return `${v >= 100 || i < 2 ? Math.round(v) : v.toFixed(1)} ${units[i]}`
}

export function extFromName (name) {
  const m = /\.([A-Za-z0-9]{2,5})$/.exec(String(name || '').trim())
  return m ? m[1].toLowerCase() : ''
}

export function yearOf (meta) {
  const raw = meta?.releaseInfo || meta?.year || ''
  const m = /\b(19|20)\d{2}\b/.exec(String(raw))
  return m ? m[0] : String(raw).slice(0, 4)
}

// Normaliza as informações de um stream vindo de qualquer addon.
export function parseStream (stream) {
  const nameLines = String(stream.name || '').split('\n').map((s) => s.trim()).filter(Boolean)
  const titleLines = String(stream.title || '').split('\n').map((s) => s.trim()).filter(Boolean)
  const addonName = (stream._addon || nameLines[0] || 'Addon').replace(/\s*\n\s*/g, ' ').trim()
  let quality = nameLines.length > 1 ? nameLines.slice(1).join(' ') : (nameLines[0] || 'Fonte')
  if (nameLines.length > 1 && /^torrentio$/i.test(nameLines[0])) quality = nameLines.slice(1).join(' ')
  quality = quality.replace(/\s*\|\s*/g, ' · ').replace(/\s+/g, ' ').trim()
  const label = quality.length > 18 ? quality.slice(0, 17).trim() + '…' : quality || 'Fonte'
  const filename = stream.behaviorHints?.filename || ''
  let ext = extFromName(filename)
  if (!ext) {
    // Alguns addons colocam o nome do arquivo na 2ª/3ª linha do título.
    for (const line of titleLines.slice(1)) {
      const e = extFromName(line.replace(/\s+/g, '.'))
      if (e) { ext = e; break }
    }
  }
  const main = titleLines[0] || filename || addonName
  const details = titleLines.slice(1).join(' ')
  const isTorrent = Boolean(stream.infoHash)
  const isDirectUrl = !isTorrent && typeof stream.url === 'string' && stream.url
  return {
    raw: stream,
    addonName,
    label: label || 'Fonte',
    main,
    details,
    ext,
    infoHash: stream.infoHash ? String(stream.infoHash).toLowerCase() : '',
    fileIdx: Number.isInteger(stream.fileIdx) ? stream.fileIdx : null,
    url: isDirectUrl ? stream.url : '',
    filename,
    isTorrent,
    isDirectUrl
  }
}

// ---------------------------------------------------------------------------
// Toasts
// ---------------------------------------------------------------------------

export function toast (message, type = '') {
  const root = document.getElementById('toast-root')
  if (!root) return
  const el = document.createElement('div')
  el.className = `toast ${type}`
  el.textContent = message
  root.appendChild(el)
  setTimeout(() => {
    el.classList.add('out')
    setTimeout(() => el.remove(), 320)
  }, 3200)
}

export function debounce (fn, ms) {
  let timer = null
  return (...args) => {
    clearTimeout(timer)
    timer = setTimeout(() => fn(...args), ms)
  }
}
