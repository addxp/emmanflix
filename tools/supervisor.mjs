#!/usr/bin/env node
// EmmanFlix — supervisor: mantém o servidor Node e o túnel público (cloudflared)
// sempre rodando, reiniciando qualquer um que cair. Uso: node tools/supervisor.mjs

import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, appendFileSync, writeFileSync, readFileSync, statSync, renameSync, unlinkSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const ROOT = dirname(here)
const DATA = join(ROOT, 'data')
const CLOUDFLARED = join(here, 'cloudflared.exe')
const PID_FILE = join(DATA, 'supervisor.pid')
const URL_FILE = join(DATA, 'public-url.txt')
const LOG_FILE = join(DATA, 'supervisor.log')
const SERVER_LOG = join(DATA, 'supervisor-server.log')
const TUNNEL_LOG = join(DATA, 'tunnel.log')
const PORT = 3000

if (!existsSync(DATA)) mkdirSync(DATA, { recursive: true })

function log (msg) {
  const line = `[${new Date().toISOString()}] ${msg}`
  try {
    if (existsSync(LOG_FILE) && statSync(LOG_FILE).size > 512 * 1024) {
      renameSync(LOG_FILE, LOG_FILE + '.old')
    }
  } catch { /* ignora */ }
  try { appendFileSync(LOG_FILE, line + '\n') } catch { /* ignora */ }
  try { console.log(line) } catch { /* ignora */ }
}

// Instância única: se já existe supervisor vivo, sai.
try {
  if (existsSync(PID_FILE)) {
    const old = Number(readFileSync(PID_FILE, 'utf8').trim())
    if (old && old !== process.pid) {
      try {
        process.kill(old, 0)
        console.log(`Supervisor já está rodando (pid ${old}).`)
        process.exit(0)
      } catch { /* pid morto, segue */ }
    }
  }
} catch { /* ignora */ }
writeFileSync(PID_FILE, String(process.pid))

let stopping = false
const children = { server: null, tunnel: null }
const timers = { server: null, tunnel: null }
const restarts = { server: 0, tunnel: 0 }
let lastTunnelUrl = ''

function sleep (ms) { return new Promise((resolve) => setTimeout(resolve, ms)) }

function startServer () {
  if (stopping) return
  try {
    if (existsSync(SERVER_LOG) && statSync(SERVER_LOG).size > 1024 * 1024) renameSync(SERVER_LOG, SERVER_LOG + '.old')
  } catch { /* ignora */ }
  const out = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: { ...process.env, EMMANFLIX_SUPERVISED: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  })
  children.server = out
  const startedAt = Date.now()
  const pipe = (chunk) => { try { appendFileSync(SERVER_LOG, chunk) } catch { /* ignora */ } }
  out.stdout.on('data', pipe)
  out.stderr.on('data', pipe)
  out.on('exit', (code, signal) => {
    children.server = null
    if (stopping) return
    const lived = Date.now() - startedAt
    restarts.server++
    const delay = lived > 30000 ? 1500 : Math.min(15000, 1500 * Math.max(1, Math.min(restarts.server, 8)))
    log(`Servidor saiu (code=${code} signal=${signal}); reiniciando em ${delay}ms`)
    timers.server = setTimeout(startServer, delay)
  })
  out.on('error', (err) => log(`Erro ao iniciar servidor: ${err.message}`))
  log(`Servidor iniciado (pid ${out.pid})`)
}

function writePublicUrl (url) {
  if (url === lastTunnelUrl) return
  lastTunnelUrl = url
  try {
    const tmp = URL_FILE + '.tmp'
    writeFileSync(tmp, url + '\n')
    renameSync(tmp, URL_FILE)
    log(`URL pública: ${url}`)
  } catch (err) {
    log(`Falha ao gravar URL pública: ${err.message}`)
  }
}

function startTunnel () {
  if (stopping) return
  if (!existsSync(CLOUDFLARED)) {
    log('cloudflared.exe não encontrado em tools/; túnel desativado.')
    return
  }
  try {
    if (existsSync(TUNNEL_LOG) && statSync(TUNNEL_LOG).size > 1024 * 1024) renameSync(TUNNEL_LOG, TUNNEL_LOG + '.old')
  } catch { /* ignora */ }
  const proc = spawn(CLOUDFLARED, [
    'tunnel', '--url', `http://127.0.0.1:${PORT}`, '--no-autoupdate', '--protocol', 'http2'
  ], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  })
  children.tunnel = proc
  const startedAt = Date.now()
  const urlRe = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i
  const handle = (chunk) => {
    const text = chunk.toString('utf8')
    try { appendFileSync(TUNNEL_LOG, text) } catch { /* ignora */ }
    const m = text.match(urlRe)
    if (m) writePublicUrl(m[0].toLowerCase())
  }
  proc.stdout.on('data', handle)
  proc.stderr.on('data', handle)
  proc.on('exit', (code, signal) => {
    children.tunnel = null
    if (stopping) return
    const lived = Date.now() - startedAt
    restarts.tunnel++
    const delay = lived > 30000 ? 2000 : Math.min(20000, 2000 * Math.max(1, Math.min(restarts.tunnel, 8)))
    log(`Túnel saiu (code=${code} signal=${signal}); reiniciando em ${delay}ms`)
    timers.tunnel = setTimeout(startTunnel, delay)
  })
  proc.on('error', (err) => log(`Erro ao iniciar túnel: ${err.message}`))
  log(`Túnel iniciado (pid ${proc.pid})`)
}

function shutdown (why) {
  if (stopping) return
  stopping = true
  log(`Encerrando supervisor (${why})`)
  clearTimeout(timers.server)
  clearTimeout(timers.tunnel)
  for (const key of ['tunnel', 'server']) {
    const child = children[key]
    if (child && !child.killed) {
      try { child.kill() } catch { /* ignora */ }
    }
  }
  try { unlinkSync(PID_FILE) } catch { /* ignora */ }
  setTimeout(() => process.exit(0), 700)
}

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGBREAK', () => shutdown('SIGBREAK'))
process.on('uncaughtException', (err) => log(`Exceção no supervisor: ${err.stack || err.message}`))

log('Supervisor do EmmanFlix iniciado')
startServer()
await sleep(1200)
startTunnel()
