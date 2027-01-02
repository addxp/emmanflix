// EmmanFlix TV — núcleo do aplicativo: boot, rotas, navegação e histórico.
(function (root) {
  'use strict'

  var TV = root.TV = root.TV || {}
  var util = TV.util, UI = TV.UI, Api = TV.Api, Nav = TV.Nav

  var state = {
    boot: null,
    route: null,
    history: [],
    token: 0,
    booting: true,
    initialDone: false,
    pendingRoute: null,
    inited: false
  }
  var cleanups = []

  var NAV_ROUTES = {
    home: { name: 'home', params: {} },
    movies: { name: 'movies', params: { sort: 'popular' } },
    series: { name: 'series', params: { sort: 'popular' } },
    library: { name: 'library', params: {} },
    search: { name: 'search', params: {} },
    settings: { name: 'settings', params: {} }
  }

  var App = {
    boot: null,
    catalogFor: catalogFor,
    filterOptionsFor: filterOptionsFor,
    navigate: navigate,
    back: back,
    reloadBoot: reloadBoot,
    setTitle: setTitle,
    openTitle: openTitle
  }
  TV.App = App

  function setTitle (title) {
    document.title = title || 'EmmanFlix TV'
  }

  function runCleanups () {
    var list = cleanups
    cleanups = []
    for (var i = 0; i < list.length; i++) {
      try { list[i]() } catch (e) {}
    }
  }

  // -------------------------------------------------------------------------
  // Catálogo (manifests dos addons)
  // -------------------------------------------------------------------------

  function catalogFor (type, catalogId, extraName) {
    var boot = state.boot
    if (!boot || !boot.addons) return null
    for (var a = 0; a < boot.addons.length; a++) {
      var addon = boot.addons[a]
      var manifest = addon && addon.manifest ? addon.manifest : {}
      var catalogs = manifest.catalogs || []
      for (var c = 0; c < catalogs.length; c++) {
        var cat = catalogs[c]
        if (!cat || cat.type !== type || cat.id !== catalogId) continue
        if (extraName) {
          var supported = cat.extraSupported || (cat.extra || []).map(function (e) { return e && e.name })
          if (supported.indexOf(extraName) < 0) continue
        }
        return { addon: addon.base, catalog: cat }
      }
    }
    return null
  }

  function filterOptionsFor (info) {
    if (!info) return []
    var extra = info.catalog.extra || []
    for (var i = 0; i < extra.length; i++) {
      if (extra[i] && extra[i].name === 'genre' && Object.prototype.toString.call(extra[i].options) === '[object Array]' && extra[i].options.length) {
        return extra[i].options
      }
    }
    return Object.prototype.toString.call(info.catalog.genres) === '[object Array]' ? info.catalog.genres : []
  }

  // -------------------------------------------------------------------------
  // Boot / servidor
  // -------------------------------------------------------------------------

  function loadBoot (cb) {
    Api.getManifests(function (err, data) {
      if (!err && data && Object.prototype.toString.call(data.addons) === '[object Array]') {
        state.boot = {
          version: data.version || '',
          addons: data.addons,
          ffmpeg: data.ffmpeg || { available: false },
          translate: data.translate !== false,
          torrents: data.torrents || 0,
          error: ''
        }
      } else {
        state.boot = {
          version: '',
          addons: [],
          ffmpeg: { available: false },
          translate: false,
          error: (err && err.message) || 'Resposta inválida do servidor'
        }
      }
      App.boot = state.boot
      if (cb) cb(state.boot)
    })
  }

  function reloadBoot (cb) {
    loadBoot(function (boot) {
      if (cb) { cb(boot); return }
      if (state.route) renderRoute()
    })
  }

  // -------------------------------------------------------------------------
  // Rotas
  // -------------------------------------------------------------------------

  function setActiveNav (name) {
    var nav = document.getElementById('tvNav')
    var settings = document.querySelector('#tvHeader [data-nav="settings"]')
    var all = []
    if (nav) all = all.concat(util.$$('[data-nav]', nav))
    if (settings) all.push(settings)
    for (var i = 0; i < all.length; i++) {
      if (name && all[i].getAttribute('data-nav') === name) util.addClass(all[i], 'active')
      else util.removeClass(all[i], 'active')
    }
  }

  function go (route, opts) {
    if (!route || !route.name) return
    opts = opts || {}
    if (state.booting && !state.initialDone) { state.pendingRoute = route; return }
    if (state.route && !opts.replace) {
      var curKey = state.route.name + '|' + JSON.stringify(state.route.params || {})
      var nextKey = route.name + '|' + JSON.stringify(route.params || {})
      if (curKey !== nextKey) {
        // Evita duplicar a mesma rota no topo do histórico.
        var top = state.history.length ? state.history[state.history.length - 1] : null
        if (!top || (top.name + '|' + JSON.stringify(top.params || {})) !== curKey) {
          state.history.push(state.route)
        }
      }
    }
    state.route = { name: route.name, params: util.extend({}, route.params || {}) }
    renderRoute()
  }

  function navigate (route, opts) { go(route, opts) }

  function refreshCurrent (overrides) {
    if (!state.route) return
    if (overrides) state.route = { name: state.route.name, params: util.extend({}, state.route.params || {}, overrides) }
    if (state.boot && state.boot.error) {
      loadBoot(function () { renderRoute(false) })
      return
    }
    renderRoute(false)
  }

  function back () {
    if (state.history.length) {
      state.route = state.history.pop()
      // "restoring": as telas podem devolver rolagem, filtros e foco de onde
      // o usuário saiu (ex.: voltar dos detalhes para o meio de uma grade).
      renderRoute(true)
      return
    }
    UI.confirm({
      title: 'Sair do EmmanFlix?',
      text: 'Você vai voltar para a tela inicial da TV.',
      okLabel: 'Sair',
      cancelLabel: 'Continuar assistindo',
      danger: true,
      onOk: exitApp
    })
  }

  function exitApp () {
    var called = false
    // Tizen TV: encerra o aplicativo pelo framework (equivalente ao botão Sair).
    try {
      if (root.tizen && root.tizen.application && typeof root.tizen.application.getCurrentApplication === 'function') {
        var current = root.tizen.application.getCurrentApplication()
        if (current && typeof current.exit === 'function') {
          current.exit()
          called = true
        }
      }
    } catch (e) { called = false }
    // Fallbacks (webOS/navegador de testes).
    if (!called) {
      try {
        if (root.webOS && typeof root.webOS.platformBack === 'function') {
          root.webOS.platformBack()
          called = true
        }
      } catch (e2) { called = false }
    }
    if (!called) {
      try { root.close() } catch (e3) {}
    }
  }

  function resolveView (name) {
    if (name === 'home') return TV.Views.home
    if (name === 'movies' || name === 'series') return TV.Views.catalog
    if (name === 'search') return TV.Views.search
    if (name === 'library') return TV.Views.library
    if (name === 'detail') return TV.Views.detail
    if (name === 'settings') return TV.Views.settings
    return null
  }

  function renderError (container, err, ctx) {
    container.innerHTML = '<div class="page"><div class="span-all">' + UI.errorHtml('Não foi possível abrir esta tela', (err && err.message) || 'Erro inesperado', 'appRetryView', 'Tentar novamente') + '</div></div>'
    var btn = container.querySelector('#appRetryView')
    if (btn) btn.addEventListener('click', function () { ctx.refresh() })
    Nav.focusByKey('error:retry', container)
  }

  function renderRoute (restoring) {
    if (!state.route) return
    var token = ++state.token
    runCleanups()
    Nav.blur()
    try { root.scrollTo(0, 0) } catch (e) { /* ignora */ }
    var route = state.route
    var viewEl = document.getElementById('tvView')
    setActiveNav(route.name)
    setTitle('EmmanFlix TV')

    var ctx = {
      token: token,
      routeName: route.name,
      restoring: !!restoring,
      isStale: function () { return token !== state.token },
      onCleanup: function (fn) { if (typeof fn === 'function') cleanups.push(fn) },
      navigate: navigate,
      back: back,
      refresh: function (overrides) {
        if (token !== state.token) return
        refreshCurrent(overrides)
      }
    }
    var view = resolveView(route.name)
    if (!view) {
      viewEl.innerHTML = '<div class="page">' + UI.emptyHtml('compass', 'Tela não encontrada', 'O endereço que você tentou abrir não existe no EmmanFlix.',
        '<button type="button" class="btn btn-primary focusable" id="notFoundHome" data-focus-key="notfound:home">' + UI.icon('home') + '<span>Voltar ao início</span></button>') + '</div>'
      var hb = viewEl.querySelector('#notFoundHome')
      if (hb) hb.addEventListener('click', function () { navigate(NAV_ROUTES.home) })
      Nav.focusByKey('notfound:home', viewEl)
      return
    }
    try {
      view.render(viewEl, route.params || {}, ctx)
    } catch (err) {
      renderError(viewEl, err, ctx)
    }
  }

  // -------------------------------------------------------------------------
  // Eventos globais
  // -------------------------------------------------------------------------

  function openTitle (type, id) {
    if (!id) return
    navigate({ name: 'detail', params: { type: type === 'series' ? 'series' : 'movie', id: String(id) } })
  }

  function onDocumentClick (e) {
    var card = util.closestWithAttr(e.target, 'data-open-title')
    if (!card) return
    var type = card.getAttribute('data-type')
    var id = card.getAttribute('data-id')
    if (!id) return
    if (e.preventDefault) e.preventDefault()
    openTitle(type, id)
  }

  function onHeaderClick (e) {
    var btn = util.closestWithAttr(e.target, 'data-nav')
    if (!btn) return
    var target = btn.getAttribute('data-nav')
    var route = NAV_ROUTES[target]
    if (!route) return
    if (e.preventDefault) e.preventDefault()
    navigate({ name: route.name, params: util.extend({}, route.params) })
  }

  function init () {
    if (state.inited) return
    state.inited = true
    Nav.init()
    Nav.push({
      root: document.getElementById('app'),
      type: 'base',
      onBack: function () { back() }
    })
    var header = document.getElementById('tvHeader')
    if (header) header.addEventListener('click', onHeaderClick)
    document.addEventListener('click', onDocumentClick, false)

    var viewEl = document.getElementById('tvView')
    viewEl.innerHTML = '<div class="boot-screen"><div class="boot-brand">Emman<em>Flix</em></div>' + UI.spinnerHtml('Conectando ao servidor…') + '<div class="boot-server">' + util.esc(Api.getServer()) + '</div></div>'
    setActiveNav(null)

    loadBoot(function () {
      state.booting = false
      state.initialDone = true
      var route = state.pendingRoute || { name: 'home', params: {} }
      state.pendingRoute = null
      go(route, { replace: true })
    })
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, false)
  else init()

  // Pequenos utilitários compartilhados pelas telas.
  TV.App.esc = util.esc
})(window)
