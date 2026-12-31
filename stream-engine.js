// Motor de streaming em memória para o EmmanFlix.
//
// Em vez de deixar o WebTorrent baixar o torrent inteiro para o disco (lento e
// dependente de espaço livre), mantemos apenas uma janela deslizante de peças
// em RAM, na ordem em que o player precisa delas. Peças já consumidas são
// descartadas e, se o usuário voltar no vídeo, são baixadas de novo.
//
// Usa recursos internos do WebTorrent 3.x (seleções por peça, bitfield e reset
// de peça). A versão está travada no package-lock.json.

import { Readable } from 'node:stream'
import Piece from 'torrent-piece'

const MIN_WINDOW = 2
const MAX_WINDOW = 96
const CHUNK_SIZE = 256 * 1024
const WAIT_TIMEOUT_MS = 45000

export const DEFAULT_AHEAD_BYTES = 64 * 1024 * 1024

/**
 * Chunk store em memória (interface abstract-chunk-store) usado pelo WebTorrent.
 * As peças ficam em `chunks` até serem consumidas e removidas pelo motor.
 */
export class StreamStore {
  constructor (chunkLength, opts = {}) {
    this.chunkLength = chunkLength
    this.chunks = new Map()
    this.bytes = 0
    this.torrent = opts && opts.torrent ? opts.torrent : null
    if (this.torrent) this.torrent._clStore = this
  }

  put (index, buf, cb = () => {}) {
    const prev = this.chunks.get(index)
    if (prev) this.bytes -= prev.length
    this.chunks.set(index, buf)
    this.bytes += buf.length
    cb(null)
  }

  get (index, opts, cb = () => {}) {
    if (typeof opts === 'function') { cb = opts; opts = null }
    const buf = this.chunks.get(index)
    if (!buf) {
      const err = new Error(`peça ${index} não está na memória`)
      err.code = 'PIECE_MISSING'
      cb(err)
      return
    }
    if (!opts || (opts.offset === undefined && opts.length === undefined)) {
      cb(null, buf)
      return
    }
    const offset = opts.offset || 0
    const length = opts.length === undefined ? (buf.length - offset) : opts.length
    cb(null, buf.subarray(offset, offset + length))
  }

  close (cb = () => {}) { cb() }

  destroy (cb = () => {}) {
    this.chunks.clear()
    this.bytes = 0
    cb()
  }
}

export function getStore (torrent) {
  return torrent ? torrent._clStore : null
}

function isNeeded (entry, index) {
  for (const r of entry.streams) {
    if (!r.closed && index >= r.cur && index <= r.winEnd) return true
  }
  return false
}

// Devolve a peça ao estado "não baixada" para que possa ser pedida de novo.
function resetPiece (torrent, index) {
  if (!torrent || torrent.destroyed || !Array.isArray(torrent.pieces)) return
  const last = torrent.pieces.length - 1
  if (index < 0 || index > last) return
  const len = index === last ? torrent.lastPieceLength : torrent.pieceLength
  torrent.pieces[index] = new Piece(len)
  if (torrent.bitfield && typeof torrent.bitfield.set === 'function') torrent.bitfield.set(index, false)
  if (Array.isArray(torrent._reservations)) torrent._reservations[index] = null
  for (const file of torrent.files || []) {
    if (file.done && typeof file.includes === 'function' && file.includes(index)) file.done = false
  }
}

// Descarta peças que nenhum leitor ativo precisa mais.
export function evictUnneeded (entry) {
  const torrent = entry.torrent
  const store = getStore(torrent)
  if (!torrent || torrent.destroyed || !store) return
  for (const index of [...store.chunks.keys()]) {
    if (isNeeded(entry, index)) continue
    // Primeiro "desmarca" a peça (respostas atrasadas de peers são ignoradas),
    // depois libera o buffer.
    resetPiece(torrent, index)
    const buf = store.chunks.get(index)
    if (buf) {
      store.chunks.delete(index)
      store.bytes -= buf.length
    }
  }
}

export function scheduleEvict (entry) {
  if (entry._evictScheduled) return
  entry._evictScheduled = true
  setImmediate(() => {
    entry._evictScheduled = false
    try { evictUnneeded(entry) } catch { /* ignora */ }
  })
}

export function createReader () {
  return {
    cur: 0,
    winEnd: -1,
    closed: false,
    selected: new Set(),
    cancelWait: null,
    aborted: null
  }
}

function deselectPiece (torrent, p) {
  if (!torrent || torrent.destroyed) return
  try { torrent._deselect(p, p, true) } catch { /* ignora */ }
}

function closeReader (entry, reader) {
  if (reader.closed) return
  reader.closed = true
  entry.streams.delete(reader)
  const torrent = entry.torrent
  if (torrent && !torrent.destroyed) {
    for (const p of [...reader.selected]) deselectPiece(torrent, p)
  }
  reader.selected.clear()
  scheduleEvict(entry)
}

export function abortReader (entry, reader, reason) {
  if (!reason) reason = new Error('Leitura cancelada')
  reader.aborted = reason
  try { if (reader.cancelWait) reader.cancelWait() } catch { /* ignora */ }
  closeReader(entry, reader)
}

