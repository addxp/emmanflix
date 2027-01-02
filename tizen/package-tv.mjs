#!/usr/bin/env node
// Empacota o app Samsung/Tizen do EmmanFlix em um .wgt (zip) usando apenas
// módulos nativos do Node. O .wgt gerado aqui é ESTRUTURAL (não assinado):
// a TV Samsung só instala pacotes assinados com um certificado Samsung
// (perfil Samsung criado no Certificate Manager do Tizen SDK atual, com o
// DUID da TV). O Tizen Studio antigo (IDE Eclipse) está obsoleto e não deve
// ser usado: o desenvolvimento atual usa a extensão Tizen para VS Code (ou
// Visual Studio Tools for Tizen), que instala o Baseline SDK com o CLI
// Tizen-Core (tz.exe) e o SDB (sdb.exe). O pacote serve para conferir o
// conteúdo e para assinar/depois instalar:
//
//   tz.exe pack -t wgt -s <perfil> -b <unsigned.wgt> -o <assinado.wgt>
//   tz.exe install -e "<IP_DA_TV>:26101" -p <assinado.wgt>
//
// Uso:  node tizen/package-tv.mjs [--no-copy]
// Saída: tizen/build/EmmanFlix-TV-<versao>-unsigned.wgt
//        tizen/build/wgt/  (pasta pronta para a extensão Tizen TV assinar)
// Cópias: <repo>/EmmanFlix-TV-<versao>-unsigned.wgt, <repo>/EmmanFlix-TV-unsigned.wgt
//         e Desktop/EmmanFlix-TV-unsigned.wgt (quando a pasta existir).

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
const stageDir = path.join(buildDir, 'wgt')
const noCopy = process.argv.includes('--no-copy')
const EXPECTED_PACKAGE = 'EmmanFlix1'
const EXPECTED_APP_ID = 'EmmanFlix1.EmmanFlix'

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
    else fail('entrada inesperada (nem arquivo nem pasta): ' + full)
  }
  return out
}

function stripXmlComments (xml) {
  return xml.replace(/<!--[\s\S]*?-->/g, '')
}

function tagAttrs (tag) {
  const attrs = {}
  const re = /([A-Za-z_][\w:.-]*)\s*=\s*"([^"]*)"/g
  let m
  while ((m = re.exec(tag))) attrs[m[1]] = m[2]
  return attrs
}

function pngSize (buf) {
  if (buf.length < 24) return null
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  for (let i = 0; i < 8; i++) if (buf[i] !== sig[i]) return null
  if (buf.toString('ascii', 12, 16) !== 'IHDR') return null
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
}

// ---------------------------------------------------------------------------
// Validação do config.xml / conteúdo do app
// ---------------------------------------------------------------------------

const configPath = path.join(appDir, 'config.xml')
if (!fs.existsSync(configPath)) fail('config.xml não encontrado em ' + appDir)
const configXml = stripXmlComments(fs.readFileSync(configPath, 'utf8'))

const widgetTag = /<widget\b[^>]*>/.exec(configXml)
if (!widgetTag) fail('elemento <widget> ausente no config.xml')
const widget = tagAttrs(widgetTag[0])
if (!widget.version || !/^\d+\.\d+\.\d+$/.test(widget.version)) fail('version inválida no <widget>: ' + widget.version)
if (!widget.id) fail('id do <widget> ausente')
const version = widget.version

const appTag = /<tizen:application\b[^>]*>/.exec(configXml)
if (!appTag) fail('<tizen:application> ausente no config.xml')
const tizenApp = tagAttrs(appTag[0])
if (!tizenApp.package || tizenApp.package.length !== 10) fail('package ID Tizen precisa ter exatamente 10 caracteres: ' + tizenApp.package)
if (!/^[A-Za-z][A-Za-z0-9]{9}$/.test(tizenApp.package)) fail('package ID Tizen inválido (letras/números, começando por letra): ' + tizenApp.package)
if (tizenApp.package !== EXPECTED_PACKAGE) fail(`package ID inesperado: ${tizenApp.package} (esperado ${EXPECTED_PACKAGE})`)
if (!tizenApp.id || !tizenApp.id.startsWith(tizenApp.package + '.')) fail('id do aplicativo deve começar com o package ID + ponto: ' + tizenApp.id)
if (tizenApp.id !== EXPECTED_APP_ID) fail(`id do aplicativo inesperado: ${tizenApp.id} (esperado ${EXPECTED_APP_ID})`)

