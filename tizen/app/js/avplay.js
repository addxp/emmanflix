// EmmanFlix TV (Samsung/Tizen) — motor de mídia do player.
//
// No Tizen o elemento <video> não toca HLS de forma confiável; o player nativo
// das TVs Samsung é o AVPlay (webapis.avplay), que também toca MP4/MKV e HLS.
// TV.Media.create(videoEl) devolve:
//   - um adaptador com a mesma interface usada pelo player.js
//     (src, load, play, pause, currentTime, duration, paused, ended, readyState,
//     addEventListener...), implementado sobre webapis.avplay; ou
//   - o próprio <video>, quando webapis.avplay não existe (navegador comum).
//
// O AVPlay desenha o vídeo no plano de vídeo da TV, abaixo de toda a camada
// web. Enquanto ele está no comando, o adaptador liga a classe "av-player-on"
// no <html>: o css deixa html/body/.player transparentes e esconde #app, então
// só os controles do player ficam por cima do vídeo.
(function (root) {
  'use strict'

  var TV = root.TV = root.TV || {}
  var util = TV.util
  var doc = root.document

  var OBJECT_ID = 'emmanflixAvObject'
  var TRANSPARENT_CLASS = 'av-player-on'
  var SEEK_DELAY_MS = 30
  var SEEK_TIMEOUT_MS = 10000
  var DISPLAY_W = 1920
  var DISPLAY_H = 1080

  function getAvplay () {
    try {
      if (root.webapis && root.webapis.avplay) return root.webapis.avplay
    } catch (e) {}
    return null
  }

  function available () {
    return Boolean(getAvplay())
  }

  function setTransparent (on) {
    try {
      var el = doc && doc.documentElement
      if (!el || !util) return
      if (on) util.addClass(el, TRANSPARENT_CLASS)
      else util.removeClass(el, TRANSPARENT_CLASS)
    } catch (e) {}
  }

  // O elemento <object type="application/avplayer"> precisa existir no documento
  // para o AVPlay criar o plano de vídeo. Fica no topo do <body>, transparente e
  // sem capturar eventos; o tamanho real vem de setDisplayRect(0, 0, 1920, 1080).
  function ensureObject (show) {
    try {
      var el = doc.getElementById(OBJECT_ID)
      if (el) {
        if (show) el.style.display = ''
        return el
      }
      el = doc.createElement('object')
      el.id = OBJECT_ID
      el.setAttribute('type', 'application/avplayer')
      el.setAttribute('style', 'position:absolute;left:0;top:0;width:100%;height:100%;background:transparent;pointer-events:none;border:0;')
      var parent = doc.body || doc.documentElement
      if (parent) parent.insertBefore(el, parent.firstChild)
      return el
    } catch (e) { return null }
  }

  // Fora do Tizen (navegador/PC) não existe o plugin application/avplayer; o
  // <object> mostraria o ícone de "plug-in sem suporte". Esconde só nesse caso:
  // no Tizen real o objeto continua visível (é o plano de vídeo do AVPlay).
  function hideObjectWhenUnsupported () {
    try {
      if (available()) return
      var el = doc && doc.getElementById(OBJECT_ID)
      if (el) el.style.display = 'none'
    } catch (e) {}
  }

  function errorText (detail) {
    if (!detail) return 'Falha no player nativo'
    if (typeof detail === 'string') return detail
    var parts = []
    try {
      if (detail.name) parts.push(String(detail.name))
      if (detail.message) parts.push(String(detail.message))
    } catch (e) {}
    if (parts.length) return parts.join(': ')
    try { return String(detail) } catch (e2) { return 'Falha no player nativo' }
  }

  function isHlsUrl (url) {
    return /\.m3u8(\?|#|$)/i.test(String(url || ''))
  }

  function createAvAdapter (av) {
    var handlers = {}
    var src = ''
    var gen = 0
    var openTimer = null
    var seekDelayTimer = null
    var seekTimeout = null
    var avState = 'NONE'
    var prepared = false
    var playingEmitted = false
    var paused = true
    var ended = false
    var readyState = 0
    var curMs = 0
    var durMs = 0
    var durKnown = false
    var isHls = false
    var error = null
    var seeking = false
    var pendingSeekMs = null
    var volume = 1
    var destroyed = false

    var adapter = {}

    function emit (type) {
      var list = handlers[type]
      if (!list || !list.length) return
      var copy = list.slice()
      var ev = { type: type, target: adapter, currentTarget: adapter }
      for (var i = 0; i < copy.length; i++) {
        try { copy[i].call(adapter, ev) } catch (err) {
          // Como em um EventTarget real: o erro do listener não interrompe os
          // demais nem o callback nativo; reaparece no console global.
          ;(function (e) { setTimeout(function () { throw e }, 0) })(err)
        }
      }
    }

    function stopAv () {
      // Só chama stop/close se existe uma sessão aberta (estado != NONE):
      // evita operações inválidas quando o player já está fechado.
      if (avState === 'NONE') return
      try { av.stop() } catch (e) {}
      try { av.close() } catch (e2) {}
      avState = 'NONE'
    }

    function resetSeek () {
      clearTimeout(seekDelayTimer); seekDelayTimer = null
      clearTimeout(seekTimeout); seekTimeout = null
      seeking = false
      pendingSeekMs = null
    }

    // Encerra a sessão AVPlay e invalida callbacks antigos (gen).
    function closeSession () {
      gen++
      clearTimeout(openTimer); openTimer = null
      resetSeek()
      stopAv()
      avState = 'NONE'
      prepared = false
      readyState = 0
      setTransparent(false)
    }

    function hardReset () {
      gen++
      clearTimeout(openTimer); openTimer = null
      resetSeek()
      stopAv()
      avState = 'NONE'
      prepared = false
      playingEmitted = false
      paused = true
      ended = false
      readyState = 0
      curMs = 0
      durMs = 0
      durKnown = false
      error = null
      setTransparent(false)
    }

    function makeListener (myGen) {
      return {
        onbufferingstart: function () {
          if (myGen !== gen || !prepared || paused || ended) return
          readyState = 2
          if (playingEmitted) emit('waiting')
        },
        onbufferingprogress: function () {
          if (myGen !== gen || !prepared) return
          emit('progress')
        },
        onbufferingcomplete: function () {
          if (myGen !== gen || !prepared || paused || ended) return
          readyState = 4
          if (!playingEmitted) {
            playingEmitted = true
            emit('playing')
          }
          if (myGen === gen) emit('progress')
        },
        oncurrentplaytime: function (ms) {
          if (myGen !== gen || !prepared || ended) return
          var n = Number(ms)
          if (isFinite(n) && n >= 0) curMs = n
          if (paused) return
          readyState = 4
          if (!playingEmitted) {
            playingEmitted = true
            emit('playing')
          }
          if (myGen === gen) emit('timeupdate')
        },
        onstreamcompleted: function () {
          if (myGen !== gen) return
          onCompleted(myGen)
        },
        onerror: function (type, data) {
          if (myGen !== gen) return
          onFailure(myGen, type || data || 'Erro no player nativo')
        },
        onevent: function () {},
        onsubtitlechange: function () {},
        ondrmevent: function () {}
      }
    }

    function onCompleted (myGen) {
      if (myGen !== gen) return
      ended = true
      paused = true
      if (durKnown) curMs = durMs
      // Fecha o AVPlay antes de avisar o player: o player.js pode abrir outra
      // fonte ou tentar HLS dentro do handler de 'ended'.
      closeSession()
      emit('ended')
    }

    function onFailure (myGen, detail) {
      if (myGen !== gen) return
      var msg = errorText(detail)
      error = { code: 4, message: msg }
      paused = true
      closeSession()
      emit('error')
    }

    function onPrepared (myGen) {
      if (myGen !== gen) return
      avState = 'READY'
      prepared = true
      paused = true
      readyState = 4
      durMs = 0
      try {
        var d = Number(av.getDuration())
        if (isFinite(d) && d > 0) durMs = d
      } catch (e) { durMs = 0 }
      durKnown = durMs > 0
      try {
        var c = Number(av.getCurrentTime())
        if (isFinite(c) && c > 0) curMs = c
      } catch (e2) {}
      emit('loadedmetadata')
      if (myGen !== gen) return
      emit('durationchange')
      if (myGen !== gen) return
      emit('canplay')
    }

    function startOpen (myGen) {
      if (myGen !== gen) return
      try {
        stopAv()
        ensureObject(true)
        av.open(src)
        avState = 'IDLE'
        try { av.setDisplayRect(0, 0, DISPLAY_W, DISPLAY_H) } catch (e) {}
        try {
          if (typeof av.setDisplayMethod === 'function') av.setDisplayMethod('PLAYER_DISPLAY_MODE_LETTER_BOX')
        } catch (e2) {}
        av.setListener(makeListener(myGen))
        av.prepareAsync(function () { onPrepared(myGen) }, function (err) { onFailure(myGen, err) })
      } catch (err) {
        onFailure(myGen, err)
      }
    }

    function seekProperty (value) {
      var sec = Number(value)
      if (!isFinite(sec) || sec < 0) return
      if (!prepared || isHls || !durKnown || durMs <= 0) return
      if (avState !== 'READY' && avState !== 'PLAYING' && avState !== 'PAUSED') return
      var ms = Math.round(Math.min(sec, durMs / 1000) * 1000)
      if (ms < 0) ms = 0
      // Otimista: o OSD e a barra mostram o destino na hora; o AVPlay confirma
      // (ou o tempo real volta) em seeked/timeupdate.
      curMs = ms
      pendingSeekMs = ms
      pumpSeek()
    }

    function pumpSeek () {
      // O AVPlay aceita um seekTo por vez. O seekTo pode bloquear a thread até
      // ter dados no destino; por isso o atraso curto deixa o OSD aparecer antes.
      if (seeking || pendingSeekMs === null) return
      var target = pendingSeekMs
      pendingSeekMs = null
      var myGen = gen
      seeking = true
      seekDelayTimer = setTimeout(function () {
        seekDelayTimer = null
        if (myGen !== gen) { seeking = false; return }
        var finished = false
        var finish = function (ok) {
          if (finished) return
          finished = true
          clearTimeout(seekTimeout); seekTimeout = null
          if (myGen !== gen) return
          seeking = false
          if (ok) {
            curMs = target
          } else {
            try {
              var real = Number(av.getCurrentTime())
              if (isFinite(real) && real >= 0) curMs = real
            } catch (e) {}
          }
          emit('seeked')
          if (myGen !== gen) return
          emit('timeupdate')
          if (myGen === gen) pumpSeek()
        }
        seekTimeout = setTimeout(function () { finish(false) }, SEEK_TIMEOUT_MS)
        try {
          av.seekTo(target, function () { finish(true) }, function () { finish(false) })
        } catch (e) { finish(false) }
      }, SEEK_DELAY_MS)
    }

    // ---- interface compatível com <video> ----

    adapter.engineKind = 'avplay'
    adapter.load = function () {
      hardReset()
      if (!src || destroyed) return
      isHls = isHlsUrl(src)
      var myGen = gen
      // Antes do open: fundo transparente para o plano de vídeo aparecer.
      setTransparent(true)
      openTimer = setTimeout(function () {
        openTimer = null
        if (myGen !== gen) return
        startOpen(myGen)
      }, 0)
    }

    adapter.play = function () {
      if (destroyed || !src || !prepared || avState === 'NONE') return null
      if (avState === 'PLAYING' && !paused) {
        if (!playingEmitted) {
          playingEmitted = true
          readyState = 4
          emit('playing')
        }
        return null
      }
      try {
        av.play()
        avState = 'PLAYING'
      } catch (e) {
        onFailure(gen, e)
        return null
      }
      paused = false
      ended = false
      emit('play')
      if (destroyed || !prepared) return null
      if (playingEmitted) {
        // Retomada depois de pausa.
        readyState = 4
        emit('playing')
      } else {
        // Primeira reprodução: o player.js mostra "Carregando…" se demorar;
        // o estado tocando chega no primeiro oncurrentplaytime/onbufferingcomplete.
        readyState = 2
        emit('waiting')
      }
      return null
    }

    adapter.pause = function () {
      if (destroyed || !prepared || paused || ended) return
      if (avState === 'PLAYING' || avState === 'PAUSED') {
        try {
          av.pause()
          avState = 'PAUSED'
        } catch (e) { return }
      }
      paused = true
      emit('pause')
    }

    adapter.addEventListener = function (type, fn) {
      if (typeof fn !== 'function') return
      if (!handlers[type]) handlers[type] = []
      handlers[type].push(fn)
    }

    adapter.removeEventListener = function (type, fn) {
      var list = handlers[type]
      if (!list) return
      for (var i = list.length - 1; i >= 0; i--) if (list[i] === fn) list.splice(i, 1)
    }

    adapter.removeAttribute = function (name) {
      if (String(name).toLowerCase() === 'src') src = ''
    }

    adapter.appendChild = function (node) { return node }
    adapter.querySelectorAll = function () { return [] }
    adapter.querySelector = function () { return null }

    adapter.destroy = function () {
      destroyed = true
      hardReset()
      handlers = {}
      src = ''
    }

    Object.defineProperty(adapter, 'src', {
      get: function () { return src },
      set: function (value) { src = value === null || value === undefined ? '' : String(value) }
    })
    Object.defineProperty(adapter, 'currentTime', {
      get: function () { return curMs / 1000 },
      set: seekProperty
    })
    Object.defineProperty(adapter, 'duration', {
      get: function () { return (!isHls && durKnown && durMs > 0) ? durMs / 1000 : NaN }
    })
    Object.defineProperty(adapter, 'paused', {
      get: function () { return paused }
    })
    Object.defineProperty(adapter, 'ended', {
      get: function () { return ended }
    })
    Object.defineProperty(adapter, 'readyState', {
      get: function () { return readyState }
    })
    Object.defineProperty(adapter, 'buffered', {
      get: function () { return { length: 0 } }
    })
    Object.defineProperty(adapter, 'error', {
      get: function () { return error }
    })
    Object.defineProperty(adapter, 'volume', {
      get: function () { return volume },
      // O AVPlay não expõe volume próprio: quem controla é o volume da TV.
      set: function (value) {
        var n = Number(value)
        if (isFinite(n)) volume = Math.max(0, Math.min(1, n))
      }
    })
    Object.defineProperty(adapter, 'muted', {
      get: function () { return false },
      set: function () {}
    })

    return adapter
  }

  hideObjectWhenUnsupported()

  TV.Media = {
    available: available,
    create: function (videoEl) {
      var av = getAvplay()
      if (!av) return videoEl
      return createAvAdapter(av)
    }
  }
})(window)
