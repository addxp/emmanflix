// EmmanFlix — servidor de streaming pessoal (sem anúncios, sem rastreadores).
// Catálogo via addons compatíveis com o protocolo Stremio (Cinemeta por padrão),
// fontes via addons de stream (Torrentio por padrão) e reprodução P2P com WebTorrent.
//
// O streaming usa uma janela deslizante de peças em memória (stream-engine.js):
// nada de baixar o torrent inteiro para o disco. MKV/AVI/TS etc. são remuxados
// ou transcodificados ao vivo pelo ffmpeg embutido (ffmpeg-static).
// Sinopses em inglês são traduzidas para pt-BR automaticamente (translate.js).

import http from 'node:http'
import crypto from 'node:crypto'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import WebTorrent from 'webtorrent'
import ffmpegStatic from 'ffmpeg-static'
import { StreamStore, createPieceStream, scheduleEvict } from './stream-engine.js'
import { createTranslator } from './translate.js'
import { createTitleLocalizer } from './titles.js'
import { COLLECTIONS } from './collections.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PUBLIC_DIR = path.join(__dirname, 'public')
const DATA_DIR = path.join(__dirname, 'data')
const CONFIG_FILE = path.join(__dirname, 'config.json')
// Avisos/notificações do app Android (o app consulta /api/notify; sem FCM).
const ANNOUNCE_FILE = process.env.ANNOUNCE_FILE || path.join(__dirname, 'announcements.json')
const VERSION = '1.3.0'

const DEFAULT_CONFIG = {
  port: 3000,
  host: '127.0.0.1',
  // URLs completas de manifest.json de addons no protocolo Stremio.
  // O Torrentio aceita filtros no caminho: aqui pedimos fontes com áudio em
  // português primeiro e ordenadas por número de seeds (mais rápidas de baixar).
  addons: [
    'https://v3-cinemeta.strem.io/manifest.json',
    'https://torrentio.strem.fun/sort=seeders|language=portuguese/manifest.json'
  ],
  // Caminho de um ffmpeg próprio (opcional). Se vazio, usa o embutido (ffmpeg-static) ou o do sistema.
  ffmpegPath: '',
  // Torrents sem uso são removidos após N minutos (o buffer em memória é liberado junto).
  torrentIdleMinutes: 30,
  // Quantidade de MB baixados adiantados em relação ao ponto de reprodução (buffer em RAM).
  streamBufferMB: 64,
  // Traduzir automaticamente sinopses/títulos de episódios para pt-BR.
  translate: true,
  translateTarget: 'pt-BR'
}

// ---------------------------------------------------------------------------
// Configuração
// ---------------------------------------------------------------------------

async function loadConfig () {
  let parsed = null
  try {
    parsed = JSON.parse(await fsp.readFile(CONFIG_FILE, 'utf8'))
  } catch { parsed = null }

  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    let addons = Array.isArray(parsed.addons) && parsed.addons.length ? parsed.addons.slice() : DEFAULT_CONFIG.addons.slice()
    let migrated = false
    // Atualiza automaticamente o Torrentio "puro" (gerado por versões antigas)
    // para a versão que prioriza áudio em português e ordena por seeds.
    const legacyTorrentio = new Set([
      'https://torrentio.strem.fun/manifest.json',
      'https://torrentio.strem.fun/'
    ])
    addons = addons.map((url) => {
      if (legacyTorrentio.has(String(url).trim())) {
        migrated = true
        return DEFAULT_CONFIG.addons[1]
      }
      return url
    })
    const merged = {
      ...DEFAULT_CONFIG,
      ...parsed,
      addons
    }
    const missing = Object.keys(DEFAULT_CONFIG).filter((k) => !(k in parsed))
    if (missing.length || migrated) {
      // acrescenta opções novas ao arquivo do usuário sem sobrescrever as existentes
      fsp.writeFile(CONFIG_FILE, JSON.stringify(merged, null, 2) + '\n', 'utf8').catch(() => {})
    }
    return merged
  }

  try {
    await fsp.writeFile(CONFIG_FILE, JSON.stringify(DEFAULT_CONFIG, null, 2) + '\n', 'utf8')
  } catch { /* sem permissão de escrita: segue com padrões */ }
  return { ...DEFAULT_CONFIG }
}

const config = await loadConfig()
const PORT = Number(process.env.PORT || config.port || 3000)
const HOST = process.env.HOST || config.host || '127.0.0.1'
const IDLE_MS = Math.max(1, Number(config.torrentIdleMinutes) || 30) * 60 * 1000
const AHEAD_BYTES = Math.max(8, Number(process.env.STREAM_BUFFER_MB || config.streamBufferMB) || 64) * 1024 * 1024

await fsp.mkdir(DATA_DIR, { recursive: true })

const translator = createTranslator({
  cacheFile: path.join(DATA_DIR, 'translations.json'),
  target: config.translateTarget || 'pt-BR',
  enabled: config.translate !== false
})

// Títulos em pt-BR: dicionário local (titles.js) + tradução automática em cache
// (data/titles.json). Aplicado nas respostas de catálogo, meta, busca e coleções.
const titleLocalizer = createTitleLocalizer({
  translator,
  cacheFile: path.join(DATA_DIR, 'titles.json'),
  enabled: config.translate !== false
})

// ---------------------------------------------------------------------------
// Classificação indicativa (ClassInd) via Wikidata, com cache em memória/disco
// ---------------------------------------------------------------------------

const CERT_FILE = path.join(DATA_DIR, 'certifications.json')
const CERT_TTL = 30 * 24 * 60 * 60 * 1000
let certCache = {}
try {
  const parsed = JSON.parse(await fsp.readFile(CERT_FILE, 'utf8'))
  if (parsed && typeof parsed === 'object') certCache = parsed
} catch { certCache = {} }
let certSaveTimer = null
function saveCertCache () {
  clearTimeout(certSaveTimer)
  certSaveTimer = setTimeout(() => {
    fsp.writeFile(CERT_FILE, JSON.stringify(certCache, null, 2)).catch(() => {})
  }, 600)
}
async function fetchCertification (imdbId) {
  const cached = certCache[imdbId]
  if (cached && Date.now() - (cached.at || 0) < CERT_TTL) return cached
  const sparql = `SELECT ?valLabel WHERE { ?item wdt:P345 "${imdbId}" ; wdt:P3216 ?val . SERVICE wikibase:label { bd:serviceParam wikibase:language "pt,en". } } LIMIT 1`
  const target = 'https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(sparql)
  try {
    const res = await fetch(target, {
      signal: AbortSignal.timeout(7000),
      headers: { Accept: 'application/sparql-results+json', 'User-Agent': `EmmanFlix/${VERSION} (streaming pessoal)` }
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = await res.json()
    const binding = data?.results?.bindings?.[0]
    const raw = binding?.valLabel?.value ?? ''
    const rating = raw && !/^https?:\/\//i.test(raw) ? String(raw).trim().slice(0, 12) : null
    const entry = { rating, at: Date.now() }
    certCache[imdbId] = entry
    saveCertCache()
    return entry
  } catch (err) {
    // Falha de rede: guarda por 6 h para não repetir a consulta a cada abertura.
    const entry = { rating: null, at: Date.now() - CERT_TTL + 6 * 60 * 60 * 1000, error: err.message }
    certCache[imdbId] = entry
    return entry
  }
}

// ---------------------------------------------------------------------------
// Utilidades HTTP / rede
// ---------------------------------------------------------------------------

function json (res, status, data) {
  if (res.headersSent) { try { res.end() } catch {} return }
  const body = JSON.stringify(data)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body)
  })
  res.end(body)
}

function fail (res, status, error, message) {
  json(res, status, { error, message: message || error })
}

function readJson (req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (c) => {
      size += c.length
      if (size > limit) { reject(new Error('payload muito grande')); req.destroy(); return }
      chunks.push(c)
    })
    req.on('end', () => {
      if (!chunks.length) { resolve({}); return }
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))) } catch { reject(new Error('JSON inválido')) }
    })
    req.on('error', reject)
  })
}

// ---------------------------------------------------------------------------
// Avisos/notificações do app Android
// O app mantém um serviço em primeiro plano consultando GET /api/notify e
// mostra os itens novos como notificação de prioridade máxima. Sem FCM.
// announcements.json (na raiz do projeto) é a fonte dos avisos; o endpoint
// POST /api/notify/send (opcional, exige NOTIFY_ADMIN_TOKEN no ambiente)
// acrescenta um aviso sem precisar de deploy.
// ---------------------------------------------------------------------------

const notifyDevices = new Map()
let announceCache = { mtimeMs: -1, size: -1, data: { seq: 0, items: [] } }

function normalizeAnnouncement (raw) {
  if (!raw || typeof raw !== 'object') return null
  const id = Number(raw.id)
  const title = String(raw.title ?? '').trim().slice(0, 160)
  const body = String(raw.body ?? '').trim().slice(0, 1200)
  if (!Number.isFinite(id) || id <= 0 || !title || !body) return null
  const priority = ['max', 'high', 'normal'].includes(raw.priority) ? raw.priority : 'max'
  return {
    id: Math.floor(id),
    title,
    body,
    priority,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
    expiresAt: raw.expiresAt || null,
    active: raw.active !== false
  }
}

async function loadAnnouncements () {
  try {
    const stat = await fsp.stat(ANNOUNCE_FILE)
    if (stat.mtimeMs === announceCache.mtimeMs && stat.size === announceCache.size) return announceCache.data
    const parsed = JSON.parse(await fsp.readFile(ANNOUNCE_FILE, 'utf8'))
    const rawItems = Array.isArray(parsed?.items) ? parsed.items : []
    const items = rawItems.map(normalizeAnnouncement).filter(Boolean).sort((a, b) => a.id - b.id)
    const maxId = items.reduce((m, it) => Math.max(m, it.id), 0)
    const seq = Math.max(Number(parsed?.seq) || 0, maxId)
    announceCache = { mtimeMs: stat.mtimeMs, size: stat.size, data: { seq, items } }
    return announceCache.data
  } catch (err) {
    if (err && err.code !== 'ENOENT') console.warn('[notify] falha ao ler avisos:', err.message)
    return announceCache.data
  }
}

