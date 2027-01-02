// EmmanFlix TV — catálogo de Filmes/Séries com ordenação, filtros e "Carregar mais".
(function (root) {
  'use strict'

  var TV = root.TV = root.TV || {}
  var util = TV.util, UI = TV.UI, Api = TV.Api, Store = TV.store, Nav = TV.Nav
  var esc = util.esc

  var SORT_DEFS = [
    { id: 'popular', label: 'Populares', catalogId: 'top', filterLabel: 'Gênero' },
    { id: 'release', label: 'Lançamentos', catalogId: 'year', filterLabel: 'Ano' },
    { id: 'rating', label: 'Mais bem avaliados', catalogId: 'imdbRating', filterLabel: 'Gênero' }
  ]

  // Estado por tipo (filmes/séries) guardado ao sair da tela: ao voltar dos
  // detalhes pelo "Voltar", ordenação, filtro, itens, rolagem e foco retornam
  // exatamente de onde estavam (sem recarregar a primeira página).
  var memory = {}

  function skeletonCards (count) {
    var out = ''
    for (var i = 0; i < count; i++) {
      out += '<div class="sk-card"><div class="sk-poster sk-block"></div><div class="sk-line sk-block"></div><div class="sk-line sk-block short"></div></div>'
    }
    return out
  }

  function render (container, params, ctx) {
    var type = ctx.routeName === 'series' ? 'series' : 'movie'
    var isMovie = type === 'movie'
    var label = isMovie ? 'Filmes' : 'Séries'
    var genreLabel = TV.data.genreLabel
    var availableSorts = SORT_DEFS.filter(function (d) { return !!TV.App.catalogFor(type, d.catalogId) })

    if (!availableSorts.length) {
      container.innerHTML =
        '<div class="page catalog-page">' +
          '<header class="page-head"><span class="eyebrow">Catálogo EmmanFlix</span><h1 class="page-title">' + label + '</h1></header>' +
          '<div class="catalog-empty">' + UI.emptyHtml('film', 'Catálogo indisponível',
            'Nenhum addon de catálogo foi carregado para ' + label.toLowerCase() + '. Verifique o servidor e tente novamente.',
            '<button type="button" class="btn btn-primary focusable" id="catalogRetryBoot" data-focus-key="catalog:retry">' + UI.icon('refresh') + '<span>Tentar novamente</span></button>' +
            '<button type="button" class="btn btn-glass focusable" id="catalogGoSettings">' + UI.icon('settings') + '<span>Ajustar servidor</span></button>') + '</div>' +
        '</div>'
      var rb = container.querySelector('#catalogRetryBoot')
      if (rb) rb.addEventListener('click', function () { ctx.refresh() })
      var gs = container.querySelector('#catalogGoSettings')
      if (gs) gs.addEventListener('click', function () { ctx.navigate({ name: 'settings', params: {} }) })
      if (rb) Nav.focus(rb, true)
      return
    }

    var initialDef = availableSorts.filter(function (d) { return d.id === params.sort })[0] || availableSorts[0]
    var initialInfo = TV.App.catalogFor(type, initialDef.catalogId)
    var initialFilters = TV.App.filterOptionsFor(initialInfo)

    var saved = ctx.restoring && memory[type] ? memory[type] : null
    memory[type] = null
    var useSaved = false
    if (saved && saved.items && saved.items.length) {
      for (var sd = 0; sd < availableSorts.length; sd++) {
        if (availableSorts[sd].id === saved.sort) { useSaved = true; break }
      }
    }
    var state = {
      sort: useSaved ? saved.sort : initialDef.id,
      filter: useSaved ? (saved.filter || '') : (initialFilters.indexOf(params.genre) >= 0 ? params.genre : ''),
      items: useSaved ? saved.items.slice() : [],
      loading: false,
      done: useSaved ? !!saved.done : false
    }
    ctx.onCleanup(function () {
      memory[type] = {
        sort: state.sort,
        filter: state.filter,
        items: state.items.slice(),
        done: state.done,
        scrollY: root.pageYOffset || document.documentElement.scrollTop || 0,
        focusKey: Nav.getFocusKey() || ''
      }
    })

    // "Continuar assistindo" também no topo de Filmes/Séries (só o que é do tipo da tela).
    var cont = Store.continueWatching().filter(function (e) { return e.type === type })
    var contHtml = cont.length && TV.continueRow
      ? TV.continueRow.html(cont, { focusPrefix: 'catalog:continue:', sectionId: 'catalogContinueSection', rowId: 'catalogContinueRow' })
      : ''

    container.innerHTML =
      '<div class="page catalog-page">' +
        '<header class="page-head">' +
          '<span class="eyebrow">Catálogo EmmanFlix</span>' +
          '<h1 class="page-title">' + label + '</h1>' +
          '<p class="page-sub" id="catalogSub">Escolha uma ordenação e refine por filtro.</p>' +
        '</header>' +
        contHtml +
        '<div class="catalog-toolbar">' +
          '<div class="toolbar-row"><span class="toolbar-label">Ordenar por</span><div class="tabs-row hscroll" id="sortTabs" role="tablist"></div></div>' +
          '<div class="toolbar-row"><span class="toolbar-label" id="filterLabel">Gênero</span><div class="tabs-row hscroll" id="filterTabs"></div></div>' +
        '</div>' +
        '<div class="grid" id="catalogGrid">' + skeletonCards(14) + '</div>' +
        '<div class="load-more" id="loadMoreWrap"></div>' +
      '</div>'

    var subEl = container.querySelector('#catalogSub')
    var sortTabs = container.querySelector('#sortTabs')
    var filterTabs = container.querySelector('#filterTabs')
    var filterLabel = container.querySelector('#filterLabel')
    var gridEl = container.querySelector('#catalogGrid')
    var moreEl = container.querySelector('#loadMoreWrap')

    function currentDef () {
      var def = SORT_DEFS[0]
      for (var i = 0; i < SORT_DEFS.length; i++) if (SORT_DEFS[i].id === state.sort) def = SORT_DEFS[i]
      return def
    }

    function renderSortTabs () {
      var html = ''
      for (var i = 0; i < availableSorts.length; i++) {
        var d = availableSorts[i]
        html += '<button type="button" class="tab focusable' + (state.sort === d.id ? ' active' : '') + '" data-sort="' + d.id + '" data-focus-key="catalog:sort:' + d.id + '" role="tab">' + esc(d.label) + '</button>'
      }
      sortTabs.innerHTML = html
    }

    function renderFilterTabs () {
      var def = currentDef()
      var info = TV.App.catalogFor(type, def.catalogId)
      var options = TV.App.filterOptionsFor(info)
      if (state.filter && options.indexOf(state.filter) < 0) state.filter = ''
      filterLabel.textContent = def.filterLabel
      var html = '<button type="button" class="tab tab-sm focusable' + (state.filter === '' ? ' active' : '') + '" data-filter="" data-focus-key="catalog:filter:all">Todos</button>'
      for (var i = 0; i < options.length; i++) {
        var o = options[i]
        html += '<button type="button" class="tab tab-sm focusable' + (state.filter === o ? ' active' : '') + '" data-filter="' + esc(o) + '" data-focus-key="catalog:filter:' + esc(o) + '">' + esc(def.id === 'release' ? o : genreLabel(o)) + '</button>'
      }
      filterTabs.innerHTML = html
    }

    function updateSub () {
      var def = currentDef()
      var filterText = state.filter ? ' · ' + def.filterLabel.toLowerCase() + ': ' + (def.id === 'release' ? state.filter : genreLabel(state.filter)) : ''
      if (!state.items.length) subEl.textContent = label + ' · ' + def.label + filterText
      else subEl.textContent = state.items.length + (state.items.length === 1 ? ' título' : ' títulos') + ' · ' + def.label + filterText
    }

    function renderMore () {
      if (!state.items.length) { moreEl.innerHTML = ''; return }
      if (state.done) {
        moreEl.innerHTML = '<span class="end-note">Você chegou ao fim · ' + state.items.length + (state.items.length === 1 ? ' título' : ' títulos') + '</span>'
        return
      }
      moreEl.innerHTML = '<button type="button" class="btn btn-glass focusable" id="loadMoreBtn" data-focus-key="catalog:more">' + (state.loading ? '<span class="spinner sm"></span><span>Carregando…</span>' : '<span>Carregar mais</span>') + '</button>'
      var btn = moreEl.querySelector('#loadMoreBtn')
      if (btn) {
        if (state.loading) btn.setAttribute('data-disabled', '1')
        btn.addEventListener('click', function () { loadPage(false, 'more') })
      }
    }

    function bindRetry (id) {
      var retry = gridEl.querySelector('#' + id)
      if (retry) retry.addEventListener('click', function () { loadPage(true, 'first') })
    }

    function renderGrid (append, startIndex) {
      if (!state.items.length) {
        gridEl.innerHTML = '<div class="span-all">' + UI.emptyHtml('film', 'Nenhum título encontrado',
          'Não há resultados para essa combinação de filtro e ordenação. Tente outro filtro.',
          '<button type="button" class="btn btn-glass btn-sm focusable" id="clearFilterBtn" data-focus-key="catalog:clear">Limpar filtros</button>') + '</div>'
        var clearBtn = gridEl.querySelector('#clearFilterBtn')
        if (clearBtn) clearBtn.addEventListener('click', function () {
          state.filter = ''
          renderFilterTabs()
          loadPage(true, 'filter')
        })
        return
      }
      // Ao anexar ("Carregar mais"), renderiza somente os itens novos — os antigos já estão no DOM.
      var html = ''
      var start = append ? Math.max(0, startIndex || 0) : 0
      for (var i = start; i < state.items.length; i++) {
        var m = state.items[i]
        html += UI.cardHtml(m, m.type === 'series' ? 'series' : 'movie', { key: 'catalog:card:' + i })
      }
      if (append) gridEl.insertAdjacentHTML('beforeend', html)
      else gridEl.innerHTML = html
    }

    function focusAfterLoad (mode, firstNew) {
      if (mode === 'sort') { Nav.focusByKey('catalog:sort:' + state.sort, container); return }
      if (mode === 'filter') { Nav.focusByKey('catalog:filter:' + (state.filter || 'all'), container); return }
      if (mode === 'more') {
        var cards = gridEl.querySelectorAll('.card')
        if (firstNew >= 0 && cards[firstNew]) { Nav.focus(cards[firstNew], true); return }
        var more = moreEl.querySelector('#loadMoreBtn')
        if (more) { Nav.focus(more, true); return }
        if (cards.length) { Nav.focus(cards[cards.length - 1], true); return }
        return
      }
      var first = gridEl.querySelector('.card')
      if (first) { Nav.focus(first, true); return }
      var retry = gridEl.querySelector('#catalogRetry, #clearFilterBtn')
      if (retry) { Nav.focus(retry, true); return }
      Nav.focusByKey('catalog:sort:' + state.sort, container)
    }

    function loadPage (reset, focusMode) {
      if (state.loading) return
      var def = currentDef()
      var info = TV.App.catalogFor(type, def.catalogId)
      if (!info) return
      var previousCount = state.items.length
      state.loading = true
      if (reset) {
        state.items = []
        state.done = false
        gridEl.innerHTML = skeletonCards(14)
      }
      updateSub()
      renderMore()
      var extra = { skip: reset ? 0 : state.items.length }
      if (state.filter) extra.genre = state.filter
      if (reset) Nav.focusByKey('catalog:sort:' + state.sort, container)
      Api.getCatalog(info.addon, type, info.catalog.id, extra, function (err, data) {
        if (ctx.isStale()) return
        state.loading = false
        if (err) {
          if (reset) {
            gridEl.innerHTML = '<div class="span-all">' + UI.errorHtml('Erro ao carregar o catálogo', err.message || 'Tente novamente em instantes.', 'catalogRetry', 'Tentar novamente') + '</div>'
            bindRetry('catalogRetry')
            state.done = true
            updateSub()
            renderMore()
            Nav.focusByKey('error:retry', container)
          } else {
            UI.toast('Não foi possível carregar mais títulos: ' + (err.message || 'erro'), 'err')
            state.done = true
            renderMore()
            var more = moreEl.querySelector('#loadMoreBtn')
            if (more) Nav.focus(more, true)
          }
          return
        }
        var metas = data && Object.prototype.toString.call(data.metas) === '[object Array]' ? data.metas : []
        metas = metas.filter(function (m) { return m && m.id })
        var seen = {}
        for (var s = 0; s < state.items.length; s++) seen[state.items[s].id] = 1
        var fresh = []
        for (var j = 0; j < metas.length; j++) {
          if (!seen[metas[j].id]) { seen[metas[j].id] = 1; fresh.push(metas[j]) }
        }
        for (var k = 0; k < fresh.length; k++) state.items.push(fresh[k])
        if (!metas.length || !fresh.length) state.done = true
        if (metas.length < 40) state.done = true
        renderGrid(!reset, previousCount)
        updateSub()
        renderMore()
        if (reset) focusAfterLoad(focusMode || 'first', -1)
        else focusAfterLoad('more', previousCount)
      })
    }

    sortTabs.addEventListener('click', function (e) {
      var btn = util.closestWithAttr(e.target, 'data-sort')
      if (!btn) return
      var id = btn.getAttribute('data-sort')
      if (state.sort === id) return
      state.sort = id
      state.filter = ''
      renderSortTabs()
      renderFilterTabs()
      loadPage(true, 'sort')
    })

    filterTabs.addEventListener('click', function (e) {
      var btn = util.closestWithAttr(e.target, 'data-filter')
      if (!btn) return
      var value = btn.getAttribute('data-filter') || ''
      if (state.filter === value) return
      state.filter = value
      renderFilterTabs()
      loadPage(true, 'filter')
    })

    var contSec = container.querySelector('#catalogContinueSection')
    if (contSec) {
      contSec.addEventListener('click', function (e) {
        var btn = util.closestWithAttr(e.target, 'data-continue-index')
        if (!btn) return
        var entry = cont[Number(btn.getAttribute('data-continue-index'))]
        if (entry) TV.continueRow.openEntry(entry)
      })
    }

    renderSortTabs()
    renderFilterTabs()
    if (useSaved) {
      // Volta exatamente para a grade/filtro/rolagem de antes de abrir os detalhes.
      renderGrid(false, 0)
      updateSub()
      renderMore()
      var savedY = Math.max(0, Number(saved.scrollY) || 0)
      if (savedY) { try { root.scrollTo(0, savedY) } catch (e) { /* ignora */ } }
      var restored = false
      if (saved.focusKey) {
        var fEl = util.byFocusKey(container, saved.focusKey)
        if (fEl && Nav.focus(fEl, false, true)) restored = true
      }
      if (!restored) {
        var firstCard = gridEl.querySelector('.card')
        if (firstCard) Nav.focus(firstCard, true)
        else Nav.focusByKey('catalog:sort:' + state.sort, container, true)
      }
    } else {
      Nav.focusByKey('catalog:sort:' + state.sort, container)
      loadPage(true, 'first')
    }
  }

  TV.Views = TV.Views || {}
  TV.Views.catalog = { render: render }
})(window)
