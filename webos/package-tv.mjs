#!/usr/bin/env node
// Empacota o app webOS do EmmanFlix em um .ipk (formato webOS / Debian-like)
// usando apenas módulos nativos do Node: ar + tar USTAR + gzip.
//
// Uso:  node webos/package-tv.mjs [--no-copy]
// Saída: webos/build/com.emmanflix.tv_<versao>_all.ipk
// Cópias: <repo>/com.emmanflix.tv_<versao>_all.ipk, <repo>/EmmanFlix-TV.ipk e
//         Desktop/EmmanFlix-TV.ipk (quando a pasta existir).

import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import zlib from 'node:zlib'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, '..')
const appDir = path.join(here, 'app')
const buildDir = path.join(here, 'build')
const ID = 'com.emmanflix.tv'
const APP_DIR_REMOTE = `usr/palm/applications/${ID}`
const PKG_DIR_REMOTE = `usr/palm/packages/${ID}`
const noCopy = process.argv.includes('--no-copy')

function fail (msg) {
  console.error('ERRO: ' + msg)
  process.exit(1)
}

function walk (dir, base = '') {
  const out = []
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
  for (const entry of entries) {
    const rel = base ? base + '/' + entry.name : entry.name
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...walk(full, rel))
    else if (entry.isFile()) out.push({ rel, full })
  }
  return out
}

// ---------------------------------------------------------------------------
// tar (USTAR)
// ---------------------------------------------------------------------------

const BLOCK = 512
const nowSec = Math.floor(Date.now() / 1000)

function writeOct (buf, offset, length, value) {
  const s = Math.max(0, value).toString(8)
  if (s.length > length - 1) fail('Campo octal grande demais: ' + value)
  buf.write(s.padStart(length - 1, '0'), offset, length - 1, 'ascii')
  buf[offset + length - 1] = 0
}

function splitName (name) {
  if (Buffer.byteLength(name) <= 100) return { name, prefix: '' }
  // Divide em prefix (<=155) + "/" + name (<=100)
  let idx = name.length
  while (idx > 0) {
    idx = name.lastIndexOf('/', idx - 1)
    if (idx <= 0) break
    const prefix = name.slice(0, idx)
    const rest = name.slice(idx + 1)
    if (Buffer.byteLength(prefix) <= 155 && Buffer.byteLength(rest) <= 100 && rest.length > 0) return { name: rest, prefix }
  }
  fail('Caminho longo demais para USTAR: ' + name)
}

function tarHeader (name, size, mode, typeflag, mtime) {
  const buf = Buffer.alloc(BLOCK)
  const parts = splitName(name)
  const nameBytes = Buffer.byteLength(parts.name)
  if (nameBytes > 100) fail('Nome grande demais no tar: ' + name)
  buf.write(parts.name, 0, nameBytes, 'utf8')
  writeOct(buf, 100, 8, mode)
  writeOct(buf, 108, 8, 0) // uid
  writeOct(buf, 116, 8, 0) // gid
  writeOct(buf, 124, 12, size)
  writeOct(buf, 136, 12, mtime)
  buf.fill(0x20, 148, 156) // checksum provisório (espaços)
  buf.write(typeflag, 156, 1, 'ascii')
  buf.write('ustar\0', 257, 6, 'ascii')
  buf.write('00', 263, 2, 'ascii')
  if (parts.prefix) buf.write(parts.prefix, 345, Buffer.byteLength(parts.prefix), 'utf8')
  writeOct(buf, 329, 8, 0) // devmajor
  writeOct(buf, 337, 8, 0) // devminor
  let sum = 0
  for (let i = 0; i < BLOCK; i++) sum += buf[i]
  const chk = sum.toString(8).padStart(6, '0')
  buf.write(chk, 148, 6, 'ascii')
  buf[154] = 0
  buf[155] = 0x20
  return buf
}

function padBlock (size) {
  return (BLOCK - (size % BLOCK)) % BLOCK
}

/**
 * entries: [{ name, type: 'dir'|'file', data?: Buffer, mode?: number }]
 * Diretórios primeiro, na ordem informada. mtime = agora (evita o bug do
 * pkgverifier do webOS 5.x com entradas de data 0).
 */