async function writeAnnouncements (data) {
  const tmp = ANNOUNCE_FILE + '.tmp'
  const payload = JSON.stringify({ version: 1, seq: data.seq, items: data.items }, null, 2) + '\n'
  await fsp.writeFile(tmp, payload, 'utf8')
  await fsp.rename(tmp, ANNOUNCE_FILE)
  announceCache = { mtimeMs: -1, size: -1, data: { seq: data.seq, items: data.items } }
}

function isAnnouncementExpired (item, now) {
  if (!item || item.active === false) return true
  if (!item.expiresAt) return false
  const t = typeof item.expiresAt === 'number' ? item.expiresAt : Date.parse(item.expiresAt)
  return Number.isFinite(t) && now > t
}

function publicAnnouncement (item) {
  return { id: item.id, title: item.title, body: item.body, priority: item.priority, createdAt: item.createdAt, expiresAt: item.expiresAt || null }
}

function validDeviceId (device) {
  return /^[A-Za-z0-9._-]{8,64}$/.test(String(device || ''))
}

function touchNotifyDevice (device, url) {
  const now = Date.now()
  let dev = notifyDevices.get(device)
  if (!dev) {
    if (notifyDevices.size >= 5000) {
      let oldestKey = null
      let oldest = Infinity
      for (const [k, v] of notifyDevices) {
        if (v.lastSeenAt < oldest) { oldest = v.lastSeenAt; oldestKey = k }
      }
      if (oldestKey) notifyDevices.delete(oldestKey)
    }
    dev = { device, firstSeenAt: now, lastSeenAt: now, lastAckId: 0, ackedAt: 0, polls: 0, app: '', model: '' }
    notifyDevices.set(device, dev)
  }
  dev.lastSeenAt = now
  dev.polls++
  dev.app = String(url.searchParams.get('app') || '').slice(0, 24)
  dev.model = String(url.searchParams.get('model') || '').slice(0, 48)
}

function notifyAdminAuthorized (req, url) {
  const expected = String(process.env.NOTIFY_ADMIN_TOKEN || '')
  if (expected.length < 8) return false
  let given = ''
  const header = String(req.headers.authorization || '')
  if (header.toLowerCase().startsWith('bearer ')) given = header.slice(7).trim()
  if (!given) given = String(req.headers['x-admin-token'] || '')
  if (!given) given = String(url.searchParams.get('token') || '')
  if (!given) return false
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  if (a.length !== b.length) return false
  try { return crypto.timingSafeEqual(a, b) } catch { return false }
}

async function fetchJson (url, timeout = 15000) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(timeout),
    headers: { Accept: 'application/json', 'User-Agent': `EmmanFlix/${VERSION}` }
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return await res.json()
}

// Cache simples em memória para respostas de addons.
const cache = new Map()
const CACHE_MAX = 400
function cacheGet (key) {
  const item = cache.get(key)
  if (!item) return undefined
  if (Date.now() > item.exp) { cache.delete(key); return undefined }
  return item.value
}
function cacheSet (key, value, ttlMs) {
  if (cache.size >= CACHE_MAX) {
    const oldest = cache.keys().next().value
    cache.delete(oldest)
  }
  cache.set(key, { value, exp: Date.now() + ttlMs })
}

// ---------------------------------------------------------------------------
// Addons (protocolo Stremio)
// ---------------------------------------------------------------------------

let addons = []

async function loadAddons () {
  const list = []
  for (const rawUrl of config.addons) {
    try {
      const trimmed = String(rawUrl).trim().replace(/\/+$/, '')
      const manifestUrl = trimmed.endsWith('/manifest.json') ? trimmed : `${trimmed}/manifest.json`
      const base = manifestUrl.replace(/\/manifest\.json$/, '')
      const manifest = await fetchJson(manifestUrl, 20000)
      if (!manifest || !manifest.id) throw new Error('manifesto inválido')
      list.push({ base, manifest })
      console.log(`[addons] carregado: ${manifest.name || base}`)
    } catch (err) {
      console.warn(`[addons] falha ao carregar ${rawUrl}: ${err.message}`)
    }
  }
  addons = list
}

function supportsResource (manifest, name, type) {
  const resources = manifest.resources || []
  return resources.some((r) => {
    if (typeof r === 'string') return r === name
    if (!r || r.name !== name) return false
    if (type && Array.isArray(r.types) && r.types.length && !r.types.includes(type)) return false
    return true
  })
}

function findCatalogWithExtra (manifest, type, extraName) {
  const catalogs = manifest.catalogs || []
  return catalogs.find((c) => {
    if (c.type !== type) return false
    const supported = c.extraSupported || (c.extra || []).map((e) => e.name)
    return Array.isArray(supported) && supported.includes(extraName)
  })
}

function validType (t) { return t === 'movie' || t === 'series' }
function validId (id) { return typeof id === 'string' && /^[A-Za-z0-9:_-]{1,120}$/.test(id) }

function addonForMeta (type = 'movie') {
  const candidates = addons.filter((a) => supportsResource(a.manifest, 'meta', type))
  return candidates.find((a) => /cinemeta/i.test(a.base)) || candidates[0] || null
}

async function mapLimit (items, limit, fn) {
  const out = new Array(items.length)
  let next = 0
  async function worker () {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i], i)
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker))
  return out
}

async function localizeCatalogPayload (data) {
  if (!data || !Array.isArray(data.metas)) return data
  return { ...data, metas: await titleLocalizer.localizeMetas(data.metas) }
}

// ---------------------------------------------------------------------------
// WebTorrent + ffmpeg
// ---------------------------------------------------------------------------

const client = new WebTorrent()
const torrents = new Map() // infoHash -> entry

const DEFAULT_TRACKERS = [
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://open.stealth.si:80/announce',
  'udp://tracker.torrent.eu.org:451/announce',
  'udp://exodus.desync.com:6969/announce',
  'udp://open.demonii.com:1337/announce',
  'udp://tracker.qu.ax:6969/announce',
  'udp://tracker.theoks.net:6969/announce',
  'udp://tracker.tiny-vps.com:6969/announce',
  'udp://explodie.org:6969/announce',
  'udp://tracker.dler.org:6969/announce',
  'http://tracker.openbittorrent.com:80/announce',
  'http://tracker.opentrackr.org:1337/announce'
]

const VIDEO_EXTS = ['mp4', 'm4v', 'webm', 'mkv', 'avi', 'mov', 'ts', 'm2ts', 'wmv', 'flv', 'mpg', 'mpeg', 'ogv', '3gp']
// MKV entra como "direto" porque o player nativo da TV webOS (e o ExoPlayer no
// Android) decodifica Matroska; os players de navegador pedem ?mode=remux.
const DIRECT_EXTS = new Set(['mp4', 'm4v', 'webm', 'mov', 'ogv', 'mkv'])
// Formatos em que o ffmpeg pode precisar reler o arquivo pelo endpoint de Range
// (moov no fim do MP4/MOV); MKV tem metadados no início e vai por pipe.
const HTTP_INPUT_EXTS = new Set(['mp4', 'm4v', 'webm', 'mov', 'ogv'])
const SUB_EXTS = new Set(['srt', 'vtt'])

// HLS (MPEG-TS) para a TV: o player nativo do webOS não lida bem com MP4
// fragmentado em pipe, mas toca HLS nativo. O ffmpeg gera uma playlist ao vivo
// com janela deslizante em pasta temporária. O avanço do ffmpeg é limitado por
// backpressure na entrada (só produz alguns segmentos além do segmento que o
// player pediu), então o disco fica limitado e pausar o vídeo não perde o ponto.
const HLS_TIME = 2
// Janela pequena: em remux com GOP longo cada segmento pode ser grande (vídeo
// de alto bitrate); 6 segmentos de playlist + no máximo 2 à frente limitam o
// uso de disco temporário sem tirar a folga que players HLS nativos precisam.
const HLS_LIST_SIZE = 6
const HLS_AHEAD_SEGMENTS = 2
const HLS_START_TIMEOUT_MS = 45000
const HLS_IDLE_MS = 120 * 1000
const HLS_PAUSED_IDLE_MS = 20 * 60 * 1000
const HLS_KEEP_MS = 3 * 60 * 1000

const MIME = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  ogv: 'video/ogg',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo',
  ts: 'video/mp2t',
  m2ts: 'video/mp2t',
  wmv: 'video/x-ms-wmv',
  flv: 'video/x-flv',
  mpg: 'video/mpeg',
  mpeg: 'video/mpeg',
  '3gp': 'video/3gpp'
}

function extOf (name) {
  return path.extname(String(name || '')).slice(1).toLowerCase()
}

let ffmpeg = { available: false, path: null, version: null, source: null }

