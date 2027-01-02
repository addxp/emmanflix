// EmmanFlix TV — Minha Lista: continuar assistindo e títulos salvos.
(function (root) {
  'use strict'

  var TV = root.TV = root.TV || {}
  var util = TV.util, UI = TV.UI, Api = TV.Api, Store = TV.store, Nav = TV.Nav
  var esc = util.esc

  var memory = null

  function openContinue (entry) {
    var media = { type: entry.type, id: entry.id, name: entry.name, poster: entry.poster || '', background: entry.background || '' }
    var episode = entry.type === 'series' && entry.season !== null && entry.season !== undefined && entry.episodeId
      ? { id: entry.episodeId, season: Number(entry.season), episode: Number(entry.episode), title: entry.episodeTitle || '' }
      : null
    TV.Picker.open({ media: media, episode: episode, season: episode ? episode.season : null })
  }

  function render (container, params, ctx) {
    var restore = ctx.restoring && memory ? memory : null
    memory = null
    var cont = Store.continueWatching()
    var list = Store.getList()

    container.innerHTML =
      '<div class="page library-page">' +
        '<header class="page-head">' +
          '<span class="eyebrow">Sua coleção</span>' +
          '<h1 class="page-title">Minha Lista</h1>' +
          '<p class="page-sub">' + list.length + (list.length === 1 ? ' título salvo' : ' títulos salvos') + ' · ' + cont.length + ' em andamento · guardado apenas nesta TV.</p>' +
        '</header>' +
        '<section class="lib-section">' +
          '<div class="section-head section-head-inline"><h2>Continuar assistindo</h2><span class="hint">' + cont.length + (cont.length === 1 ? ' título' : ' títulos') + '</span></div>' +
          '<div id="libContinue"></div>' +
        '</section>' +
        '<section class="lib-section">' +
          '<div class="section-head section-head-inline"><h2>Salvos</h2><span class="hint">' + list.length + (list.length === 1 ? ' título' : ' títulos') + '</span></div>' +
          '<div id="libSaved"></div>' +
        '</section>' +
      '</div>'

    var contHost = container.querySelector('#libContinue')
    var savedHost = container.querySelector('#libSaved')

    if (cont.length) {
      var contHtml = ''
      for (var i = 0; i < cont.length; i++) {
        var e = cont[i]
        var pct = Math.max(2, Math.min(98, Math.round((e.currentTime / e.duration) * 100)))
        var epCode = e.type === 'series' && e.season !== null && e.season !== undefined ? 'T' + util.pad2(e.season) + ' E' + util.pad2(e.episode) : ''
        var epTitle = e.type === 'series' && e.episodeTitle ? e.episodeTitle : ''
        var poster = Api.posterUrl(e.poster, 'medium')
        var metaLine = [epCode, epTitle].filter(function (x) { return !!x }).join(' · ')
        contHtml += '<div class="lib-item">' +
          '<div class="lib-thumb"><span class="lib-thumb-fallback">' + esc(e.name) + '</span>' +
            (poster ? '<img src="' + esc(poster) + '" alt="" onerror="this.style.display=\'none\'">' : '') +
            '<span class="lib-play-ico">' + UI.icon('play') + '</span>' +
          '</div>' +
          '<div class="lib-info">' +
            '<span class="lib-eyebrow">' + (e.type === 'series' ? 'Série' : 'Filme') + (metaLine ? ' · ' + esc(metaLine) : '') + '</span>' +
            '<h4>' + esc(e.name) + '</h4>' +
            '<p>' + esc(util.fmtTime(e.currentTime)) + ' de ' + esc(util.fmtTime(e.duration)) + ' · ' + pct + '% assistido</p>' +
            '<div class="lib-bar"><span style="width:' + pct + '%"></span></div>' +
          '</div>' +
          '<div class="lib-actions">' +
            '<button type="button" class="btn btn-sm btn-primary focusable" data-lib-play="' + i + '" data-focus-key="library:play:' + i + '">' + UI.icon('play') + '<span>Assistir</span></button>' +
            '<button type="button" class="btn btn-sm btn-glass focusable" data-lib-remove="' + i + '" data-focus-key="library:remove:' + i + '">' + UI.icon('trash') + '<span>Remover</span></button>' +
          '</div>' +
        '</div>'
      }
      contHost.innerHTML = contHtml
      contHost.addEventListener('click', function (e) {
        var play = util.closestWithAttr(e.target, 'data-lib-play')
        if (play) {
          var entry = cont[Number(play.getAttribute('data-lib-play'))]
          if (entry) openContinue(entry)
          return
        }
        var rem = util.closestWithAttr(e.target, 'data-lib-remove')
        if (rem) {
          var item = cont[Number(rem.getAttribute('data-lib-remove'))]
          if (!item) return
          Store.removeProgress(item.key)
          UI.toast('Removido do histórico.', 'ok')
          ctx.refresh()
        }
      })
    } else {
      contHost.innerHTML = UI.emptyHtml('clock', 'Nada em andamento',
        'Quando você começar a assistir a um filme ou episódio, ele aparece aqui para continuar de onde parou.', '')
    }

    if (list.length) {
      var savedHtml = ''
      for (var j = 0; j < list.length; j++) {
        savedHtml += UI.cardHtml(list[j], list[j].type, { key: 'library:card:' + j })
      }
      savedHost.innerHTML = '<div class="grid lib-grid">' + savedHtml + '</div>'
    } else {
      savedHost.innerHTML = '<div class="lib-empty">' + UI.emptyHtml('star', 'Sua lista está vazia',
        'Abra um título e escolha “Minha lista” para salvá-lo aqui. Os favoritos ficam guardados nesta TV.',
        '<button type="button" class="btn btn-primary btn-sm focusable" data-goto="movies" data-focus-key="library:explore-movies">' + UI.icon('film') + '<span>Explorar filmes</span></button>' +
        '<button type="button" class="btn btn-glass btn-sm focusable" data-goto="series">' + UI.icon('tv') + '<span>Explorar séries</span></button>') + '</div>'
    }

    container.addEventListener('click', function (e) {
      var go = util.closestWithAttr(e.target, 'data-goto')
      if (!go) return
      var nav = go.getAttribute('data-goto')
      if (nav === 'movies') ctx.navigate({ name: 'movies', params: { sort: 'popular' } })
      else if (nav === 'series') ctx.navigate({ name: 'series', params: { sort: 'popular' } })
    })

    ctx.onCleanup(function () {
      var f = Nav.getFocus()
      memory = {
        scrollY: root.pageYOffset || document.documentElement.scrollTop || 0,
        focusKey: f && container.contains(f) ? Nav.getFocusKey() : ''
      }
    })

    function focusDefault () {
      if (cont.length) { Nav.focusByKey('library:play:0', container, true); return }
      if (list.length) {
        var firstCard = container.querySelector('.card')
        if (firstCard) { Nav.focus(firstCard, true); return }
      }
      var firstAction = container.querySelector('.empty-actions .focusable')
      if (firstAction) Nav.focus(firstAction, true)
    }

    if (restore) {
      var savedY = Math.max(0, Number(restore.scrollY) || 0)
      if (savedY) { try { root.scrollTo(0, savedY) } catch (e) { /* ignora */ } }
      var restored = false
      if (restore.focusKey) {
        var el = util.byFocusKey(container, restore.focusKey)
        if (el && Nav.focus(el, false, true)) restored = true
      }
      if (!restored) focusDefault()
    } else {
      focusDefault()
    }
  }

  TV.Views = TV.Views || {}
  TV.Views.library = { render: render }
})(window)