function buildTar (entries, mtime = nowSec) {
  const chunks = []
  for (const e of entries) {
    if (e.type === 'dir') {
      const name = e.name.endsWith('/') ? e.name : e.name + '/'
      chunks.push(tarHeader(name, 0, e.mode ?? 0o755, '5', mtime))
    } else {
      const data = e.data
      chunks.push(tarHeader(e.name, data.length, e.mode ?? 0o644, '0', mtime))
      chunks.push(data)
      const pad = padBlock(data.length)
      if (pad) chunks.push(Buffer.alloc(pad))
    }
  }
  // Fim do arquivo: dois blocos zero (e padding até múltiplo de 10240, como o tar faz)
  chunks.push(Buffer.alloc(BLOCK * 2))
  let total = chunks.reduce((n, c) => n + c.length, 0)
  const rec = 10240
  const rem = total % rec
  if (rem) { chunks.push(Buffer.alloc(rec - rem)); total += rec - rem }
  return Buffer.concat(chunks, total)
}

// ---------------------------------------------------------------------------
// ar (formato GNU/BSD simples, igual ao ares-package)
// ---------------------------------------------------------------------------

function arHeader (name, size, mtime = nowSec) {
  const pad = (s, len) => String(s).padEnd(len, ' ').slice(0, len)
  return Buffer.from(
    pad(name, 16) + pad(mtime, 12) + '0     ' + '0     ' + '100644  ' + pad(size, 10) + '`\n',
    'ascii'
  )
}

function buildAr (members) {
  const chunks = [Buffer.from('!<arch>\n', 'ascii')]
  for (const m of members) {
    chunks.push(arHeader(m.name, m.data.length, m.mtime))
    chunks.push(m.data)
    if (m.data.length % 2 !== 0) chunks.push(Buffer.from('\n', 'ascii'))
  }
  return Buffer.concat(chunks)
}

// ---------------------------------------------------------------------------
// gzip determinístico (sem nome, mtime 0; o conteúdo interno leva o mtime atual)
// ---------------------------------------------------------------------------

function gzip (buf) {
  const out = zlib.gzipSync(buf, { level: 9 })
  out[4] = 0; out[5] = 0; out[6] = 0; out[7] = 0 // MTIME = 0
  out[9] = 3 // OS = Unix
  return out
}

// ---------------------------------------------------------------------------
// Empacotamento
// ---------------------------------------------------------------------------

const appinfoPath = path.join(appDir, 'appinfo.json')
if (!fs.existsSync(appinfoPath)) fail('appinfo.json não encontrado em ' + appDir)
const appinfo = JSON.parse(fs.readFileSync(appinfoPath, 'utf8'))
if (appinfo.id !== ID) fail('appinfo.id inesperado: ' + appinfo.id)
if (!/^\d+\.\d+\.\d+$/.test(appinfo.version || '')) fail('appinfo.version inválido: ' + appinfo.version)
const version = appinfo.version
const ipkName = `${ID}_${version}_all.ipk`

// Arquivos do app declarados no appinfo precisam existir.
for (const field of ['main', 'icon', 'largeIcon', 'bgImage', 'splashBackground']) {
  const rel = appinfo[field]
  if (!rel) continue
  if (!fs.existsSync(path.join(appDir, rel))) fail(`appinfo.${field} aponta para arquivo inexistente: ${rel}`)
}

const appFiles = walk(appDir)
let installedBytes = 0
const dataEntries = []
const seenDirs = new Set()
function addDir (p) {
  const clean = p.replace(/\/+$/, '')
  const parts = clean.split('/')
  let cur = ''
  for (const part of parts) {
    cur = cur ? cur + '/' + part : part
    if (!seenDirs.has(cur)) {
      seenDirs.add(cur)
      dataEntries.push({ name: cur, type: 'dir' })
    }
  }
}

// Estrutura /usr/palm/applications/<id>/...
addDir(APP_DIR_REMOTE)
const appFileBuffers = new Map()
for (const f of appFiles) {
  const remote = APP_DIR_REMOTE + '/' + f.rel
  const dir = remote.slice(0, remote.lastIndexOf('/'))
  addDir(dir)
  const data = fs.readFileSync(f.full)
  installedBytes += data.length
  appFileBuffers.set(remote, data)
  dataEntries.push({ name: remote, type: 'file', data })
}