const contentTag = /<content\b[^>]*>/.exec(configXml)
if (!contentTag) fail('<content> ausente no config.xml')
const contentSrc = tagAttrs(contentTag[0]).src || ''
if (!contentSrc) fail('<content> sem src')
if (!fs.existsSync(path.join(appDir, contentSrc))) fail('content.src aponta para arquivo inexistente: ' + contentSrc)

const iconTag = /<icon\b[^>]*>/.exec(configXml)
if (!iconTag) fail('<icon> ausente no config.xml')
const iconSrc = tagAttrs(iconTag[0]).src || ''
if (!iconSrc) fail('<icon> sem src')
if (!fs.existsSync(path.join(appDir, iconSrc))) fail('icon.src aponta para arquivo inexistente: ' + iconSrc)
const iconSize = pngSize(fs.readFileSync(path.join(appDir, iconSrc)))
if (!iconSize) fail('ícone não é um PNG válido: ' + iconSrc)
if (iconSize.width !== 117 || iconSize.height !== 117) fail(`ícone Tizen TV deve ser 117x117 (atual ${iconSize.width}x${iconSize.height}): ${iconSrc}`)

if (!/<tizen:profile\b[^>]*\bname="tv-samsung"/.test(configXml)) fail('perfil <tizen:profile name="tv-samsung"> ausente')
const privileges = [...configXml.matchAll(/<tizen:privilege\b[^>]*\bname="([^"]+)"/g)].map((m) => m[1])
for (const need of ['http://tizen.org/privilege/internet', 'http://tizen.org/privilege/tv.inputdevice']) {
  if (!privileges.includes(need)) fail('privilégio ausente no config.xml: ' + need)
}
if (!/<access\b[^>]*\borigin="\*"/.test(configXml)) fail('<access origin="*"> ausente (necessário para falar com o servidor)')

const indexHtml = fs.readFileSync(path.join(appDir, contentSrc), 'utf8')
if (!indexHtml.includes('$WEBAPIS/webapis/webapis.js')) fail('index.html não carrega $WEBAPIS/webapis/webapis.js (necessário para o AVPlay)')
if (!indexHtml.includes('js/avplay.js')) fail('index.html não carrega js/avplay.js')
if (/<script\b[^>]*\bsrc\s*=\s*["']https?:/i.test(indexHtml)) fail('index.html não pode depender de script remoto (o app precisa ser autocontido)')

const appFiles = walk(appDir)
for (const f of appFiles) {
  if (/(^|\/)(__MACOSX|\.DS_Store|Thumbs\.db)(\/|$)/i.test(f.rel)) fail('lixo de sistema operacional na pasta do app: ' + f.rel)
  if (f.rel.includes('\\') || f.rel.split('/').includes('..')) fail('caminho inválido no app: ' + f.rel)
}

// ---------------------------------------------------------------------------
// ZIP (deflate/store) determinístico
// ---------------------------------------------------------------------------

const DOS_TIME = 0
const DOS_DATE = ((2027 - 1980) << 9) | (1 << 5) | 1 // 2027-01-01 00:00:00
const COMPRESSIBLE = /\.(html|js|css|xml|json|txt|svg|map)$/i

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
    table[n] = c >>> 0
  }
  return table
})()

