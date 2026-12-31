// Tradução automática das sinopses (inglês → português) com cache em disco.
// Usa o endpoint público do Google Tradutor (sem chave). Se falhar, devolve o
// texto original — o app nunca quebra por causa da tradução.

import fsp from 'node:fs/promises'
import path from 'node:path'

const HOSTS = [
  { host: 'https://translate.googleapis.com', client: 'gtx' },
  { host: 'https://clients5.google.com', client: 'dict-chrome-ex' }
]

function normalizeResponse (data, count) {
  if (!Array.isArray(data)) return null
  if (count === 1 && data.length >= 1 && typeof data[0] === 'string') return [data[0]]
  if (data.length === count && data.every((x) => Array.isArray(x) && typeof x[0] === 'string')) return data.map((x) => x[0])
  if (data.length === count && data.every((x) => typeof x === 'string')) return data
  if (data.length === count && data.every((x) => Array.isArray(x))) return data.map((x) => String(x[0] ?? ''))
  return null
}

export function createTranslator ({ cacheFile, target = 'pt-BR', enabled = true, log = console } = {}) {
  let cache = {}
  let loaded = false
  let saveTimer = null
  let dirty = false

  async function load () {
    if (loaded) return
    loaded = true
    try {
      const raw = await fsp.readFile(cacheFile, 'utf8')
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) cache = parsed
    } catch { /* primeira execução */ }
  }

  function scheduleSave () {
    if (!cacheFile) return
    dirty = true
    if (saveTimer) return
    saveTimer = setTimeout(async () => {
      saveTimer = null
      if (!dirty) return
      dirty = false
      try {
        await fsp.mkdir(path.dirname(cacheFile), { recursive: true })
        await fsp.writeFile(cacheFile, JSON.stringify(cache), 'utf8')
      } catch (err) {
        log.warn?.(`[translate] não foi possível salvar o cache: ${err.message}`)
      }
    }, 1200)
    if (saveTimer.unref) saveTimer.unref()
  }

  async function requestBatch (texts) {
    for (const { host, client } of HOSTS) {
      try {
        const url = new URL('/translate_a/t', host)
        url.searchParams.set('client', client)
        url.searchParams.set('sl', 'auto')
        url.searchParams.set('tl', target)
        url.searchParams.set('format', 'text')
        for (const t of texts) url.searchParams.append('q', t)
        const res = await fetch(url, {
          signal: AbortSignal.timeout(12000),
          headers: { 'User-Agent': 'Mozilla/5.0 (EmmanFlix)' }
        })
        if (!res.ok) continue
        const data = await res.json()
        const out = normalizeResponse(data, texts.length)
        if (out) return out
      } catch { /* tenta o próximo host */ }
    }
    return null
  }

  const keyOf = (t) => String(t ?? '').slice(0, 3500)

  async function translateTexts (texts) {
    const input = texts.map((t) => String(t ?? ''))
    if (!enabled) return input
    await load()
    const pending = [...new Set(input.filter((t) => t.trim() && cache[keyOf(t)] === undefined).map(keyOf))]
    if (!pending.length) return input.map((t) => (t.trim() && cache[keyOf(t)] !== undefined ? cache[keyOf(t)] : t))

    // Lotes de até 10 textos / ~4500 caracteres para caber na URL.
    const batches = []
    let cur = []
    let curLen = 0
    for (const t of pending) {
      if (cur.length && (cur.length >= 10 || curLen + t.length > 4500)) {
        batches.push(cur)
        cur = []
        curLen = 0
      }
      cur.push(t)
      curLen += t.length
    }
    if (cur.length) batches.push(cur)

    let changed = false
    for (let i = 0; i < batches.length; i += 3) {
      const group = batches.slice(i, i + 3)
      const outs = await Promise.all(group.map(async (batch) => ({ batch, tr: await requestBatch(batch) })))
      for (const { batch, tr } of outs) {
        if (!tr || tr.length !== batch.length) continue
        batch.forEach((src, j) => {
          const val = String(tr[j] ?? '').trim()
          if (val) {
            // Guarda também quando o texto já está em português (val === src)
            // para não pedir de novo ao tradutor a cada abertura da página.
            if (cache[src] !== val) changed = true
            cache[src] = val
          }
        })
      }
    }
    if (changed) scheduleSave()
    return input.map((t) => {
      const key = keyOf(t)
      return t.trim() && cache[key] !== undefined ? cache[key] : t
    })
  }

  return { load, translateTexts }
}
