// EmmanFlix TV — Pesquisa com teclado virtual e abas Todos/Filmes/Séries.
(function (root) {
  'use strict'

  var TV = root.TV = root.TV || {}
  var util = TV.util, UI = TV.UI, Api = TV.Api, Nav = TV.Nav
  var esc = util.esc

  var memory = null

  function render (container, params, ctx) {
    var q = params && params.q ? String(params.q).replace(/^\s+|\s+$/g, '') : ''
    var restore = ctx.restoring && memory && memory.q === q && memory.results && memory.results.length ? memory : null
    memory = null
    var results = restore ? restore.results.slice() : []
    var activeTab = restore ? (restore.activeTab || 'all') : 'all'

    container.innerHTML =
      '<div class="page search-page">' +
        '<header class="page-head">' +
          '<span class="eyebrow">Pesquisa</span>' +
          '<h1 class="page-title" id="searchTitle">' + (q ? 'Resultados para “' + esc(q) + '”' : 'O que você quer assistir?') + '</h1>' +
          '<p class="page-sub" id="searchSub">' + (q ? 'Buscando em filmes e séries…' : 'Pesquise um filme ou série pelo nome.') + '</p>' +
          '<button type="button" class="search-box focusable" id="searchBox" data-focus-key="search:box">' +
            UI.icon('search') +
            '<span class="search-box-text' + (q ? '' : ' placeholder') + '">' + esc(q || 'Buscar filmes e séries…') + '</span>' +
            '<span class="search-box-cta">' + (q ? 'Alterar' : 'Digitar') + '</span>' +
          '</button>' +
        '</header>' +
        '<div class="tabs-row hscroll" id="searchTabs" style="display:none"></div>' +
        '<div class="grid" id="searchGrid"></div>' +
      '</div>'

    var box = container.querySelector('#searchBox')
    var tabsEl = container.querySelector('#searchTabs')
    var gridEl = container.querySelector('#searchGrid')
    var subEl = container.querySelector('#searchSub')

    function openKeyboard () {
      UI.keyboard({
        eyebrow: 'Pesquisa',
        title: 'Buscar filmes e séries',
        value: q,
        placeholder: 'Nome do filme ou série',
        allowEmpty: false,
        maxLength: 100,
        onDone: function (value) {
          ctx.navigate({ name: 'search', params: { q: value } }, { replace: true })
        }
      })
    }
    box.addEventListener('click', openKeyboard)

    container.addEventListener('click', function (e) {
      var go = util.closestWithAttr(e.target, 'data-goto')
      if (!go) return
      var nav = go.getAttribute('data-goto')
      if (nav === 'movies') ctx.navigate({ name: 'movies', params: { sort: 'popular' } })
      else if (nav === 'series') ctx.navigate({ name: 'series', params: { sort: 'popular' } })
    })

    function renderResults (focusWhat) {
      var counts = {
        all: results.length,
        movie: results.filter(function (m) { return m.type === 'movie' }).length,
        series: results.filter(function (m) { return m.type === 'series' }).length
      }
      var defs = [['all', 'Todos'], ['movie', 'Filmes'], ['series', 'Séries']]
      var tabsHtml = ''
      for (var i = 0; i < defs.length; i++) {
        tabsHtml += '<button type="button" class="tab focusable' + (activeTab === defs[i][0] ? ' active' : '') + '" data-tab="' + defs[i][0] + '" data-focus-key="search:tab:' + defs[i][0] + '">' + defs[i][1] + ' <span class="tab-count">' + counts[defs[i][0]] + '</span></button>'
      }
      tabsEl.innerHTML = tabsHtml
      tabsEl.style.display = 'flex'
      var shown = results.filter(function (m) { return activeTab === 'all' || m.type === activeTab })
      if (!shown.length) {
        tabsEl.style.display = 'none'
        gridEl.innerHTML = '<div class="span-all">' + UI.emptyHtml('search', 'Nada encontrado por aqui',
          'Nenhum resultado para “' + esc(q) + '” neste filtro. Tente outro título, sem acentos ou em inglês.',
          '<button type="button" class="btn btn-primary btn-sm focusable" data-goto="movies" data-focus-key="search:explore">' + UI.icon('film') + '<span>Explorar filmes</span></button>' +
          '<button type="button" class="btn btn-glass btn-sm focusable" data-goto="series">' + UI.icon('tv') + '<span>Explorar séries</span></button>') + '</div>'
        if (focusWhat) Nav.focusByKey('search:explore', container)
        return
      }
      var html = ''
      for (var j = 0; j < shown.length; j++) {
        html += UI.cardHtml(shown[j], shown[j].type === 'series' ? 'series' : 'movie', { key: 'search:card:' + j })
      }
      gridEl.innerHTML = html
      if (focusWhat === 'first') {
        var first = gridEl.querySelector('.card')
        if (first) Nav.focus(first, true)
      } else if (focusWhat) {
        Nav.focusByKey(focusWhat, container)
      }
    }

    tabsEl.addEventListener('click', function (e) {
      var btn = util.closestWithAttr(e.target, 'data-tab')
      if (!btn) return
      activeTab = btn.getAttribute('data-tab')
      renderResults('search:tab:' + activeTab)
    })

    function runSearch () {
      subEl.textContent = 'Buscando em filmes e séries…'
      gridEl.innerHTML = '<div class="span-all">' + UI.spinnerHtml('Buscando “' + q + '”…') + '</div>'
      tabsEl.style.display = 'none'
      Api.search(q, function (err, data) {
        if (ctx.isStale()) return
        if (err) {
          subEl.textContent = 'A busca falhou.'
          gridEl.innerHTML = '<div class="span-all">' + UI.errorHtml('Não foi possível buscar agora', err.message || 'Erro na busca', 'searchRetryBtn', 'Tentar novamente') + '</div>'
          var retry = container.querySelector('#searchRetryBtn')
          if (retry) retry.addEventListener('click', runSearch)
          Nav.focusByKey('error:retry', container)
          return
        }
        var all = data && Object.prototype.toString.call(data.results) === '[object Array]' ? data.results : []
        results = all.filter(function (m) { return m && m.id && (m.type === 'movie' || m.type === 'series') })
        subEl.innerHTML = results.length
          ? '<b>' + results.length + '</b> ' + (results.length === 1 ? 'título encontrado' : 'títulos encontrados') + ' para <b>“' + esc(q) + '”</b>.'
          : 'Nenhum resultado para <b>“' + esc(q) + '”</b>.'
        if (!results.length) {
          tabsEl.style.display = 'none'
          gridEl.innerHTML = '<div class="span-all">' + UI.emptyHtml('search', 'Nada encontrado por aqui',
            'Não encontramos “' + esc(q) + '”. Verifique a grafia ou tente o nome original em inglês.',
            '<button type="button" class="btn btn-primary btn-sm focusable" data-goto="movies" data-focus-key="search:explore">' + UI.icon('film') + '<span>Explorar filmes</span></button>' +
            '<button type="button" class="btn btn-glass btn-sm focusable" data-goto="series">' + UI.icon('tv') + '<span>Explorar séries</span></button>') + '</div>'
          Nav.focusByKey('search:explore', container)
          return
        }
        renderResults('first')
      })
    }

    ctx.onCleanup(function () {
      var f = Nav.getFocus()
      memory = {
        q: q,
        activeTab: activeTab,
        results: results.slice(),
        scrollY: root.pageYOffset || document.documentElement.scrollTop || 0,
        focusKey: f && container.contains(f) ? Nav.getFocusKey() : ''
      }
    })

    if (restore) {
      subEl.innerHTML = '<b>' + results.length + '</b> ' + (results.length === 1 ? 'título encontrado' : 'títulos encontrados') + ' para <b>“' + esc(q) + '”</b>.'
      renderResults(null)
      var savedY = Math.max(0, Number(restore.scrollY) || 0)
      if (savedY) { try { root.scrollTo(0, savedY) } catch (e) { /* ignora */ } }
      var restored = false
      if (restore.focusKey) {
        var fEl = util.byFocusKey(container, restore.focusKey)
        if (fEl && Nav.focus(fEl, false, true)) restored = true
      }
      if (!restored) Nav.focusByKey('search:box', container, true)
      return
    }

    if (!q) {
      tabsEl.style.display = 'none'
      gridEl.innerHTML = '<div class="span-all">' + UI.emptyHtml('search', 'Comece sua busca',
        'Escolha o campo acima e use o teclado virtual do controle remoto para encontrar filmes e séries pelo nome.',
        '<button type="button" class="btn btn-primary btn-sm focusable" data-goto="movies">' + UI.icon('film') + '<span>Explorar filmes</span></button>' +
        '<button type="button" class="btn btn-glass btn-sm focusable" data-goto="series">' + UI.icon('tv') + '<span>Explorar séries</span></button>') + '</div>'
      Nav.focusByKey('search:box', container)
      return
    }
    Nav.focusByKey('search:box', container)
    runSearch()
  }

  TV.Views = TV.Views || {}
  TV.Views.search = { render: render }
})(window)