// /usr/palm/packages/<id>/packageinfo.json
addDir(PKG_DIR_REMOTE)
const packageinfo = {
  id: appinfo.id,
  version,
  app: appinfo.id,
  vendor: appinfo.vendor || 'EmmanFlix'
}
const packageinfoBuf = Buffer.from(JSON.stringify(packageinfo) + '\n', 'utf8')
installedBytes += packageinfoBuf.length
dataEntries.push({ name: PKG_DIR_REMOTE + '/packageinfo.json', type: 'file', data: packageinfoBuf })

const installedSizeKb = Math.max(1, Math.ceil(installedBytes / 1024))
const controlText = [
  'Package: ' + appinfo.id,
  'Version: ' + version,
  'Section: misc',
  'Priority: optional',
  'Architecture: all',
  'Installed-Size: ' + installedSizeKb,
  'Maintainer: EmmanFlix <emmanflix@localhost>',
  'Description: EmmanFlix TV - streaming pessoal (catalogo, torrent e player proprios)',
  'webOS-Package-Format-Version: 2',
  'webOS-Packager-Version: 1.0.0',
  ''
].join('\n')

const dataTar = buildTar(dataEntries)
const controlTar = buildTar([{ name: 'control', type: 'file', data: Buffer.from(controlText, 'utf8') }])

const ipk = buildAr([
  { name: 'debian-binary', data: Buffer.from('2.0\n', 'ascii') },
  { name: 'control.tar.gz', data: gzip(controlTar) },
  { name: 'data.tar.gz', data: gzip(dataTar) }
])

fs.mkdirSync(buildDir, { recursive: true })
const outPath = path.join(buildDir, ipkName)
fs.writeFileSync(outPath, ipk)

// ---------------------------------------------------------------------------
// Verificação (lê o próprio .ipk de volta e compara com a pasta app/)
// ---------------------------------------------------------------------------

function parseAr (buf) {
  if (buf.slice(0, 8).toString('ascii') !== '!<arch>\n') fail('assinatura ar inválida')
  let off = 8
  const members = []
  while (off + 60 <= buf.length) {
    const name = buf.slice(off, off + 16).toString('ascii').trim()
    const size = parseInt(buf.slice(off + 48, off + 58).toString('ascii').trim(), 10)
    if (!Number.isFinite(size) || size < 0) fail('tamanho ar inválido em ' + name)
    const data = buf.slice(off + 60, off + 60 + size)
    if (data.length !== size) fail('membro ar truncado: ' + name)
    members.push({ name, data })
    off += 60 + size + (size % 2)
  }
  if (off !== buf.length) fail('sobra de bytes no ar: ' + (buf.length - off))
  return members
}

function parseTar (buf) {
  const out = []
  let off = 0
  while (off + BLOCK <= buf.length) {
    const h = buf.slice(off, off + BLOCK)
    if (h.every((b) => b === 0)) break
    let name = h.slice(0, 100).toString('utf8').replace(/\0+$/, '')
    const prefix = h.slice(345, 500).toString('utf8').replace(/\0+$/, '')
    if (prefix) name = prefix + '/' + name
    const mode = parseInt(h.slice(100, 108).toString('ascii').replace(/\0/g, '').trim() || '0', 8)
    const size = parseInt(h.slice(124, 136).toString('ascii').replace(/\0/g, '').trim() || '0', 8)
    const mtime = parseInt(h.slice(136, 148).toString('ascii').replace(/\0/g, '').trim() || '0', 8)
    const type = String.fromCharCode(h[156] || 0x30)
    // Confere checksum
    const stored = parseInt(h.slice(148, 156).toString('ascii').replace(/\0/g, ' ').trim(), 8)
    let sum = 0
    for (let i = 0; i < BLOCK; i++) sum += (i >= 148 && i < 156) ? 0x20 : h[i]
    if (sum !== stored) fail('checksum inválido no tar em ' + name)
    const magic = h.slice(257, 263).toString('ascii')
    if (magic !== 'ustar\0') fail('magic USTAR inválido em ' + name)
    const data = type === '0' ? buf.slice(off + BLOCK, off + BLOCK + size) : Buffer.alloc(0)
    if (data.length !== size) fail('entrada tar truncada: ' + name)
    out.push({ name, type: type === '5' ? 'dir' : 'file', size, mtime, mode, data })
    off += BLOCK + (type === '0' ? size + padBlock(size) : 0)
  }
  return out
}

