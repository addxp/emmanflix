// EmmanFlix TV (Samsung/Tizen) — camada de dados: servidor configurável, XHR
// (sem fetch, para rodar no Chromium antigo do Tizen 2.3+), lista/progresso em
// localStorage e streaming.
(function (root) {
  'use strict'

  var TV = root.TV = root.TV || {}
  var util = TV.util
  var esc = util.esc

  var DEFAULT_SERVER = 'https://emmanflix.squareweb.app'
  var SERVER_KEY = 'cl.tv.server.v1'
  var LIST_KEY = 'cl.list.v1'
  var PROGRESS_KEY = 'cl.progress.v1'
  var MAX_PROGRESS = 300

  var DIRECT_EXTS = { mp4: 1, m4v: 1, webm: 1, mov: 1, ogv: 1, mkv: 1 }
  var SUB_EXTS = { srt: 1, vtt: 1 }

  // -------------------------------------------------------------------------
  // Armazenamento local (com queda para memória se o localStorage falhar)
  // -------------------------------------------------------------------------

  var mem = {}

  function lsGet (key) {
    try { return root.localStorage.getItem(key) } catch (e) { return Object.prototype.hasOwnProperty.call(mem, key) ? mem[key] : null }
  }

  function lsSet (key, value) {
    try { root.localStorage.setItem(key, value) } catch (e) { mem[key] = String(value) }
  }

  function lsRemove (key) {
    try { root.localStorage.removeItem(key) } catch (e) { delete mem[key] }
  }

  function readJson (key, fallback) {
    try {
      var raw = lsGet(key)
      if (!raw) return fallback
      var val = JSON.parse(raw)
      return val === null || val === undefined ? fallback : val
    } catch (e) { return fallback }
  }

  function writeJson (key, value) {
    try { lsSet(key, JSON.stringify(value)) } catch (e) { /* armazenamento cheio */ }
  }

  // -------------------------------------------------------------------------
  // Servidor configurável
  // -------------------------------------------------------------------------

  function normalizeServer (input) {
    var s = String(input === null || input === undefined ? '' : input).replace(/^\s+|\s+$/g, '')
    if (!s) return ''
    if (!/^https?:\/\//i.test(s)) {
      if (/^(localhost|127\.0\.0\.1|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(s) || /^[\d.]+:\d+/.test(s)) s = 'http://' + s
      else s = 'https://' + s
    }
    s = s.replace(/\/+$/, '')
    if (/\s/.test(s)) return ''
    if (!/^https?:\/\/[A-Za-z0-9._~:\/?#\[\]@!$&'()*+,;=%-]+$/i.test(s)) return ''
    if (!/^https?:\/\/[^\/]+/i.test(s)) return ''
    if (s.length > 240) return ''
    return s
  }

  function getServer () {
    var saved = ''
    try { saved = lsGet(SERVER_KEY) || '' } catch (e) { saved = '' }
    return normalizeServer(saved) || DEFAULT_SERVER
  }

  function setServer (url) {
    var norm = normalizeServer(url)
    if (!norm) return ''
    lsSet(SERVER_KEY, norm)
    return norm
  }

  // -------------------------------------------------------------------------
  // XHR
  // -------------------------------------------------------------------------

  function rawRequest (method, url, body, timeoutMs, cb) {
    var done = false
    function finish (err, data, status) {
      if (done) return
      done = true
      cb(err, data, status)
    }
    var xhr
    try { xhr = new XMLHttpRequest() } catch (e) { finish(new Error('Sem conexão com o servidor do EmmanFlix')); return }
    try { xhr.open(method, url, true) } catch (e) { finish(new Error('Endereço do servidor inválido')); return }
    try { xhr.timeout = timeoutMs || 25000 } catch (e) { /* ignora */ }
    try { xhr.setRequestHeader('Accept', 'application/json') } catch (e) { /* ignora */ }
    if (body !== undefined && body !== null) {
      try { xhr.setRequestHeader('Content-Type', 'application/json') } catch (e) { /* ignora */ }
    }
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4) return
      var status = 0
      try { status = xhr.status } catch (e) { status = 0 }
      var data = null
      try { data = xhr.responseText ? JSON.parse(xhr.responseText) : null } catch (e) { data = null }
      if (status >= 200 && status < 300) { finish(null, data, status); return }
      if (status === 0) { finish(new Error('Sem conexão com o servidor do EmmanFlix. Verifique a internet da TV e o endereço do servidor.')); return }
      var msg = data && (data.message || data.error) ? String(data.message || data.error) : ('Erro ' + status)
      var err = new Error(msg)
      err.status = status
      err.code = data && data.error
      finish(err, data, status)
    }
    xhr.ontimeout = function () {
      finish(new Error('O servidor demorou demais para responder.'))
      try { xhr.abort() } catch (e) { /* ignora */ }
    }
    xhr.onerror = function () {
      finish(new Error('Sem conexão com o servidor do EmmanFlix. Verifique a internet da TV e o endereço do servidor.'))
    }
    try { xhr.send(body !== undefined && body !== null ? JSON.stringify(body) : null) } catch (e) {
      finish(new Error('Sem conexão com o servidor do EmmanFlix'))
    }
  }

  function request (method, path, body, cb) {
    var url = /^https?:\/\//i.test(path) ? path : (getServer() + path)
    rawRequest(method, url, body, 25000, cb)
  }

  function requestText (path, timeoutMs, cb) {
    var done = false
    function finish (err, text) {
      if (done) return
      done = true
      cb(err, text)
    }
    var xhr
    try { xhr = new XMLHttpRequest() } catch (e) { finish(new Error('Sem conexão')); return }
    var url = /^https?:\/\//i.test(path) ? path : (getServer() + path)
    try { xhr.open('GET', url, true) } catch (e) { finish(new Error('Endereço inválido')); return }
    try { xhr.timeout = timeoutMs || 45000 } catch (e) { /* ignora */ }
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4) return
      if (xhr.status >= 200 && xhr.status < 300) finish(null, xhr.responseText || '')
      else if (xhr.status === 0) finish(new Error('Sem conexão com o servidor'))
      else finish(new Error('O servidor respondeu ' + xhr.status))
    }
    xhr.ontimeout = function () {
      finish(new Error('Tempo esgotado ao buscar o arquivo'))
      try { xhr.abort() } catch (e) { /* ignora */ }
    }
    xhr.onerror = function () { finish(new Error('Sem conexão com o servidor')) }
    try { xhr.send(null) } catch (e) { finish(new Error('Sem conexão com o servidor')) }
  }

  // -------------------------------------------------------------------------
  // Minha Lista e progresso (mesmas chaves do site/app Android)
  // -------------------------------------------------------------------------

  function metaKey (type, id) { return type + ':' + id }

  function progressKey (type, id, season, episode) {
    if (season !== undefined && season !== null && episode !== undefined && episode !== null) {
      return type + ':' + id + ':' + season + ':' + episode
    }
    return type + ':' + id
  }

  var store = {
    getList: function () {
      var list = readJson(LIST_KEY, [])
      return Object.prototype.toString.call(list) === '[object Array]' ? list : []
    },
    isInList: function (type, id) {
      var list = store.getList()
      for (var i = 0; i < list.length; i++) {
        if (list[i] && list[i].type === type && list[i].id === id) return true
      }
      return false
    },
    toggleList: function (item) {
      var list = store.getList()
      var idx = -1
      for (var i = 0; i < list.length; i++) {
        if (list[i] && list[i].type === item.type && list[i].id === item.id) { idx = i; break }
      }
      if (idx >= 0) {
        list.splice(idx, 1)
        writeJson(LIST_KEY, list)
        return false
      }
      list.unshift({
        type: item.type,
        id: item.id,
        name: item.name,
        poster: item.poster || '',
        background: item.background || '',
        addedAt: new Date().getTime()
      })
      writeJson(LIST_KEY, list)
      return true
    },
    getProgress: function () {
      var data = readJson(PROGRESS_KEY, {})
      return data && typeof data === 'object' ? data : {}
    },
    getProgressFor: function (key) {
      var data = store.getProgress()
      return data[key] || null
    },
    saveProgress: function (entry) {
      var data = store.getProgress()
      var copy = util.extend({ updatedAt: new Date().getTime() }, entry)
      data[entry.key] = copy
      var keys = Object.keys(data)
      if (keys.length > MAX_PROGRESS) {
        keys.sort(function (a, b) { return (data[a].updatedAt || 0) - (data[b].updatedAt || 0) })
        for (var i = 0; i < keys.length - MAX_PROGRESS; i++) delete data[keys[i]]
      }
      writeJson(PROGRESS_KEY, data)
    },
    removeProgress: function (key) {
      var data = store.getProgress()
      if (Object.prototype.hasOwnProperty.call(data, key)) {
        delete data[key]
        writeJson(PROGRESS_KEY, data)
      }
    },
    clearAll: function () {
      lsRemove(LIST_KEY)
      lsRemove(PROGRESS_KEY)
    },
    // Um item por título (o episódio mais recente), para "Continuar assistindo".
    continueWatching: function () {
      var data = store.getProgress()
      var keys = Object.keys(data)
      var byTitle = {}
      var out = []
      for (var i = 0; i < keys.length; i++) {
        var entry = data[keys[i]]
        if (!entry || !entry.duration || entry.finished) continue
        var ratio = entry.currentTime / entry.duration
        if (entry.currentTime < 15 || ratio >= 0.97) continue
        var prev = byTitle[entry.metaKey]
        if (!prev || (entry.updatedAt || 0) > (prev.updatedAt || 0)) byTitle[entry.metaKey] = entry
      }
      var mk = Object.keys(byTitle)
      for (var j = 0; j < mk.length; j++) out.push(byTitle[mk[j]])
      out.sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0) })
      return out
    }
  }

  // -------------------------------------------------------------------------
  // API
  // -------------------------------------------------------------------------

  var Api = {
    DEFAULT_SERVER: DEFAULT_SERVER,
    normalizeServer: normalizeServer,
    getServer: getServer,
    setServer: setServer,
    request: request,
    requestText: requestText,
    rawRequest: rawRequest,
    url: function (path) { return getServer() + path },

    checkServer: function (url, cb) {
      var norm = normalizeServer(url)
      if (!norm) { cb(new Error('Endereço inválido. Use algo como https://emmanflix.squareweb.app')); return }
      rawRequest('GET', norm + '/api/manifests', null, 15000, function (err, data) {
        if (err) { cb(err); return }
        if (!data || !data.addons) { cb(new Error('O endereço respondeu, mas não parece ser um servidor do EmmanFlix.')); return }
        cb(null, data, norm)
      })
    },

    getManifests: function (cb) { request('GET', '/api/manifests', null, cb) },

    getCatalog: function (addon, type, id, extra, cb) {
      var parts = []
      if (extra) {
        var keys = Object.keys(extra)
        for (var i = 0; i < keys.length; i++) {
          var k = keys[i]
          var v = extra[k]
          if (v === undefined || v === null || v === '') continue
          parts.push(k + '=' + encodeURIComponent(v))
        }
      }
      var qs = 'addon=' + encodeURIComponent(addon) + '&type=' + encodeURIComponent(type) + '&id=' + encodeURIComponent(id) + '&extra=' + encodeURIComponent(parts.join('&'))
      request('GET', '/api/catalog?' + qs, null, cb)
    },

    getMeta: function (type, id, addon, cb) {
      if (typeof addon === 'function') { cb = addon; addon = '' }
      var qs = 'type=' + encodeURIComponent(type) + '&id=' + encodeURIComponent(id) + (addon ? '&addon=' + encodeURIComponent(addon) : '')
      request('GET', '/api/meta?' + qs, null, cb)
    },

    search: function (q, cb) { request('GET', '/api/search?q=' + encodeURIComponent(q), null, cb) },

    getStreams: function (type, id, cb) {
      request('GET', '/api/stream?type=' + encodeURIComponent(type) + '&id=' + encodeURIComponent(id), null, cb)
    },

    getCertification: function (imdb, cb) {
      request('GET', '/api/certification?imdb=' + encodeURIComponent(imdb), null, cb)
    },

    addTorrent: function (body, cb) { request('POST', '/api/torrent', body || {}, cb) },
    getTorrent: function (hash, cb) { request('GET', '/api/torrent/' + encodeURIComponent(hash), null, cb) },
    removeTorrent: function (hash, cb) {
      request('DELETE', '/api/torrent/' + encodeURIComponent(hash), null, function () { if (cb) cb() })
    }
  }

  // Tradução de textos (sinopses) para pt-BR com cache local.
  var trCache = {}
  Api.translateTexts = function (texts, cb) {
    var arr = Object.prototype.toString.call(texts) === '[object Array]' ? texts : [texts]
    arr = arr.map(function (t) { return String(t === null || t === undefined ? '' : t) })
    var missing = []
    var seen = {}
    for (var i = 0; i < arr.length; i++) {
      var t = arr[i]
      if (!t.replace(/\s+/g, '')) continue
      if (Object.prototype.hasOwnProperty.call(trCache, t) || seen[t]) continue
      seen[t] = 1
      missing.push(t)
    }
    function done () {
      cb(arr.map(function (x) { return Object.prototype.hasOwnProperty.call(trCache, x) ? trCache[x] : x }))
    }
    if (!missing.length) { done(); return }
    request('POST', '/api/translate', { texts: missing }, function (err, data) {
      var list = !err && data && data.translations ? data.translations : []
      if (!err) {
        for (var j = 0; j < missing.length; j++) {
          var val = typeof list[j] === 'string' && list[j].replace(/\s+/g, '') ? list[j] : missing[j]
          trCache[missing[j]] = val
        }
      }
      done()
    })
  }

  // -------------------------------------------------------------------------
  // Imagens e rótulos
  // -------------------------------------------------------------------------

  Api.posterUrl = function (url, size) {
    if (!url) return ''
    return String(url).replace(/\/(poster)\/(small|medium|large)\//, '/$1/' + (size || 'medium') + '/')
  }
  Api.backdropUrl = function (url, size) {
    if (!url) return ''
    return String(url).replace(/\/(background)\/(small|medium|large)\//, '/$1/' + (size || 'large') + '/')
  }

  var GENRE_PT = {
    Action: 'Ação', Adventure: 'Aventura', Animation: 'Animação', Biography: 'Biografia', Comedy: 'Comédia',
    Crime: 'Crime', Documentary: 'Documentário', Drama: 'Drama', Family: 'Família', Fantasy: 'Fantasia',
    History: 'História', Horror: 'Terror', Mystery: 'Mistério', Romance: 'Romance', 'Sci-Fi': 'Ficção científica',
    Sport: 'Esporte', Thriller: 'Suspense', War: 'Guerra', Western: 'Faroeste', 'Reality-TV': 'Reality show',
    'Talk-Show': 'Talk show', 'Game-Show': 'Game show', Music: 'Música', Musical: 'Musical', News: 'Notícias',
    Short: 'Curta-metragem', 'Film-Noir': 'Noir', 'Sci-Fi & Fantasy': 'Ficção científica e fantasia'
  }
  function genreLabel (g) { return GENRE_PT[g] || g }

  var STATUS_PT = {
    'returning series': 'Em andamento',
    'in production': 'Em produção',
    ended: 'Finalizada',
    canceled: 'Cancelada',
    cancelled: 'Cancelada',
    planned: 'Planejada',
    pilot: 'Piloto'
  }
  function statusLabel (raw) {
    var key = String(raw || '').replace(/^\s+|\s+$/g, '').toLowerCase()
    return STATUS_PT[key] || raw
  }

  function certLabel (raw) {
    var value = String(raw === null || raw === undefined ? '' : raw).replace(/^\s+|\s+$/g, '')
    if (!value) return ''
    var up = value.toUpperCase()
    if (up === 'L' || up === 'LIVRE' || up === 'FREE') return 'Livre'
    if (/^\d{1,2}$/.test(value)) return Number(value) + ' anos'
    return value
  }

  function listText (v) {
    if (Object.prototype.toString.call(v) === '[object Array]') {
      return v.filter(function (x) { return !!x }).join(', ')
    }
    return v || ''
  }

  // -------------------------------------------------------------------------
  // Fontes (streams): análise e pontuação (mesma lógica do site/app)
  // -------------------------------------------------------------------------

  var PT_AUDIO_RE = /dublado|dublada|portugu[eê]s|\bpt[-_ ]?br\b|\bptbr\b|\bnacional\b|bludv|dual[.\s_-]?áudio/i
  var FLAG_RE = /\uD83C\uDDF5\uD83C\uDDF9|\uD83C\uDDE7\uD83C\uDDF7/

  function ptAudioFromLangLine (rawTitle) {
    var lines = String(rawTitle || '').split(/\r?\n/)
    var last = ''
    for (var i = lines.length - 1; i >= 0; i--) {
      var t = lines[i].replace(/^\s+|\s+$/g, '')
      if (t) { last = t; break }
    }
    if (!FLAG_RE.test(last)) return false
    return /\b(dublado|dual|multi)\b/i.test(last)
  }

  function parseSeeds (text) {
    var m = /\uD83D\uDC64\s*(\d+)/.exec(text || '')
    return m ? Number(m[1]) : null
  }

  function parseSizeBytes (text) {
    var m = /\uD83D\uDCBE\s*([\d.,]+)\s*([KMGT]?B)/i.exec(text || '')
    if (!m) return null
    var num = Number(m[1].replace(/,/g, '.'))
    if (!isFinite(num)) return null
    var mult = { B: 1, KB: 1024, MB: 1024 * 1024, GB: 1024 * 1024 * 1024, TB: 1024 * 1024 * 1024 * 1024 }[m[2].toUpperCase()] || 0
    return mult ? num * mult : null
  }

  function parseStream (stream) {
    var nameLines = String(stream.name || '').split('\n').map(function (s) { return s.replace(/^\s+|\s+$/g, '') }).filter(function (s) { return !!s })
    var titleLines = String(stream.title || '').split('\n').map(function (s) { return s.replace(/^\s+|\s+$/g, '') }).filter(function (s) { return !!s })
    var addonName = (stream._addon || nameLines[0] || 'Addon').replace(/\s*\n\s*/g, ' ').replace(/^\s+|\s+$/g, '')
    var quality = nameLines.length > 1 ? nameLines.slice(1).join(' ') : (nameLines[0] || 'Fonte')
    if (nameLines.length > 1 && /^torrentio$/i.test(nameLines[0])) quality = nameLines.slice(1).join(' ')
    quality = quality.replace(/\s*\|\s*/g, ' · ').replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '')
    var label = quality.length > 20 ? quality.slice(0, 19).replace(/^\s+|\s+$/g, '') + '…' : (quality || 'Fonte')
    var filename = stream.behaviorHints && stream.behaviorHints.filename ? stream.behaviorHints.filename : ''
    var ext = util.extFromName(filename)
    if (!ext) {
      for (var i = 1; i < titleLines.length; i++) {
        var e = util.extFromName(titleLines[i].replace(/\s+/g, '.'))
        if (e) { ext = e; break }
      }
    }
    var main = titleLines[0] || filename || addonName
    var details = titleLines.slice(1).join(' ')
    var isTorrent = !!stream.infoHash
    var isDirectUrl = !isTorrent && typeof stream.url === 'string' && !!stream.url
    return {
      raw: stream,
      addonName: addonName,
      label: label || 'Fonte',
      main: main,
      details: details,
      ext: ext,
      infoHash: stream.infoHash ? String(stream.infoHash).toLowerCase() : '',
      fileIdx: typeof stream.fileIdx === 'number' && stream.fileIdx % 1 === 0 ? stream.fileIdx : null,
      url: isDirectUrl ? stream.url : '',
      filename: filename,
      isTorrent: isTorrent,
      isDirectUrl: isDirectUrl
    }
  }

  function enrichStream (p) {
    var text = p.label + ' ' + p.main + ' ' + p.details + ' ' + p.ext + ' ' + p.filename
    var rawTitle = p.raw && p.raw.title ? p.raw.title : ''
    var seeds = parseSeeds(p.details)
    if (seeds === null) seeds = parseSeeds(rawTitle)
    var sizeBytes = parseSizeBytes(p.details)
    if (sizeBytes === null) sizeBytes = parseSizeBytes(rawTitle)
    var ptAudio = PT_AUDIO_RE.test(text) || ptAudioFromLangLine(rawTitle)
    var direct = !p.isTorrent || DIRECT_EXTS[p.ext] === 1
    var is4k = /\b(2160p|4k)\b/i.test(text)
    var is1080 = /\b(1080p|1080i|fhd)\b/i.test(text)
    var is720 = /\b720p\b/i.test(text)
    var hevc = /\b(hevc|h\.?265|x265)\b/i.test(text)
    var av1 = /\bav1\b/i.test(text)
    var h264 = /\b(h\.?264|x264)\b/i.test(text)
    var remux = /\bremux\b/i.test(text)

    var score = 0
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
      var gb = sizeBytes / (1024 * 1024 * 1024)
      if (gb > 30) score -= 140
      else if (gb > 12) score -= 90
      else if (gb > 6) score -= 45
      else if (gb > 0 && gb <= 3.5) score += 30
    }
    return util.extend({}, p, {
      _seeds: seeds,
      _sizeBytes: sizeBytes,
      _ptAudio: ptAudio,
      _direct: direct,
      _is1080: is1080,
      _is720: is720,
      _is4k: is4k,
      _hevc: hevc,
      _av1: av1,
      _h264: h264,
      _score: score,
      _idx: 0
    })
  }

  function prepareStreams (list) {
    var out = []
    for (var i = 0; i < list.length; i++) {
      var p = enrichStream(parseStream(list[i] || {}))
      p._idx = i
      out.push(p)
    }
    out.sort(function (a, b) {
      if (b._score !== a._score) return b._score - a._score
      return a._idx - b._idx
    })
    return out
  }

  function subtitleTracks (files) {
    if (Object.prototype.toString.call(files) !== '[object Array]') return []
    var subs = []
    for (var i = 0; i < files.length; i++) {
      var f = files[i]
      if (!f || !SUB_EXTS[String(f.ext || '').toLowerCase()]) continue
      var lower = String(f.name || '').toLowerCase()
      var lang = 'und'
      var label = f.name
      if (/(^|[.\s_-])(pt[-_]?br|pob|ptbr)([.\s_-]|$)|portugu[eê]s|brazil|dublado/.test(lower)) { lang = 'pt-BR'; label = 'Português (BR)' }
      else if (/(^|[.\s_-])(pt|por)([.\s_-]|$)|portuguese/.test(lower)) { lang = 'pt'; label = 'Português' }
      else if (/(^|[.\s_-])(en|eng)([.\s_-]|$)|english/.test(lower)) { lang = 'en'; label = 'English' }
      else if (/(^|[.\s_-])(es|spa|esp)([.\s_-]|$)|spanish|español/.test(lower)) { lang = 'es'; label = 'Español' }
      else if (/(^|[.\s_-])(fr|fre|fra)([.\s_-]|$)|french/.test(lower)) { lang = 'fr'; label = 'Français' }
      else if (/(^|[.\s_-])(de|ger|deu)([.\s_-]|$)|german/.test(lower)) { lang = 'de'; label = 'Deutsch' }
      subs.push(util.extend({}, f, { lang: lang, label: label }))
    }
    var priority = { 'pt-BR': 0, pt: 1, en: 2, es: 4, fr: 5, de: 6 }
    subs.sort(function (a, b) {
      var pa = priority[a.lang] === undefined ? 9 : priority[a.lang]
      var pb = priority[b.lang] === undefined ? 9 : priority[b.lang]
      if (pa !== pb) return pa - pb
      return (a.index || 0) - (b.index || 0)
    })
    return subs
  }

  TV.Api = Api
  TV.store = store
  TV.data = {
    DIRECT_EXTS: DIRECT_EXTS,
    SUB_EXTS: SUB_EXTS,
    metaKey: metaKey,
    progressKey: progressKey,
    genreLabel: genreLabel,
    statusLabel: statusLabel,
    certLabel: certLabel,
    listText: listText,
    parseStream: parseStream,
    enrichStream: enrichStream,
    prepareStreams: prepareStreams,
    subtitleTracks: subtitleTracks
  }
})(window)