function probeFfmpeg (bin) {
  return new Promise((resolve) => {
    let done = false
    const finish = (value) => { if (!done) { done = true; resolve(value) } }
    let child
    try {
      child = spawn(bin, ['-version'], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
    } catch { finish({ ok: false, version: null }); return }
    let out = ''
    child.stdout.on('data', (d) => { if (out.length < 400) out += d.toString() })
    child.on('error', () => finish({ ok: false, version: null }))
    child.on('close', (code) => finish({ ok: code === 0, version: out.split(/\r?\n/)[0]?.trim() || null }))
    setTimeout(() => { try { child.kill() } catch {} finish({ ok: false, version: null }) }, 8000).unref?.()
  })
}

async function detectFfmpeg () {
  const candidates = []
  if (config.ffmpegPath) candidates.push({ path: config.ffmpegPath, source: 'config' })
  if (ffmpegStatic) candidates.push({ path: ffmpegStatic, source: 'bundled' })
  candidates.push({ path: 'ffmpeg', source: 'system' })
  for (const candidate of candidates) {
    if (candidate.source !== 'system' && !fs.existsSync(candidate.path)) continue
    const result = await probeFfmpeg(candidate.path)
    if (result.ok) {
      ffmpeg = { available: true, path: candidate.path, version: result.version, source: candidate.source }
      return
    }
  }
  ffmpeg = { available: false, path: null, version: null, source: null }
}

function pickMainFile (files) {
  let best = -1
  let bestSize = -1
  for (let i = 0; i < files.length; i++) {
    const ext = extOf(files[i].name)
    if (VIDEO_EXTS.includes(ext) && files[i].length > bestSize) { best = i; bestSize = files[i].length }
  }
  if (best === -1) {
    for (let i = 0; i < files.length; i++) {
      if (files[i].length > bestSize) { best = i; bestSize = files[i].length }
    }
  }
  return best
}

function statusPayload (entry) {
  const torrent = entry.torrent
  const base = {
    infoHash: entry.infoHash,
    ready: false,
    error: entry.error || null,
    streamError: entry.streamError || null,
    streamFinished: Boolean(entry.streamFinished),
    ffmpeg: { available: ffmpeg.available }
  }
  if (!torrent) return base
  const ready = Boolean(torrent.ready) && Array.isArray(torrent.files) && torrent.files.length > 0
  if (!ready) {
    return {
      ...base,
      name: torrent.name || entry.name || null,
      numPeers: torrent.numPeers || 0,
      downloaded: torrent.downloaded || 0,
      downloadSpeed: torrent.downloadSpeed || 0,
      progress: 0
    }
  }
  const files = torrent.files.map((f, index) => ({
    index,
    name: f.name,
    length: f.length,
    ext: extOf(f.name)
  }))
  let selected = entry.selectedFileIdx
  if (!Number.isInteger(selected) || selected < 0 || selected >= files.length) {
    selected = pickMainFile(torrent.files)
    entry.selectedFileIdx = selected
  }
  return {
    ...base,
    ready: true,
    error: entry.error || null,
    streamError: entry.streamError || null,
    streamFinished: Boolean(entry.streamFinished),
    name: torrent.name,
    infoHash: torrent.infoHash,
    length: torrent.length,
    downloaded: torrent.downloaded,
    uploaded: torrent.uploaded,
    downloadSpeed: torrent.downloadSpeed,
    uploadSpeed: torrent.uploadSpeed,
    numPeers: torrent.numPeers,
    selectedFileIdx: selected,
    selectedFile: files[selected] || null,
    streams: entry.streams.size,
    bufferedBytes: torrent._clStore ? torrent._clStore.bytes : 0,
    files
  }
}

function ensureTorrent (body) {
  const infoHash = String(body.infoHash || '').toLowerCase()
  if (!/^[a-f0-9]{40}$/.test(infoHash)) return { error: 'infoHash inválido' }
  const requestedIdx = Number.isInteger(body.fileIdx) && body.fileIdx >= 0 ? body.fileIdx : null
  const existing = torrents.get(infoHash)
  if (existing) {
    existing.lastAccess = Date.now()
    if (requestedIdx !== null) existing.selectedFileIdx = requestedIdx
    if (existing.error && existing.torrent && !existing.torrent.ready) existing.error = null
    return { entry: existing }
  }

  const trackers = []
  const seen = new Set()
  for (const source of Array.isArray(body.trackers) ? body.trackers : []) {
    const t = String(source).replace(/^tracker:/, '').trim()
    if (!t || seen.has(t)) continue
    seen.add(t)
    trackers.push(t)
  }
  for (const t of DEFAULT_TRACKERS) {
    if (!seen.has(t)) { seen.add(t); trackers.push(t) }
  }
  let magnet = `magnet:?xt=urn:btih:${infoHash}`
  for (const t of trackers) magnet += `&tr=${encodeURIComponent(t)}`
  const dn = typeof body.name === 'string' ? body.name.replace(/[\r\n]+/g, ' ').slice(0, 200) : ''
  if (dn) magnet += `&dn=${encodeURIComponent(dn)}`

  const entry = {
    infoHash,
    torrent: null,
    selectedFileIdx: requestedIdx,
    activeStreams: 0,
    streams: new Set(), // leitores ativos (janelas de peças em memória)
    lastAccess: Date.now(),
    addedAt: Date.now(),
    error: null,
    streamError: null,
    streamFinished: false,
    name: dn || null,
    hlsSessions: new Map(), // token -> sessão HLS (ffmpeg + segmentos temporários)
    cleaned: false,
    _evictScheduled: false
  }
  torrents.set(infoHash, entry)

  ;(async () => {
    try {
      // Store em RAM + nenhuma seleção inicial: só baixamos as peças que o player pedir.
      const torrent = client.add(magnet, { store: StreamStore, storeCacheSlots: 0, deselect: true })
      entry.torrent = torrent
      torrent.on('error', (err) => {
        entry.error = err?.message || 'erro no torrent'
        console.warn(`[torrent] ${infoHash}: ${entry.error}`)
      })
      torrent.on('metadata', () => { entry.error = null })
      // Peças que chegarem sem leitor interessado (pedidos atrasados) são descartadas.
      torrent.on('verified', () => scheduleEvict(entry))
    } catch (err) {
      entry.error = err?.message || 'não foi possível iniciar o torrent'
      console.warn(`[torrent] ${infoHash}: ${entry.error}`)
    }
  })()

  return { entry }
}

function destroyEntry (entry) {
  if (entry.cleaned) return
  entry.cleaned = true
  if (torrents.get(entry.infoHash) === entry) torrents.delete(entry.infoHash)
  if (entry.hlsSessions && entry.hlsSessions.size) {
    for (const session of [...entry.hlsSessions.values()]) endHlsSession(entry, session)
  }
  for (const reader of [...entry.streams]) {
    try { reader.cancelWait?.() } catch {}
  }
  entry.streams.clear()
  try {
    if (entry.torrent) entry.torrent.destroy({ destroyStore: true }, () => {})
  } catch { /* ignora */ }
}

// Remove torrents ociosos para liberar memória/conexões.
setInterval(() => {
  const now = Date.now()
  for (const entry of [...torrents.values()]) {
    if (entry.activeStreams > 0) continue
    if (now - entry.lastAccess > IDLE_MS) {
      console.log(`[torrent] removendo ocioso: ${entry.infoHash}`)
      destroyEntry(entry)
    }
  }
}, 5 * 60 * 1000).unref()

// ---------------------------------------------------------------------------
// Streaming (janela deslizante em memória)
// ---------------------------------------------------------------------------

function parseRange (header, size) {
  if (!header) return { start: 0, end: size - 1, partial: false }
  const match = /^bytes=(\d*)-(\d*)$/.exec(String(header).trim())
  if (!match) return null
  if (match[1] === '' && match[2] === '') return null
  let start
  let end
  if (match[1] === '') {
    const suffix = parseInt(match[2], 10)
    if (!suffix) return null
    start = Math.max(0, size - suffix)
    end = size - 1
  } else {
    start = parseInt(match[1], 10)
    end = match[2] === '' ? size - 1 : Math.min(parseInt(match[2], 10), size - 1)
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) return null
  return { start, end, partial: true }
}

function writeChunk (res, chunk) {
  return new Promise((resolve) => {
    if (res.destroyed || res.writableEnded) { resolve(false); return }
    if (res.write(chunk)) { resolve(true); return }
    const onDrain = () => { cleanup(); resolve(true) }
    const onClose = () => { cleanup(); resolve(false) }
    const cleanup = () => {
      res.removeListener('drain', onDrain)
      res.removeListener('close', onClose)
    }
    res.once('drain', onDrain)
    res.once('close', onClose)
  })
}

async function streamDirect (req, res, entry, file, ext) {
  const size = file.length
  const range = parseRange(req.headers.range, size)
  if (!range) {
    res.writeHead(416, { 'Content-Range': `bytes */${size}`, 'Content-Type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({ error: 'range_invalido' }))
    return
  }
  const headers = {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': range.end - range.start + 1,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  }
  if (range.partial) headers['Content-Range'] = `bytes ${range.start}-${range.end}/${size}`

  entry.activeStreams++
  entry.lastAccess = Date.now()
  let finished = false
  const done = () => {
    if (finished) return
    finished = true
    entry.activeStreams = Math.max(0, entry.activeStreams - 1)
    entry.lastAccess = Date.now()
  }

  entry.streamError = null
  entry.streamFinished = false
  const stream = createPieceStream(entry, file, range.start, range.end, { priority: 0, aheadBytes: AHEAD_BYTES })
  const onClose = () => { try { stream.destroy(new Error('Cliente desconectou')) } catch {} }
  res.on('close', onClose)
  let started = false
  try {
    for await (const chunk of stream) {
      if (res.destroyed) break
      if (!started) {
        started = true
        res.writeHead(range.partial ? 206 : 200, headers)
      }
      const ok = await writeChunk(res, chunk)
      if (!ok) break
    }
    if (started && !res.writableEnded) {
      if (range.end >= size - 1) entry.streamFinished = true
      res.end()
    }
    if (!started && !res.destroyed && !res.headersSent) {
      entry.streamError = 'Nenhum dado foi recebido dos peers.'
      fail(res, 502, 'stream_vazio', entry.streamError)
    }
  } catch (err) {
    const message = err?.message || 'Falha ao baixar os dados do torrent.'
    const clientGone = message === 'Cliente desconectou'
    if (!clientGone) entry.streamError = message
    if (!started && !res.headersSent && !res.destroyed) {
      fail(res, 502, 'stream_falhou', message)
    } else if (!res.destroyed) res.destroy()
  } finally {
    res.removeListener('close', onClose)
    try { stream.destroy() } catch {}
    done()
  }
}

async function streamWithFfmpeg (req, res, entry, file, mode, fileIdx) {
  if (!ffmpeg.available) {
    fail(res, 415, 'ffmpeg_missing', 'O navegador não reproduz este formato e o ffmpeg não está disponível.')
    return
  }
  // MP4/MOV/WebM forçados a transcodificar (ex.: HEVC/AC3 dentro de .mp4) podem
  // ter o átomo "moov" no fim do arquivo, e o ffmpeg não consegue ler isso por
  // pipe. Nesses casos ele lê o próprio arquivo pelo endpoint de Range em
  // 127.0.0.1: busca o moov no fim e depois volta para o começo do mdat.
  const port = server.address() && server.address().port
  const useHttpInput = mode === 'transcode' && HTTP_INPUT_EXTS.has(extOf(file.name)) && !!port && Number.isInteger(fileIdx)
  const inputUrl = `http://127.0.0.1:${port}/api/torrent/${entry.infoHash}/stream/${fileIdx}`
  const args = [
    '-hide_banner', '-loglevel', 'error', '-nostdin',
    '-i', useHttpInput ? inputUrl : 'pipe:0',
    '-map', '0:v:0?', '-map', '0:a:0?', '-sn', '-dn'
  ]
  if (mode === 'transcode') {
    args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p')
  } else {
    args.push('-c:v', 'copy')
  }
  args.push(
    '-c:a', 'aac', '-b:a', '192k', '-ac', '2',
    '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
    '-f', 'mp4', 'pipe:1'
  )

  const ff = spawn(ffmpeg.path, args, { stdio: [useHttpInput ? 'ignore' : 'pipe', 'pipe', 'pipe'], windowsHide: true })
  entry.activeStreams++
  entry.lastAccess = Date.now()
  entry.streamError = null
  entry.streamFinished = false
  let finished = false
  let stderr = ''
  let ffExited = false
  let headersSent = false
  let sourceError = null
  let clientGone = false
  let ffExit = null
  let resolveFfClosed
  const ffClosed = new Promise((resolve) => { resolveFfClosed = resolve })

  const source = useHttpInput ? null : createPieceStream(entry, file, 0, file.length - 1, { priority: 0, aheadBytes: AHEAD_BYTES })
  const cleanup = (kill) => {
    if (finished) return
    finished = true
    entry.activeStreams = Math.max(0, entry.activeStreams - 1)
    entry.lastAccess = Date.now()
    try { source?.destroy(new Error('Stream encerrado')) } catch {}
    try { ff.stdin?.destroy() } catch {}
    if (kill && !ffExited) { try { ff.kill('SIGKILL') } catch {} }
  }

  ff.on('error', (err) => {
    stderr += `\n[spawn] ${err.message}`
    entry.streamError = `Não foi possível iniciar o ffmpeg: ${err.message}`
    ffExit = { code: -1, signal: null }
    resolveFfClosed(ffExit)
    cleanup(false)
  })
  ff.stderr.on('data', (d) => { if (stderr.length < 4000) stderr += d.toString() })
  if (ff.stdin) ff.stdin.on('error', () => {})
  ff.on('close', (code, signal) => {
    ffExited = true
    ffExit = { code, signal }
    const cleanErr = stderr.trim()
    if (code && code !== 0 && cleanErr && cleanErr.length < 500) console.warn(`[ffmpeg] ${entry.infoHash} (${mode}) saiu com ${code}: ${cleanErr}`)
    cleanup(false)
    resolveFfClosed(ffExit)
  })
  res.on('close', () => {
    if (!res.writableEnded) clientGone = true
    cleanup(true)
  })
  req.on('aborted', () => { clientGone = true; cleanup(true) })

  if (source) {
    source.on('error', (err) => {
      const message = err?.message || 'Falha ao ler os dados do torrent.'
      if (message === 'Stream encerrado') return
      sourceError = err
      entry.streamError = message
      try { ff.stdin.destroy() } catch {}
    })
    source.pipe(ff.stdin)
  }

  try {
    for await (const chunk of ff.stdout) {
      if (res.destroyed) break
      if (!headersSent) {
        headersSent = true
        res.writeHead(200, {
          'Content-Type': 'video/mp4',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
          'X-Transcode-Mode': mode
        })
      }
      const ok = await writeChunk(res, chunk)
      if (!ok) break
    }
    if (headersSent) {
      const exit = await Promise.race([
        ffClosed,
        new Promise((resolve) => { const t = setTimeout(() => resolve(ffExit), 3000); if (t.unref) t.unref() })
      ])
      if (clientGone) return
      const failedMid = Boolean(sourceError) || (exit && typeof exit.code === 'number' && exit.code !== 0)
      if (failedMid) {
        if (!entry.streamError) {
          const detail = stderr.trim().split(/\r?\n/).filter(Boolean).slice(-1)[0]
          entry.streamError = detail || 'A conversão foi interrompida antes do fim.'
        }
        if (!res.destroyed) res.destroy()
      } else {
        entry.streamFinished = true
        if (!res.writableEnded) res.end()
      }
    } else if (!res.destroyed && !res.headersSent) {
      const detail = stderr.trim().split(/\r?\n/).filter(Boolean).slice(-1)[0] || 'o ffmpeg não produziu saída'
      const message = `Não foi possível converter este arquivo (${mode}): ${detail}`
      if (!entry.streamError) entry.streamError = message
      fail(res, 502, 'ffmpeg_falhou', entry.streamError)
    }
  } catch (err) {
    if (!headersSent && !res.headersSent && !res.destroyed) {
      if (!entry.streamError) entry.streamError = err?.message || 'Falha no ffmpeg'
      fail(res, 502, 'ffmpeg_falhou', entry.streamError)
    } else if (!res.destroyed) res.destroy()
  } finally {
    cleanup(true)
  }
}

function handleTorrentStream (req, res, infoHash, fileIdx, url) {
  const entry = torrents.get(infoHash)
  if (!entry) { fail(res, 404, 'torrent_nao_encontrado', 'Este torrent não está mais ativo. Escolha a fonte novamente.'); return }
  entry.lastAccess = Date.now()
  const torrent = entry.torrent
  if (!torrent || !torrent.ready || !torrent.files?.length) {
    fail(res, 409, 'metadados_indisponiveis', 'Os metadados do torrent ainda não chegaram.')
    return
  }
  const file = torrent.files[fileIdx]
  if (!file) { fail(res, 404, 'arquivo_nao_encontrado'); return }
  const ext = extOf(file.name)
  // ?mode=remux / ?mode=transcode forçam a conversão pelo ffmpeg mesmo em
  // formatos diretos (ex.: site pedindo remux de MKV, ou transcode de MP4 com
  // codec/áudio que o player não decodifica). Sem o parâmetro, formatos
  // diretos (inclusive MKV, para o player nativo da TV/ExoPlayer) vão como estão.
  const requested = url.searchParams.get('mode')
  if (requested !== 'transcode' && requested !== 'remux' && DIRECT_EXTS.has(ext)) {
    streamDirect(req, res, entry, file, ext).catch((err) => {
      if (!res.headersSent) fail(res, 500, 'erro_interno', err.message)
      else try { res.destroy() } catch {}
    })
    return
  }
  const mode = requested === 'transcode' ? 'transcode' : 'remux'
  streamWithFfmpeg(req, res, entry, file, mode, fileIdx).catch((err) => {
    if (!res.headersSent) fail(res, 500, 'erro_interno', err.message)
    else try { res.destroy() } catch {}
  })
}

// ---------------------------------------------------------------------------
// HLS (MPEG-TS) para o player da TV webOS
// ---------------------------------------------------------------------------

function hlsSessionKey (infoHash, fileIdx, token) {
  return `${infoHash}:${fileIdx}:${token}`
}

function hlsTokenValid (token) {
  return typeof token === 'string' && /^[A-Za-z0-9_-]{6,48}$/.test(token)
}

function hlsModeOf (value) {
  return value === 'transcode' ? 'transcode' : 'remux'
}

function hlsErrorDetail (session) {
  const lines = String(session.stderr || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  const last = lines.slice(-1)[0] || ''
  return last.length > 220 ? last.slice(0, 217) + '…' : last
}

function wakeHlsGate (session) {
  if (!session || !session.gateWaiters || !session.gateWaiters.length) return
  const waiters = session.gateWaiters
  session.gateWaiters = []
  for (const wake of waiters) { try { wake() } catch {} }
}

function hlsCanProduce (session) {
  // Antes do primeiro pedido do player, deixa produzir 2 segmentos para a
  // playlist inicial; depois mantém no máximo HLS_AHEAD_SEGMENTS à frente.
  const allowed = session.latestRequested < 0 ? 1 : session.latestRequested + HLS_AHEAD_SEGMENTS
  return session.latestProduced < allowed
}

function waitHlsGate (session) {
  if (hlsCanProduce(session) || session.cleaned || session.error) return Promise.resolve()
  return new Promise((resolve) => {
    let done = false
    let timer = null
    const finish = () => {
      if (done) return
      done = true
      if (timer) clearTimeout(timer)
      resolve()
    }
    timer = setTimeout(finish, 500)
    if (timer.unref) timer.unref()
    session.gateWaiters.push(finish)
  })
}

function refreshHlsProduced (session) {
  let content = ''
  try { content = fs.readFileSync(session.playlistPath, 'utf8') } catch { return }
  const re = /seg(\d+)\.ts/g
  let match
  let max = session.latestProduced
  while ((match = re.exec(content))) {
    const num = parseInt(match[1], 10)
    if (num > max) max = num
  }
  if (max > session.latestProduced) {
    session.latestProduced = max
    if (hlsCanProduce(session)) wakeHlsGate(session)
  }
}

function endHlsSession (entry, session) {
  if (!session || session.cleaned) return
  session.cleaned = true
  if (session.cleanupTimer) { clearTimeout(session.cleanupTimer); session.cleanupTimer = null }
  if (session.gateTimer) { clearInterval(session.gateTimer); session.gateTimer = null }
  wakeHlsGate(session)
  try { session.source?.destroy(new Error('Stream encerrado')) } catch {}
  try { session.ff?.stdin?.destroy() } catch {}
  if (!session.ffExited) { try { session.ff?.kill('SIGKILL') } catch {} }
  if (entry.hlsSessions) {
    for (const [key, value] of entry.hlsSessions) {
      if (value === session) entry.hlsSessions.delete(key)
    }
  }
  if (session.activeCounted) {
    session.activeCounted = false
    entry.activeStreams = Math.max(0, entry.activeStreams - 1)
  }
  entry.lastAccess = Date.now()
  if (session.dir) fsp.rm(session.dir, { recursive: true, force: true }).catch(() => {})
}

function failHlsSession (entry, session, message) {
  if (!session || session.cleaned || session.error) return
  session.error = message || 'Falha na conversão do vídeo.'
  session.failedAt = Date.now()
  if (!entry.streamError) entry.streamError = session.error
  if (session.gateTimer) { clearInterval(session.gateTimer); session.gateTimer = null }
  wakeHlsGate(session)
  try { session.source?.destroy(new Error('Stream encerrado')) } catch {}
  try { session.ff?.stdin?.destroy() } catch {}
  if (!session.ffExited) { try { session.ff?.kill('SIGKILL') } catch {} }
  // Mantém a sessão curta para o player/status receber o erro antes de apagar.
  if (!session.cleanupTimer) {
    session.cleanupTimer = setTimeout(() => endHlsSession(entry, session), 15000)
    if (session.cleanupTimer.unref) session.cleanupTimer.unref()
  }
}

function waitForHlsPlaylist (session, timeoutMs) {
  const start = Date.now()
  return new Promise((resolve) => {
    const check = async () => {
      if (session.cleaned) { resolve({ error: session.error || 'A conversão foi encerrada.' }); return }
      if (session.error) { resolve({ error: session.error }); return }
      let content = ''
      try { content = await fsp.readFile(session.playlistPath, 'utf8') } catch { content = '' }
      if (content && /#EXTINF:/.test(content) && /\.ts\b/.test(content)) { resolve({ content }); return }
      if (session.finished) { resolve({ error: 'O ffmpeg terminou sem gerar segmentos de vídeo.' }); return }
      if (session.ffExited) {
        resolve({ error: hlsErrorDetail(session) || 'O ffmpeg não conseguiu converter este arquivo.' })
        return
      }
      if (Date.now() - start >= timeoutMs) { resolve({ timeout: true }); return }
      setTimeout(check, 150)
    }
    check()
  })
}

function hlsPlaylistBody (session, content) {
  const query = `?mode=${encodeURIComponent(session.mode)}&t=${encodeURIComponent(session.token)}`
  const lines = String(content || '').split(/\r?\n/)
  const out = []
  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed && !trimmed.startsWith('#') && /\.ts(?:$|\?)/.test(trimmed)) out.push(trimmed.split('?')[0] + query)
    else out.push(line)
  }
  return out.join('\n').replace(/\n*$/, '\n')
}

async function startHlsSession (entry, fileIdx, token, mode) {
  if (!entry.hlsSessions) entry.hlsSessions = new Map()
  const key = hlsSessionKey(entry.infoHash, fileIdx, token)
  const existing = entry.hlsSessions.get(key)
  if (existing) { existing.lastAccess = Date.now(); return existing }

  // Nova sessão para o mesmo arquivo substitui a anterior (troca de modo ou
  // nova tentativa do player).
  for (const other of [...entry.hlsSessions.values()]) {
    if (other.fileIdx === fileIdx) endHlsSession(entry, other)
  }

  const torrent = entry.torrent
  if (!torrent || !torrent.ready || !torrent.files?.length) throw new Error('Os metadados do torrent ainda não chegaram.')
  const file = torrent.files[fileIdx]
  if (!file) throw new Error('Arquivo não encontrado no torrent.')

  let dir
  try {
    dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'emmanflix-hls-'))
  } catch (err) {
    throw new Error(`Não foi possível criar a pasta temporária da conversão: ${err.message}`)
  }

  const port = server.address() && server.address().port
  const useHttpInput = mode === 'transcode' && HTTP_INPUT_EXTS.has(extOf(file.name)) && !!port && Number.isInteger(fileIdx)
  const inputUrl = `http://127.0.0.1:${port}/api/torrent/${entry.infoHash}/stream/${fileIdx}`
  const args = ['-hide_banner', '-loglevel', 'error', '-nostdin']
  // Na transcodificação o encoder pode consumir a entrada mais rápido do que
  // codifica e encher a fila interna do ffmpeg; -re limita a leitura ao tempo
  // real e, junto com o portão de segmentos, evita avançar muito além do que
  // o player pediu. No remux o ffmpeg praticamente não enfileira, então a
  // leitura fica solta para o primeiro segmento sair o quanto antes.
  if (mode === 'transcode') args.push('-re')
  args.push(
    '-i', useHttpInput ? inputUrl : 'pipe:0',
    '-map', '0:v:0?', '-map', '0:a:0?', '-sn', '-dn'
  )
  if (mode === 'transcode') {
    args.push(
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p',
      '-profile:v', 'high', '-level', '4.1',
      '-force_key_frames', `expr:gte(t,n_forced*${HLS_TIME})`, '-sc_threshold', '0'
    )
  } else {
    args.push('-c:v', 'copy')
  }
  args.push(
    '-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-ar', '48000',
    '-max_muxing_queue_size', '1024',
    '-f', 'hls',
    '-hls_time', String(HLS_TIME),
    '-hls_list_size', String(HLS_LIST_SIZE),
    '-hls_flags', 'delete_segments+temp_file',
    '-hls_segment_filename', path.join(dir, 'seg%05d.ts'),
    path.join(dir, 'index.m3u8')
  )

  entry.lastAccess = Date.now()
  entry.streamError = null
  entry.streamFinished = false

  const session = {
    key, token, fileIdx, mode, file,
    dir, playlistPath: path.join(dir, 'index.m3u8'),
    ff: null, source: null, stderr: '',
    error: null, finished: false, ffExited: false, paused: false,
    cleaned: false, activeCounted: false,
    latestProduced: -1, latestRequested: -1, gateWaiters: [], gateTimer: null,
    startedAt: Date.now(), lastAccess: Date.now(), cleanupTimer: null
  }
  entry.hlsSessions.set(key, session)

  let ff
  try {
    ff = spawn(ffmpeg.path, args, { stdio: [useHttpInput ? 'ignore' : 'pipe', 'ignore', 'pipe'], windowsHide: true })
  } catch (err) {
    entry.hlsSessions.delete(key)
    fsp.rm(dir, { recursive: true, force: true }).catch(() => {})
    throw new Error(`Não foi possível iniciar o ffmpeg: ${err.message}`)
  }
  session.ff = ff
  entry.activeStreams++
  session.activeCounted = true

  ff.stderr.on('data', (d) => { if (session.stderr.length < 4000) session.stderr += d.toString() })
  if (ff.stdin) ff.stdin.on('error', () => {})
  ff.on('error', (err) => {
    session.ffExited = true
    failHlsSession(entry, session, `Não foi possível iniciar o ffmpeg: ${err.message}`)
  })
  ff.on('close', (code) => {
    session.ffExited = true
    if (session.gateTimer) { clearInterval(session.gateTimer); session.gateTimer = null }
    wakeHlsGate(session)
    if (session.cleaned || session.error) return
    if (code === 0) {
      session.finished = true
      entry.streamFinished = true
      session.cleanupTimer = setTimeout(() => endHlsSession(entry, session), HLS_KEEP_MS)
      if (session.cleanupTimer.unref) session.cleanupTimer.unref()
      return
    }
    const detail = hlsErrorDetail(session)
    const label = mode === 'transcode' ? 'transcodificação' : 'remux'
    const message = detail
      ? `Não foi possível converter este arquivo (${label}): ${detail}`
      : `O ffmpeg encerrou a conversão (${label}) com erro.`
    failHlsSession(entry, session, message)
  })

  // Atualiza o número do último segmento produzido (para o portão de avanço).
  session.gateTimer = setInterval(() => { refreshHlsProduced(session) }, 120)
  if (session.gateTimer.unref) session.gateTimer.unref()

  if (!useHttpInput) {
    const source = createPieceStream(entry, file, 0, file.length - 1, { priority: 0, aheadBytes: AHEAD_BYTES })
    session.source = source
    source.on('error', (err) => {
      const message = err?.message || 'Falha ao ler os dados do torrent.'
      if (message === 'Stream encerrado' || message === 'Leitura cancelada') return
      failHlsSession(entry, session, message)
    })
    ;(async () => {
      try {
        for await (const chunk of source) {
          if (session.cleaned || session.error) break
          // Relê a playlist a cada bloco para o portão não deixar o ffmpeg
          // passar de HLS_AHEAD_SEGMENTS à frente (remux é rápido demais para
          // depender só do temporizador).
          refreshHlsProduced(session)
          while (!session.cleaned && !session.error && !hlsCanProduce(session)) await waitHlsGate(session)
          if (session.cleaned || session.error || ff.stdin.destroyed) break
          if (!ff.stdin.write(chunk)) {
            await new Promise((resolve) => {
              const finish = () => {
                ff.stdin.removeListener('drain', finish)
                ff.stdin.removeListener('close', finish)
                ff.stdin.removeListener('error', finish)
                resolve()
              }
              ff.stdin.once('drain', finish)
              ff.stdin.once('close', finish)
              ff.stdin.once('error', finish)
            })
          }
        }
        if (!session.cleaned && !session.error && !ff.stdin.destroyed) {
          try { ff.stdin.end() } catch {}
        }
      } catch (err) {
        const message = err?.message || 'Falha ao ler os dados do torrent.'
        if (message !== 'Stream encerrado' && message !== 'Leitura cancelada') failHlsSession(entry, session, message)
      }
    })()
  }

  return session
}

async function handleHlsRequest (req, res, entry, fileIdx, name, url) {
  const method = req.method || 'GET'
  if (!entry || !entry.torrent) { fail(res, 404, 'torrent_nao_encontrado', 'Este torrent não está mais ativo.'); return }
  const token = url.searchParams.get('t') || ''
  if (!hlsTokenValid(token)) { fail(res, 400, 'token_invalido'); return }
  const key = hlsSessionKey(entry.infoHash, fileIdx, token)
  const lookup = () => {
    if (!entry.hlsSessions) return null
    const direct = entry.hlsSessions.get(key)
    if (direct) return direct
    for (const session of entry.hlsSessions.values()) {
      if (session.fileIdx === fileIdx && session.token === token) return session
    }
    return null
  }

  if (name === 'control') {
    if (method !== 'POST') { fail(res, 405, 'metodo_nao_permitido'); return }
    let body = {}
    try { body = await readJson(req, 16 * 1024) } catch { body = {} }
    const session = lookup()
    if (!session) { fail(res, 404, 'sessao_hls_nao_encontrada'); return }
    session.lastAccess = Date.now()
    entry.lastAccess = Date.now()
    const action = String(body.action || '')
    if (action === 'pause' || action === 'resume') {
      // O portão de avanço já segura o ffmpeg logo após os segmentos pedidos;
      // aqui só marcamos pausa/retomada para o timeout de sessão ociosa.
      session.paused = action === 'pause'
    }
    json(res, 200, { ok: true, state: session.finished ? 'finished' : session.error ? 'error' : session.paused ? 'paused' : 'running' })
    return
  }

  if (method !== 'GET' && method !== 'HEAD') { fail(res, 405, 'metodo_nao_permitido'); return }

  if (name === 'index.m3u8') {
    if (!entry.torrent.ready) { fail(res, 409, 'metadados_indisponiveis', 'Os metadados do torrent ainda não chegaram.'); return }
    let session
    try {
      session = await startHlsSession(entry, fileIdx, token, hlsModeOf(url.searchParams.get('mode')))
    } catch (err) {
      fail(res, 502, 'hls_falhou', err.message)
      return
    }
    session.lastAccess = Date.now()
    entry.lastAccess = Date.now()
    const result = await waitForHlsPlaylist(session, HLS_START_TIMEOUT_MS)
    if (result.error) {
      if (!entry.streamError) entry.streamError = result.error
      if (!res.headersSent) fail(res, 502, 'hls_falhou', result.error)
      return
    }
    if (result.timeout) {
      if (!res.headersSent) fail(res, 504, 'hls_demorou', 'A conversão demorou para gerar os primeiros trechos. Tente novamente ou escolha outra fonte.')
      return
    }
    const buf = Buffer.from(hlsPlaylistBody(session, result.content), 'utf8')
    res.writeHead(200, {
      'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
      'Content-Length': buf.length,
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      'X-Content-Type-Options': 'nosniff'
    })
    if (method === 'HEAD') res.end(); else res.end(buf)
    return
  }

  if (/^seg\d+\.ts$/.test(name)) {
    const session = lookup()
    if (!session) { fail(res, 404, 'sessao_hls_nao_encontrada'); return }
    session.lastAccess = Date.now()
    entry.lastAccess = Date.now()
    const segNum = parseInt(name.slice(3), 10)
    if (Number.isFinite(segNum) && segNum > session.latestRequested) {
      session.latestRequested = segNum
      refreshHlsProduced(session)
      if (hlsCanProduce(session)) wakeHlsGate(session)
    }
    const filePath = path.join(session.dir, name)
    let stat
    try { stat = await fsp.stat(filePath) } catch { fail(res, 404, 'segmento_nao_encontrado'); return }
    if (!stat.isFile()) { fail(res, 404, 'segmento_nao_encontrado'); return }
    res.writeHead(200, {
      'Content-Type': 'video/mp2t',
      'Content-Length': stat.size,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    })
    if (method === 'HEAD') { res.end(); return }
    const stream = fs.createReadStream(filePath)
    stream.on('error', () => { try { res.destroy() } catch {} })
    stream.pipe(res)
    return
  }

  fail(res, 404, 'rota_nao_encontrada')
}

// Sessões HLS abandonadas (player fechou sem avisar, pausa longa etc.).
setInterval(() => {
  const now = Date.now()
  for (const entry of torrents.values()) {
    if (!entry.hlsSessions || !entry.hlsSessions.size) continue
    for (const session of [...entry.hlsSessions.values()]) {
      if (session.finished || session.error) continue
      const limit = session.paused ? HLS_PAUSED_IDLE_MS : HLS_IDLE_MS
      if (now - session.lastAccess > limit) endHlsSession(entry, session)
    }
  }
}, 60 * 1000).unref()

// Lê um arquivo pequeno do torrent (legendas) com prioridade baixa, sem competir com o vídeo.
async function readSmallFile (entry, file, maxBytes, timeoutMs = 45000) {
  const stream = createPieceStream(entry, file, 0, file.length - 1, { priority: 1, aheadBytes: 4 * 1024 * 1024 })
  const timer = setTimeout(() => { try { stream.destroy(new Error('Tempo esgotado ao baixar a legenda.')) } catch {} }, timeoutMs)
  if (timer.unref) timer.unref()
  const chunks = []
  let total = 0
  try {
    for await (const chunk of stream) {
      total += chunk.length
      if (total > maxBytes) { stream.destroy(); throw new Error('Arquivo de legenda grande demais.') }
      chunks.push(chunk)
    }
    return Buffer.concat(chunks)
  } finally {
    clearTimeout(timer)
    try { stream.destroy() } catch {}
  }
}

function srtToVtt (input) {
  let text = input.replace(/^\uFEFF/, '').replace(/\r/g, '')
  if (/^WEBVTT/.test(text.trimStart())) return text
  text = text.replace(/^(\d{1,2}:\d{2}:\d{2}),(\d{3})([ \t]*-->[ \t]*)(\d{1,2}:\d{2}:\d{2}),(\d{3})(.*)$/gm,
    (_m, h1, ms1, arrow, h2, ms2, rest) => `${h1}.${ms1}${arrow}${h2}.${ms2}${rest}`)
  text = text.replace(/^(\d{1,2}:\d{2}),(\d{3})([ \t]*-->[ \t]*)(\d{1,2}:\d{2}),(\d{3})(.*)$/gm,
    (_m, t1, ms1, arrow, t2, ms2, rest) => `00:${t1}.${ms1}${arrow}00:${t2}.${ms2}${rest}`)
  return 'WEBVTT\n\n' + text.trim() + '\n'
}

async function handleSubtitle (res, infoHash, fileIdx) {
  const entry = torrents.get(infoHash)
  if (!entry?.torrent?.ready) { fail(res, 404, 'torrent_nao_encontrado'); return }
  const file = entry.torrent.files[fileIdx]
  if (!file || !SUB_EXTS.has(extOf(file.name))) { fail(res, 404, 'legenda_nao_encontrada'); return }
  entry.lastAccess = Date.now()
  try {
    const buf = await readSmallFile(entry, file, 3 * 1024 * 1024)
    let vtt = buf.toString('utf8')
    if (extOf(file.name) === 'srt') vtt = srtToVtt(vtt)
    const body = Buffer.from(vtt, 'utf8')
    res.writeHead(200, {
      'Content-Type': 'text/vtt; charset=utf-8',
      'Content-Length': body.length,
      'Cache-Control': 'no-store'
    })
    res.end(body)
  } catch (err) {
    fail(res, 504, 'legenda_indisponivel', err.message)
  }
}

// ---------------------------------------------------------------------------
// Rotas de API
// ---------------------------------------------------------------------------

async function handleApi (req, res, url) {
  const pathname = url.pathname
  const method = req.method || 'GET'

  if (pathname === '/api/health') {
    json(res, 200, { ok: true, version: VERSION })
    return
  }

  // GET /api/app/version -> manifesto de atualização do app Android.
  // O APK e o version.json são gerados por android/build-apk.ps1 em public/app/.
  if (pathname === '/api/app/version') {
    if (method !== 'GET' && method !== 'HEAD') { fail(res, 405, 'metodo_nao_permitido'); return }
    try {
      const raw = await fsp.readFile(path.join(PUBLIC_DIR, 'app', 'version.json'), 'utf8')
      const info = JSON.parse(raw)
      if (!info || typeof info !== 'object' || Array.isArray(info)) throw new Error('manifesto inválido')
      json(res, 200, info)
    } catch (err) {
      if (err && err.code === 'ENOENT') fail(res, 404, 'versao_indisponivel', 'Nenhuma versão publicada do app.')
      else fail(res, 500, 'versao_invalida', 'O manifesto de versão do app está inválido.')
    }
    return
  }

  // GET /api/notify?device=<id>&after=<id>&app=<versao>&model=<aparelho>
  // O app Android (serviço de avisos) consulta periodicamente e mostra os
  // itens com id > after como notificação de prioridade máxima.
  if (pathname === '/api/notify') {
    if (method !== 'GET' && method !== 'HEAD') { fail(res, 405, 'metodo_nao_permitido'); return }
    const device = (url.searchParams.get('device') || '').trim()
    if (device && !validDeviceId(device)) { fail(res, 400, 'device_invalido', 'device deve ter de 8 a 64 caracteres [A-Za-z0-9._-].'); return }
    const afterRaw = url.searchParams.get('after')
    const after = afterRaw === null || afterRaw === '' ? 0 : Number(afterRaw)
    if (!Number.isFinite(after) || after < 0) { fail(res, 400, 'after_invalido'); return }
    if (device) touchNotifyDevice(device, url)
    const data = await loadAnnouncements()
    const now = Date.now()
    const pending = data.items
      .filter((it) => it.id > after && !isAnnouncementExpired(it, now))
      .map(publicAnnouncement)
    json(res, 200, { ok: true, serverTime: now, latest: data.seq, pending })
    return
  }

  // POST /api/notify/ack { device, id } -> confirma que o aparelho exibiu o aviso.
  if (pathname === '/api/notify/ack' && method === 'POST') {
    let body
    try { body = await readJson(req, 8 * 1024) } catch (err) { fail(res, 400, 'json_invalido', err.message); return }
    const device = String(body.device || '').trim()
    const id = Number(body.id)
    if (!validDeviceId(device) || !Number.isFinite(id) || id <= 0) { fail(res, 400, 'parametros_invalidos'); return }
    const dev = notifyDevices.get(device)
    if (dev) {
      dev.lastAckId = Math.max(dev.lastAckId || 0, Math.floor(id))
      dev.ackedAt = Date.now()
    }
    json(res, 200, { ok: true })
    return
  }

  // GET /api/notify/stats (admin) -> aparelhos que consultaram e confirmações por aviso.
  if (pathname === '/api/notify/stats' && method === 'GET') {
    if (!process.env.NOTIFY_ADMIN_TOKEN || String(process.env.NOTIFY_ADMIN_TOKEN).length < 8) {
      fail(res, 403, 'admin_desativado', 'Defina NOTIFY_ADMIN_TOKEN (8+ caracteres) no ambiente para habilitar.')
      return
    }
    if (!notifyAdminAuthorized(req, url)) { fail(res, 403, 'sem_autorizacao'); return }
    const data = await loadAnnouncements()
    const now = Date.now()
    const devices = Array.from(notifyDevices.values())
    json(res, 200, {
      ok: true,
      latest: data.seq,
      items: data.items.map((it) => ({
        id: it.id,
        title: it.title,
        priority: it.priority,
        createdAt: it.createdAt,
        expiresAt: it.expiresAt || null,
        active: !isAnnouncementExpired(it, now),
        ackedBy: devices.filter((d) => (d.lastAckId || 0) >= it.id).length
      })),
      devices: {
        total: devices.length,
        active5m: devices.filter((d) => now - d.lastSeenAt < 5 * 60 * 1000).length,
        active1h: devices.filter((d) => now - d.lastSeenAt < 60 * 60 * 1000).length
      }
    })
    return
  }

  // POST /api/notify/send (admin) { title, body, priority?, ttlMinutes? } -> cria um aviso.
  if (pathname === '/api/notify/send' && method === 'POST') {
    if (!process.env.NOTIFY_ADMIN_TOKEN || String(process.env.NOTIFY_ADMIN_TOKEN).length < 8) {
      fail(res, 403, 'admin_desativado', 'Defina NOTIFY_ADMIN_TOKEN (8+ caracteres) no ambiente para habilitar.')
      return
    }
    if (!notifyAdminAuthorized(req, url)) { fail(res, 403, 'sem_autorizacao'); return }
    let body
    try { body = await readJson(req, 16 * 1024) } catch (err) { fail(res, 400, 'json_invalido', err.message); return }
    const title = String(body.title ?? '').trim().slice(0, 160)
    const text = String(body.body ?? '').trim().slice(0, 1200)
    if (!title || !text) { fail(res, 400, 'parametros_invalidos', 'Informe title e body.'); return }
    const priority = ['max', 'high', 'normal'].includes(body.priority) ? body.priority : 'max'
    let ttlMinutes = Number(body.ttlMinutes)
    if (!Number.isFinite(ttlMinutes) || ttlMinutes <= 0) ttlMinutes = 0
    try {
      const data = await loadAnnouncements()
      const now = Date.now()
      const id = data.seq + 1
      const item = {
        id,
        title,
        body: text,
        priority,
        createdAt: new Date(now).toISOString(),
        expiresAt: ttlMinutes > 0 ? new Date(now + Math.min(ttlMinutes, 60 * 24 * 30) * 60000).toISOString() : null,
        active: true
      }
      let items = data.items.concat([item])
      if (items.length > 50) items = items.slice(-50)
      await writeAnnouncements({ seq: id, items })
      json(res, 200, { ok: true, item: publicAnnouncement(item) })
    } catch (err) {
      fail(res, 500, 'aviso_nao_salvo', err.message)
    }
    return
  }

  if (pathname === '/api/manifests' && method === 'GET') {
    json(res, 200, {
      version: VERSION,
      addons: addons.map((a) => ({ base: a.base, manifest: a.manifest })),
      ffmpeg: { available: ffmpeg.available, source: ffmpeg.source, version: ffmpeg.version },
      translate: config.translate !== false,
      torrents: torrents.size
    })
    return
  }

  // POST /api/translate { texts: [...] } -> { translations: [...] }
  if (pathname === '/api/translate' && method === 'POST') {
    let body
    try { body = await readJson(req, 512 * 1024) } catch (err) { fail(res, 400, 'json_invalido', err.message); return }
    const texts = Array.isArray(body.texts) ? body.texts.slice(0, 120).map((t) => String(t ?? '').slice(0, 4000)) : []
    if (!texts.length) { json(res, 200, { translations: [] }); return }
    try {
      const translations = await translator.translateTexts(texts)
      json(res, 200, { translations })
    } catch {
      json(res, 200, { translations: texts })
    }
    return
  }

  // POST /api/localize { texts: [...] } -> títulos em pt-BR (dicionário + tradutor).
  if (pathname === '/api/localize' && method === 'POST') {
    let body
    try { body = await readJson(req, 256 * 1024) } catch (err) { fail(res, 400, 'json_invalido', err.message); return }
    const texts = Array.isArray(body.texts) ? body.texts.slice(0, 200).map((t) => String(t ?? '').slice(0, 200)) : []
    if (!texts.length) { json(res, 200, { translations: [] }); return }
    const translations = await titleLocalizer.localizeTexts(texts)
    json(res, 200, { translations })
    return
  }

  // GET /api/collections -> lista de coleções temáticas (com capa e contagem).
  if (pathname === '/api/collections' && method === 'GET') {
    const cacheKey = 'collections:index:v1'
    const cached = cacheGet(cacheKey)
    if (cached) { json(res, 200, cached); return }
    const metaAddon = addonForMeta('movie') || addonForMeta('series')
    const list = await mapLimit(COLLECTIONS, 6, async (c) => {
      let coverMeta = null
      if (metaAddon) {
        try {
          const data = await fetchJson(`${metaAddon.base}/meta/${c.cover.type}/${encodeURIComponent(c.cover.id)}.json`, 12000)
          coverMeta = data?.meta || null
        } catch { /* capa cai no gradiente do cliente */ }
      }
      let coverName = ''
      if (coverMeta) {
        const localized = await titleLocalizer.localizeMeta(coverMeta)
        coverName = localized?.name || coverMeta.name || ''
      }
      const movieCount = c.items.filter((i) => i.type === 'movie').length
      const seriesCount = c.items.filter((i) => i.type === 'series').length
      return {
        id: c.id,
        name: c.name,
        tagline: c.tagline || '',
        description: c.description || '',
        count: c.items.length,
        movieCount,
        seriesCount,
        cover: {
          type: c.cover.type,
          id: c.cover.id,
          name: coverName,
          poster: coverMeta?.poster || '',
          background: coverMeta?.background || ''
        }
      }
    })
    const payload = { collections: list }
    cacheSet(cacheKey, payload, 6 * 60 * 60 * 1000)
    json(res, 200, payload)
    return
  }

  // GET /api/collection?id=marvel -> itens da coleção em ordem, com metadados completos.
  if (pathname === '/api/collection' && method === 'GET') {
    const id = url.searchParams.get('id') || ''
    const def = COLLECTIONS.find((c) => c.id === id)
    if (!def) { fail(res, 404, 'colecao_nao_encontrada'); return }
    const cacheKey = `collection:${def.id}:v1`
    const cached = cacheGet(cacheKey)
    if (cached) { json(res, 200, cached); return }
    const metaAddon = addonForMeta('movie') || addonForMeta('series')
    if (!metaAddon) { fail(res, 503, 'sem_addon_de_metadados'); return }
    const fetched = await mapLimit(def.items, 8, async (it) => {
      try {
        const data = await fetchJson(`${metaAddon.base}/meta/${it.type}/${encodeURIComponent(it.id)}.json`, 12000)
        const meta = data?.meta
        if (!meta || !meta.id) return null
        return { ...meta, type: meta.type === 'series' || meta.type === 'movie' ? meta.type : it.type }
      } catch { return null }
    })
    const valid = fetched.filter(Boolean)
    const items = await titleLocalizer.localizeMetas(valid)
    const present = new Set(valid.map((m) => `${m.type}:${m.id}`))
    const missing = def.items.filter((it) => !present.has(`${it.type}:${it.id}`)).map((it) => it.id)
    const payload = {
      id: def.id,
      name: def.name,
      tagline: def.tagline || '',
      description: def.description || '',
      count: items.length,
      requestedCount: def.items.length,
      movieCount: items.filter((m) => m.type === 'movie').length,
      seriesCount: items.filter((m) => m.type === 'series').length,
      cover: { type: def.cover.type, id: def.cover.id },
      missing,
      items
    }
    cacheSet(cacheKey, payload, missing.length ? 5 * 60 * 1000 : 6 * 60 * 60 * 1000)
    json(res, 200, payload)
    return
  }

  // GET /api/catalog?addon=...&type=movie&id=top&extra=genre=Action&skip=0
  if (pathname === '/api/catalog' && method === 'GET') {
    const base = url.searchParams.get('addon') || ''
    const type = url.searchParams.get('type') || ''
    const id = url.searchParams.get('id') || ''
    const extra = (url.searchParams.get('extra') || '').replace(/[^\w=&.%+\-]/g, '').slice(0, 300)
    if (!validType(type) || !validId(id)) { fail(res, 400, 'parametros_invalidos'); return }
    const addon = addons.find((a) => a.base === base)
    if (!addon) { fail(res, 404, 'addon_nao_encontrado'); return }
    const target = `${addon.base}/catalog/${type}/${encodeURIComponent(id)}${extra ? '/' + extra : ''}.json`
    const cached = cacheGet(target)
    if (cached) { json(res, 200, await localizeCatalogPayload(cached)); return }
    try {
      const data = await fetchJson(target, 15000)
      cacheSet(target, data, 10 * 60 * 1000)
      json(res, 200, await localizeCatalogPayload(data))
    } catch (err) {
      fail(res, 502, 'addon_falhou', err.message)
    }
    return
  }

  // GET /api/meta?type=series&id=tt0903747[&addon=base]
  if (pathname === '/api/meta' && method === 'GET') {
    const type = url.searchParams.get('type') || ''
    const id = url.searchParams.get('id') || ''
    const base = url.searchParams.get('addon') || ''
    if (!validType(type) || !validId(id)) { fail(res, 400, 'parametros_invalidos'); return }
    const candidates = addons
      .filter((a) => supportsResource(a.manifest, 'meta', type))
      .filter((a) => !base || a.base === base)
    if (!candidates.length) { fail(res, 404, 'sem_addon_de_metadados'); return }
    for (const addon of candidates) {
      const target = `${addon.base}/meta/${type}/${encodeURIComponent(id)}.json`
      const cached = cacheGet(target)
      if (cached) {
        json(res, 200, { ...cached, meta: await titleLocalizer.localizeMeta(cached.meta), _addon: addon.base })
        return
      }
      try {
        const data = await fetchJson(target, 15000)
        if (data && data.meta) {
          cacheSet(target, data, 6 * 60 * 60 * 1000)
          json(res, 200, { ...data, meta: await titleLocalizer.localizeMeta(data.meta), _addon: addon.base })
          return
        }
      } catch { /* tenta o próximo addon */ }
    }
    fail(res, 404, 'meta_nao_encontrada')
    return
  }

  // GET /api/search?q=matrix
  if (pathname === '/api/search' && method === 'GET') {
    const q = (url.searchParams.get('q') || '').trim().slice(0, 100)
    if (!q) { fail(res, 400, 'consulta_vazia'); return }
    const cacheKey = `search:${q.toLowerCase()}`
    const cached = cacheGet(cacheKey)
    if (cached) { json(res, 200, cached); return }
    const queries = [q]
    for (const alt of titleLocalizer.suggestOriginalQueries(q)) {
      if (alt && !queries.some((x) => x.toLowerCase() === alt.toLowerCase())) queries.push(alt)
      if (queries.length >= 4) break
    }
    const tasks = []
    for (const query of queries) {
      for (const addon of addons) {
        for (const type of ['movie', 'series']) {
          const catalog = findCatalogWithExtra(addon.manifest, type, 'search')
          if (!catalog) continue
          const target = `${addon.base}/catalog/${type}/${encodeURIComponent(catalog.id)}/search=${encodeURIComponent(query)}.json`
          tasks.push(
            fetchJson(target, 12000).then((data) => {
              const metas = Array.isArray(data?.metas) ? data.metas : []
              return metas.map((m) => ({ ...m, type: m.type || type, _addon: addon.base }))
            }).catch(() => [])
          )
        }
      }
    }
    if (!tasks.length) { fail(res, 503, 'sem_addon_de_busca'); return }
    const groups = await Promise.all(tasks)
    const seen = new Set()
    const merged = []
    for (const meta of groups.flat()) {
      const key = `${meta.type}:${meta.id}`
      if (seen.has(key)) continue
      seen.add(key)
      merged.push(meta)
    }
    const results = await titleLocalizer.localizeMetas(merged)
    const payload = { query: q, results }
    cacheSet(cacheKey, payload, 10 * 60 * 1000)
    json(res, 200, payload)
    return
  }

  // GET /api/certification?imdb=tt0816692 -> classificação indicativa (ClassInd)
  if (pathname === '/api/certification' && method === 'GET') {
    const imdb = (url.searchParams.get('imdb') || '').trim()
    if (!/^tt\d{5,12}$/.test(imdb)) { fail(res, 400, 'imdb_invalido'); return }
    const cert = await fetchCertification(imdb)
    json(res, 200, { imdb, certification: cert.rating || null })
    return
  }

  // GET /api/stream?type=movie&id=tt36408401
  if (pathname === '/api/stream' && method === 'GET') {
    const type = url.searchParams.get('type') || ''
    const id = url.searchParams.get('id') || ''
    if (!validType(type) || !validId(id)) { fail(res, 400, 'parametros_invalidos'); return }
    const providers = addons.filter((a) => supportsResource(a.manifest, 'stream', type))
    if (!providers.length) { fail(res, 503, 'sem_addon_de_fontes'); return }
    const warnings = []
    const perAddon = await Promise.all(providers.map(async (addon) => {
      const target = `${addon.base}/stream/${type}/${encodeURIComponent(id)}.json`
      try {
        const data = await fetchJson(target, 20000)
        const streams = Array.isArray(data?.streams) ? data.streams : []
        return streams.map((s) => ({ ...s, _addon: addon.manifest.name || addon.base, _base: addon.base }))
      } catch (err) {
        warnings.push(`${addon.manifest.name || addon.base}: ${err.message}`)
        return []
      }
    }))
    json(res, 200, { streams: perAddon.flat(), warnings })
    return
  }

  // POST /api/torrent { infoHash, fileIdx?, trackers?, name? }
  if (pathname === '/api/torrent' && method === 'POST') {
    let body
    try { body = await readJson(req) } catch (err) { fail(res, 400, 'json_invalido', err.message); return }
    const result = ensureTorrent(body)
    if (result.error) { fail(res, 400, 'parametros_invalidos', result.error); return }
    json(res, 200, statusPayload(result.entry))
    return
  }

  // /api/torrent/:hash/hls/:idx/index.m3u8 | segNNNNN.ts | control (player da TV)
  const hlsMatch = /^\/api\/torrent\/([a-f0-9]{40})\/hls\/(\d+)\/(index\.m3u8|seg\d+\.ts|control)$/.exec(pathname)
  if (hlsMatch) {
    const infoHash = hlsMatch[1]
    const fileIdx = parseInt(hlsMatch[2], 10)
    const entry = torrents.get(infoHash)
    if (!entry) { fail(res, 404, 'torrent_nao_encontrado', 'Este torrent não está mais ativo. Escolha a fonte novamente.'); return }
    entry.lastAccess = Date.now()
    await handleHlsRequest(req, res, entry, fileIdx, hlsMatch[3], url)
    return
  }

  // /api/torrent/:hash  |  /api/torrent/:hash/stream/:idx  |  /api/torrent/:hash/subs/:idx.vtt
  const torrentMatch = /^\/api\/torrent\/([a-f0-9]{40})(?:\/(stream|subs)\/(\d+)(\.vtt)?)?$/.exec(pathname)
  if (torrentMatch) {
    const infoHash = torrentMatch[1]
    const kind = torrentMatch[2]
    const fileIdx = torrentMatch[3] !== undefined ? parseInt(torrentMatch[3], 10) : null

    if (!kind) {
      if (method === 'DELETE') {
        const entry = torrents.get(infoHash)
        if (entry) destroyEntry(entry)
        json(res, 200, { ok: true })
        return
      }
      const entry = torrents.get(infoHash)
      if (!entry) { fail(res, 404, 'torrent_nao_encontrado'); return }
      entry.lastAccess = Date.now()
      json(res, 200, statusPayload(entry))
      return
    }
    if (kind === 'stream' && method === 'GET') {
      handleTorrentStream(req, res, infoHash, fileIdx, url)
      return
    }
    if (kind === 'subs' && torrentMatch[4] && method === 'GET') {
      await handleSubtitle(res, infoHash, fileIdx)
      return
    }
  }

  fail(res, 404, 'rota_nao_encontrada')
}

// ---------------------------------------------------------------------------
// Arquivos estáticos
// ---------------------------------------------------------------------------

const STATIC_MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.apk': 'application/vnd.android.package-archive'
}

function serveStatic (req, res, pathname) {
  let rel
  try { rel = decodeURIComponent(pathname) } catch { fail(res, 400, 'url_invalida'); return }
  if (rel === '/') rel = '/index.html'
  const filePath = path.normalize(path.join(PUBLIC_DIR, rel))
  if (filePath !== PUBLIC_DIR && !filePath.startsWith(PUBLIC_DIR + path.sep)) { fail(res, 403, 'proibido'); return }
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('404 — não encontrado')
      return
    }
    const ext = path.extname(filePath).toLowerCase()
    const type = STATIC_MIME[ext] || 'application/octet-stream'
    // O APK e o manifesto de versão precisam ser sempre revalidados: um APK
    // antigo em cache faria o atualizador baixar a versão errada.
    const noCache = ext === '.html' || ext === '.js' || ext === '.css' || ext === '.apk' || rel === '/app/version.json'
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': stat.size,
      'Cache-Control': noCache ? 'no-cache' : 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff'
    })
    if (req.method === 'HEAD') { res.end(); return }
    fs.createReadStream(filePath).on('error', () => res.destroy()).pipe(res)
  })
}