function waitForPiece (entry, torrent, store, reader, index) {
  return new Promise((resolve, reject) => {
    if (reader.aborted) { reject(reader.aborted); return }
    let done = false
    let timer = null

    const finish = (err, buf) => {
      if (done) return
      done = true
      if (timer) clearTimeout(timer)
      torrent.removeListener('verified', onVerified)
      torrent.removeListener('close', onClose)
      torrent.removeListener('error', onError)
      if (reader.cancelWait === cancel) reader.cancelWait = null
      if (err) reject(err)
      else resolve(buf)
    }
    const check = () => {
      const buf = store.chunks.get(index)
      if (buf) { finish(null, buf); return true }
      return false
    }
    const onVerified = (i) => { if (i === index) check() }
    const onClose = () => finish(new Error('O torrent foi encerrado.'))
    const onError = (err) => finish(err instanceof Error ? err : new Error(String(err)))
    const cancel = () => finish(reader.aborted || new Error('Leitura cancelada'))

    if (check()) return
    if (torrent.destroyed) { finish(new Error('O torrent foi encerrado.')); return }
    reader.cancelWait = cancel
    torrent.on('verified', onVerified)
    torrent.on('close', onClose)
    torrent.on('error', onError)
    timer = setTimeout(() => finish(new Error('Tempo esgotado aguardando dados dos peers. Escolha outra fonte.')), WAIT_TIMEOUT_MS)
    if (timer.unref) timer.unref()
  })
}

async function * streamRange (entry, file, start, end, opts) {
  const torrent = entry.torrent
  const store = getStore(torrent)
  if (!torrent || torrent.destroyed || !torrent.ready) throw new Error('O torrent ainda não está pronto.')
  if (!store) throw new Error('Armazenamento em memória indisponível.')
  if (!Array.isArray(torrent.pieces) || typeof torrent._select !== 'function' || typeof torrent._deselect !== 'function') {
    throw new Error('Versão do WebTorrent incompatível com o motor de streaming.')
  }

  // Prioridade 0: a ordem das seleções (estável, por inserção) é a ordem
  // sequencial das peças — o WebTorrent pede a peça atual primeiro e as
  // seguintes em seguida, sem embaralhar prioridades.
  const priority = opts.priority ?? 0
  const chunkSize = opts.chunkSize || CHUNK_SIZE
  const pieceLength = torrent.pieceLength
  const absStart = file.offset + start
  const absEnd = file.offset + end
  const firstPiece = Math.floor(absStart / pieceLength)
  const lastPiece = Math.min(torrent.pieces.length - 1, Math.floor(absEnd / pieceLength))
  const aheadBytes = opts.aheadBytes || DEFAULT_AHEAD_BYTES
  const winSize = Math.max(MIN_WINDOW, Math.min(MAX_WINDOW, Math.ceil(aheadBytes / pieceLength)))

  const reader = opts.reader || createReader()
  reader.cur = firstPiece
  reader.winEnd = Math.min(lastPiece, firstPiece + winSize - 1)
  entry.streams.add(reader)

  const selectPiece = (p) => {
    if (p < firstPiece || p > lastPiece) return
    if (reader.selected.has(p) || torrent.bitfield.get(p)) return
    reader.selected.add(p)
    try {
      torrent._select(p, p, priority, null, true)
    } catch {
      reader.selected.delete(p)
    }
  }

  for (let p = firstPiece; p <= reader.winEnd; p++) selectPiece(p)

  try {
    for (let p = firstPiece; p <= lastPiece; p++) {
      if (reader.aborted) throw reader.aborted
      if (torrent.destroyed || !torrent.ready) throw new Error('O torrent foi encerrado.')
      reader.cur = p
      const targetEnd = Math.min(lastPiece, p + winSize - 1)
      while (reader.winEnd < targetEnd) {
        reader.winEnd++
        selectPiece(reader.winEnd)
      }
      selectPiece(p)
      // libera peças que ficaram para trás
      evictUnneeded(entry)
      const buf = await waitForPiece(entry, torrent, store, reader, p)
      if (reader.selected.delete(p)) deselectPiece(torrent, p)

      const pieceStart = p * pieceLength
      const from = Math.max(absStart, pieceStart) - pieceStart
      const to = Math.min(absEnd, pieceStart + buf.length - 1) - pieceStart
      let offset = from
      while (offset <= to) {
        if (reader.aborted) throw reader.aborted
        const step = Math.min(chunkSize, to - offset + 1)
        yield buf.subarray(offset, offset + step)
        offset += step
      }
    }
  } finally {
    closeReader(entry, reader)
  }
}

/**
 * Readable Node que entrega os bytes [start, end] (inclusivos) de um arquivo do
 * torrent, baixando somente a janela de peças necessária.
 */
export class PieceStream extends Readable {
  constructor (entry, file, start, end, opts = {}) {
    super({ highWaterMark: opts.highWaterMark || 512 * 1024 })
    this.entry = entry
    this.reader = createReader()
    this.iterator = streamRange(entry, file, start, end, { ...opts, reader: this.reader })
    this._pumping = false
    this._finished = false
  }

  _read () {
    if (this._pumping) return
    this._pumping = true
    ;(async () => {
      try {
        while (!this.destroyed && !this._finished) {
          const { value, done } = await this.iterator.next()
          if (done) {
            this._finished = true
            this.push(null)
            break
          }
          if (!this.push(value)) break
        }
      } catch (err) {
        this._finished = true
        if (!this.destroyed) this.destroy(err)
      } finally {
        this._pumping = false
      }
    })()
  }

  _destroy (err, cb) {
    abortReader(this.entry, this.reader, err || new Error('Leitura cancelada'))
    try { this.iterator.return?.().catch?.(() => {}) } catch { /* ignora */ }
    cb(err)
  }
}

export function createPieceStream (entry, file, start, end, opts = {}) {
  return new PieceStream(entry, file, start, end, opts)
}