function verifyIpk (file) {
  const buf = fs.readFileSync(file)
  const members = parseAr(buf)
  const names = members.map((m) => m.name)
  if (names.join(',') !== 'debian-binary,control.tar.gz,data.tar.gz') fail('membros ar inesperados: ' + names.join(','))
  if (members[0].data.toString('ascii') !== '2.0\n') fail('debian-binary inválido')
  const control = parseTar(zlib.gunzipSync(members[1].data))
  if (control.length !== 1 || control[0].name !== 'control') fail('control.tar.gz deve conter apenas "control"')
  const controlFields = {}
  for (const line of control[0].data.toString('utf8').split('\n')) {
    const m = /^([^:]+):\s*(.*)$/.exec(line)
    if (m) controlFields[m[1]] = m[2]
  }
  for (const k of ['Package', 'Version', 'Architecture', 'Installed-Size', 'Description', 'webOS-Package-Format-Version']) {
    if (!controlFields[k]) fail('campo ausente no control: ' + k)
  }
  if (controlFields.Package !== ID || controlFields.Version !== version) fail('control não bate com o appinfo')
  if (controlFields['webOS-Package-Format-Version'] !== '2') fail('webOS-Package-Format-Version deve ser 2')

  const data = parseTar(zlib.gunzipSync(members[2].data))
  const files = new Map()
  for (const e of data) {
    if (e.type === 'file') files.set(e.name, e.data)
    // mtime das entradas deve ser recente (não zero) — exigência prática do pkgverifier
    if (!e.mtime || e.mtime < 1700000000) fail('mtime suspeito em ' + e.name + ': ' + e.mtime)
  }
  // Todo arquivo do app precisa estar no pacote com o mesmo conteúdo.
  for (const f of appFiles) {
    const remote = APP_DIR_REMOTE + '/' + f.rel
    if (!files.has(remote)) fail('arquivo do app ausente no ipk: ' + remote)
    const src = fs.readFileSync(f.full)
    if (!src.equals(files.get(remote))) fail('conteúdo divergente no ipk: ' + remote)
  }
  if (files.size !== appFiles.length + 1) fail('quantidade de arquivos inesperada no ipk: ' + files.size)
  const pinfo = JSON.parse(files.get(PKG_DIR_REMOTE + '/packageinfo.json').toString('utf8'))
  if (pinfo.id !== ID || pinfo.version !== version) fail('packageinfo.json inválido')
  // Confirma que não há arquivo fora do app e do packageinfo
  for (const name of files.keys()) {
    if (!name.startsWith(APP_DIR_REMOTE + '/') && name !== PKG_DIR_REMOTE + '/packageinfo.json') fail('arquivo inesperado no data.tar: ' + name)
  }
  return { members, controlFields, fileCount: files.size, entryCount: data.length }
}

const info = verifyIpk(outPath)
const plain = ipk.toString('latin1')
if (plain.includes('__MACOSX') || plain.includes('.DS_Store')) fail('lixo de sistema operacional no pacote')

// ---------------------------------------------------------------------------
// Cópias de conveniência
// ---------------------------------------------------------------------------

const sha256 = crypto.createHash('sha256').update(ipk).digest('hex').toUpperCase()
console.log(`IPK gerado: ${outPath}`)
console.log(`  pacote: ${info.controlFields.Package}  versão: ${info.controlFields.Version}  arch: ${info.controlFields.Architecture}`)
console.log(`  arquivos: ${info.fileCount}  entradas tar: ${info.entryCount}  tamanho: ${ipk.length} bytes`)
console.log(`  SHA-256: ${sha256}`)

if (!noCopy) {
  const targets = [
    path.join(repoRoot, ipkName),
    path.join(repoRoot, 'EmmanFlix-TV.ipk')
  ]
  const desktop = path.join(os.homedir(), 'Desktop')
  if (fs.existsSync(desktop)) targets.push(path.join(desktop, 'EmmanFlix-TV.ipk'))
  for (const t of targets) {
    fs.copyFileSync(outPath, t)
    console.log('  copiado: ' + t)
  }
}