// ---------------------------------------------------------------------------
// Servidor
// ---------------------------------------------------------------------------

const server = http.createServer(async (req, res) => {
  let url
  try { url = new URL(req.url || '/', 'http://localhost') } catch { fail(res, 400, 'url_invalida'); return }

  if (url.pathname.startsWith('/api/')) {
    // CORS para o app de TV (webOS) e outros clientes hospedados em outra origem.
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, Range')
    res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges, Content-Type')
    res.setHeader('Access-Control-Max-Age', '86400')
    if (req.method === 'OPTIONS') {
      res.writeHead(204)
      res.end()
      return
    }
    try {
      await handleApi(req, res, url)
    } catch (err) {
      console.error('[api] erro inesperado:', err)
      fail(res, 500, 'erro_interno', err.message)
    }
    return
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    fail(res, 405, 'metodo_nao_permitido')
    return
  }
  serveStatic(req, res, url.pathname)
})

server.on('clientError', (_err, socket) => {
  try { socket.end('HTTP/1.1 400 Bad Request\r\n\r\n') } catch {}
})

server.listen(PORT, HOST, async () => {
  console.log('')
  console.log(`  EmmanFlix v${VERSION} — streaming pessoal, sem anúncios`)
  console.log(`  Aberto em: http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`)
  await Promise.all([loadAddons(), detectFfmpeg(), translator.load(), titleLocalizer.load()])
  console.log(`  Addons ativos: ${addons.map((a) => a.manifest.name || a.base).join(', ') || 'nenhum (edite config.json)'}`)
  console.log(`  ffmpeg: ${ffmpeg.available ? `${ffmpeg.version} (${ffmpeg.source})` : 'indisponível — apenas MP4/WebM tocarão'}`)
  console.log(`  Buffer de streaming: ${Math.round(AHEAD_BYTES / (1024 * 1024))} MB em RAM · tradução: ${config.translate !== false ? 'ativa' : 'desligada'}`)
  console.log('')
})

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    console.log('\nEncerrando EmmanFlix…')
    for (const entry of [...torrents.values()]) destroyEntry(entry)
    setTimeout(() => process.exit(0), 400)
  })
}