function crc32 (buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function buildZip (entries) {
  const chunks = []
  const central = []
  let offset = 0
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8')
    const crc = crc32(e.data)
    let method = 0
    let body = e.data
    if (COMPRESSIBLE.test(e.name)) {
      const deflated = zlib.deflateRawSync(e.data, { level: 9 })
      if (deflated.length < e.data.length) { method = 8; body = deflated }
    }
    const flags = 0x0800 // nomes em UTF-8
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(flags, 6)
    local.writeUInt16LE(method, 8)
    local.writeUInt16LE(DOS_TIME, 10)
    local.writeUInt16LE(DOS_DATE, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(body.length, 18)
    local.writeUInt32LE(e.data.length, 22)
    local.writeUInt16LE(name.length, 26)
    local.writeUInt16LE(0, 28)
    chunks.push(local, name, body)

    const cd = Buffer.alloc(46)
    cd.writeUInt32LE(0x02014b50, 0)
    cd.writeUInt16LE((3 << 8) | 20, 4) // Unix, zip 2.0
    cd.writeUInt16LE(20, 6)
    cd.writeUInt16LE(flags, 8)
    cd.writeUInt16LE(method, 10)
    cd.writeUInt16LE(DOS_TIME, 12)
    cd.writeUInt16LE(DOS_DATE, 14)
    cd.writeUInt32LE(crc, 16)
    cd.writeUInt32LE(body.length, 20)
    cd.writeUInt32LE(e.data.length, 24)
    cd.writeUInt16LE(name.length, 28)
    cd.writeUInt16LE(0, 30)
    cd.writeUInt16LE(0, 32)
    cd.writeUInt16LE(0, 34)
    cd.writeUInt16LE(0, 36)
    cd.writeUInt32LE(0x81a40000, 38) // -rw-r--r--
    cd.writeUInt32LE(offset, 42)
    central.push(cd, name)

    offset += local.length + name.length + body.length
  }
  const centralBuf = Buffer.concat(central)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(0, 4)
  eocd.writeUInt16LE(0, 6)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(centralBuf.length, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20)
  return Buffer.concat([...chunks, centralBuf, eocd])
}

function readZip (buf) {
  // EOCD: procura a assinatura de trás para frente (sem comentário no zip).
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break }
  }
  if (eocd < 0) fail('zip sem EOCD')
  const total = buf.readUInt16LE(eocd + 10)
  const cdSize = buf.readUInt32LE(eocd + 12)
  const cdOffset = buf.readUInt32LE(eocd + 16)
  if (eocd + 22 !== buf.length) fail('zip com bytes extras depois do EOCD')
  if (cdOffset + cdSize !== eocd) fail('diretório central do zip fora do lugar')
  const out = []
  let off = cdOffset
  for (let i = 0; i < total; i++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) fail('assinatura de entrada central inválida')
    const flags = buf.readUInt16LE(off + 8)
    const method = buf.readUInt16LE(off + 10)
    const crc = buf.readUInt32LE(off + 16)
    const csize = buf.readUInt32LE(off + 20)
    const usize = buf.readUInt32LE(off + 24)
    const nameLen = buf.readUInt16LE(off + 28)
    const extraLen = buf.readUInt16LE(off + 30)
    const commentLen = buf.readUInt16LE(off + 32)
    const localOffset = buf.readUInt32LE(off + 42)
    const name = buf.toString('utf8', off + 46, off + 46 + nameLen)
    off += 46 + nameLen + extraLen + commentLen
    if (buf.readUInt32LE(localOffset) !== 0x04034b50) fail('assinatura local inválida em ' + name)
    const lFlags = buf.readUInt16LE(localOffset + 6)
    const lMethod = buf.readUInt16LE(localOffset + 8)
    const lCsize = buf.readUInt32LE(localOffset + 18)
    const lUsize = buf.readUInt32LE(localOffset + 22)
    const lNameLen = buf.readUInt16LE(localOffset + 26)
    const lExtraLen = buf.readUInt16LE(localOffset + 28)
    if (lFlags !== flags || lMethod !== method || lCsize !== csize || lUsize !== usize) fail('cabeçalho local divergente em ' + name)
    if (buf.toString('utf8', localOffset + 30, localOffset + 30 + lNameLen) !== name) fail('nome divergente entre cabeçalho local e central: ' + name)
    const dataStart = localOffset + 30 + lNameLen + lExtraLen
    const body = buf.subarray(dataStart, dataStart + csize)
    if (body.length !== csize) fail('dados truncados em ' + name)
    let data
    if (method === 0) data = Buffer.from(body)
    else if (method === 8) data = zlib.inflateRawSync(body)
    else fail('método de compressão inesperado no zip: ' + method)
    if (data.length !== usize) fail('tamanho descompactado divergente em ' + name)
    if (crc32(data) !== crc) fail('CRC32 divergente em ' + name)
    out.push({ name, data, method })
  }
  if (off !== cdOffset + cdSize) fail('sobra de bytes no diretório central')
  return out
}

// ---------------------------------------------------------------------------
// Empacotamento
// ---------------------------------------------------------------------------

const wgtName = `EmmanFlix-TV-${version}-unsigned.wgt`
const entries = appFiles.map((f) => ({ name: f.rel, data: fs.readFileSync(f.full) }))
// config.xml precisa existir na raiz; a ordem não importa para o zip, mas
// deixamos config.xml e index.html primeiro para facilitar inspeção.
entries.sort((a, b) => {
  const rank = (n) => (n === 'config.xml' ? 0 : n === 'index.html' ? 1 : 2)
  return rank(a.name) - rank(b.name) || a.name.localeCompare(b.name)
})
const wgt = buildZip(entries)

fs.mkdirSync(buildDir, { recursive: true })
const outPath = path.join(buildDir, wgtName)
fs.writeFileSync(outPath, wgt)

// Pasta descompactada pronta para assinar pela interface (extensão Tizen TV:
// "Tizen TV: Build Signed Package") ou para conferir o conteúdo.
fs.rmSync(stageDir, { recursive: true, force: true })
for (const f of appFiles) {
  const target = path.join(stageDir, ...f.rel.split('/'))
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.copyFileSync(f.full, target)
}

// ---------------------------------------------------------------------------
// Verificação (lê o .wgt de volta e compara com a pasta app/)
// ---------------------------------------------------------------------------

const parsed = readZip(wgt)
const byName = new Map(parsed.map((e) => [e.name, e.data]))
if (byName.size !== parsed.length) fail('nomes duplicados no wgt')
if (!byName.has('config.xml')) fail('config.xml não está na raiz do wgt')
for (const f of appFiles) {
  if (!byName.has(f.rel)) fail('arquivo ausente no wgt: ' + f.rel)
  const src = fs.readFileSync(f.full)
  if (!src.equals(byName.get(f.rel))) fail('conteúdo divergente no wgt: ' + f.rel)
}
if (byName.size !== appFiles.length) fail('quantidade de arquivos inesperada no wgt')
for (const name of byName.keys()) {
  if (name.startsWith('/') || name.includes('\\') || name.split('/').includes('..')) fail('caminho suspeito no wgt: ' + name)
}
if (wgt.includes(Buffer.from('__MACOSX')) || wgt.includes(Buffer.from('.DS_Store'))) fail('lixo de sistema operacional no pacote')

const sha256 = crypto.createHash('sha256').update(wgt).digest('hex')
let compressibleBytes = 0
let storedBytes = 0
for (const e of parsed) {
  if (e.method === 8) compressibleBytes += e.data.length
  else storedBytes += e.data.length
}
console.log(`WGT (não assinado) gerado: ${outPath}`)
console.log(`  pacote: ${tizenApp.package}  app: ${tizenApp.id}  versão: ${version}`)
console.log(`  ícone: ${iconSize.width}x${iconSize.height}  arquivos: ${parsed.length}  tamanho: ${wgt.length} bytes (${Math.ceil(wgt.length / 1024)} KB)`)
console.log(`  SHA-256: ${sha256}`)
console.log(`  pasta para assinar (interface): ${stageDir}`)
console.log('  assinatura (Tizen SDK atual: extensão Tizen p/ VS Code + Baseline SDK, perfil Samsung):')
console.log(`    tz.exe pack -t wgt -s <perfil> -b "${outPath}" -o "${path.join(buildDir, `EmmanFlix-TV-${version}.wgt`)}"`)
console.log(`    tz.exe install -e "<IP_DA_TV>:26101" -p "${path.join(buildDir, `EmmanFlix-TV-${version}.wgt`)}"`)
console.log('    (tz.exe/sdb.exe ficam em %USERPROFILE%\\.tizen-extension-platform\\server\\sdktools\\data\\tools\\)')

if (!noCopy) {
  const targets = [
    path.join(repoRoot, wgtName),
    path.join(repoRoot, 'EmmanFlix-TV-unsigned.wgt')
  ]
  const desktop = path.join(os.homedir(), 'Desktop')
  if (fs.existsSync(desktop)) targets.push(path.join(desktop, 'EmmanFlix-TV-unsigned.wgt'))
  for (const t of targets) {
    fs.copyFileSync(outPath, t)
    console.log('  copiado: ' + t)
  }
}
