// EmmanFlix TV — detalhes do título: sinopse traduzida, ClassInd, Minha Lista,
// temporadas/episódios e conteúdos semelhantes.
(function (root) {
  'use strict'

  var TV = root.TV = root.TV || {}
  var util = TV.util, UI = TV.UI, Api = TV.Api, Store = TV.store, Nav = TV.Nav
  var esc = util.esc

  function makeEp (v) {
    return {
      id: v.id,
      season: Number(v.season) || 0,
      episode: Number(v.episode) || 0,
      title: v.title || '',
      overview: v.overview || '',
      thumbnail: v.thumbnail || '',
      released: v.released || ''
    }
  }

  function fmtDate (iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''))
    return m ? m[3] + '/' + m[2] + '/' + m[1] : ''
  }

  function epLabel (ep) { return 'T' + util.pad2(ep.season) + ' E' + util.pad2(ep.episode) }

  function pickTargetEpisode (type, id, episodes) {
    if (!episodes.length) return null
    var regular = episodes.filter(function (ep) { return ep.season > 0 })
    var pool = regular.length ? regular : episodes
    var entries = pool.map(function (ep) {
      return { ep: ep, saved: Store.getProgressFor(TV.data.progressKey(type, id, ep.season, ep.episode)) }
    })
    var partial = entries.filter(function (x) {
      var sv = x.saved
      return !!(sv && !sv.finished && sv.duration > 0 && sv.currentTime > 15 && sv.currentTime / sv.duration < 0.97)
    }).sort(function (a, b) { return (b.saved.updatedAt || 0) - (a.saved.updatedAt || 0) })[0]
    if (partial) return partial.ep
    for (var i = 0; i < entries.length; i++) {
      if (!entries[i].saved || !entries[i].saved.finished) return entries[i].ep
    }
    return entries[0].ep
  }

  function joinList (v) {
    if (Object.prototype.toString.call(v) === '[object Array]') return v.filter(Boolean).join(', ')
    return v || ''
  }

  function render (container, params, ctx) {
    var type = params.type === 'series' ? 'series' : 'movie'
    var requestedId = String(params.id || '')

    function showLoading () {
      container.innerHTML = '<div class="detail detail-loading"><div class="detail-loading-inner">' + UI.spinnerHtml('Carregando detalhes…') + '</div></div>'
    }

    function load () {
      showLoading()
      Api.getMeta(type, requestedId, function (err, data) {
        if (ctx.isStale()) return
        var meta = !err && data ? data.meta : null
        if (!meta || !meta.id) {
          container.innerHTML = '<div class="detail-error-wrap">' + UI.errorHtml('Não foi possível carregar este título', (err && err.message) || 'Metadados não encontrados', 'detailRetry', 'Tentar novamente') +
            '<div class="empty-actions"><button type="button" class="btn btn-glass focusable" id="detailHomeBtn">' + UI.icon('home') + '<span>Voltar ao início</span></button></div></div>'
          var rb = container.querySelector('#detailRetry')
          if (rb) rb.addEventListener('click', load)
          var hb = container.querySelector('#detailHomeBtn')
          if (hb) hb.addEventListener('click', function () { ctx.navigate({ name: 'home', params: {} }) })
          Nav.focusByKey('error:retry', container)
          return
        }
        renderMeta(meta)
      })
    }

    function renderMeta (meta) {
      var id = meta.id
      var name = meta.name || 'Sem título'
      var realType = meta.type === 'series' ? 'series' : (meta.type === 'movie' ? 'movie' : type)
      var isSeries = realType === 'series'
      if (TV.App && TV.App.setTitle) TV.App.setTitle(name + ' — EmmanFlix')

      var media = {
        type: realType, id: id, name: name,
        poster: meta.poster || '', background: meta.background || '', meta: meta
      }
      var episodes = isSeries && Object.prototype.toString.call(meta.videos) === '[object Array]'
        ? meta.videos.filter(function (v) { return v && (v.id || (v.season !== undefined && v.episode !== undefined)) }).map(makeEp).sort(function (a, b) { return a.season - b.season || a.episode - b.episode })
        : []
      var seasonsMap = {}
      var seasons = []
      for (var e = 0; e < episodes.length; e++) {
        var sNum = episodes[e].season
        if (!seasonsMap[sNum]) { seasonsMap[sNum] = []; seasons.push(sNum) }
        seasonsMap[sNum].push(episodes[e])
      }
      seasons.sort(function (a, b) { return (a === 0 ? 1 : 0) - (b === 0 ? 1 : 0) || a - b })

      var targetEp = isSeries ? pickTargetEpisode(realType, id, episodes) : null
      var savedTarget = targetEp ? Store.getProgressFor(TV.data.progressKey(realType, id, targetEp.season, targetEp.episode)) : null
      var selectedSeason = targetEp ? targetEp.season : (seasons.length ? seasons[0] : 0)

      var bg = Api.backdropUrl(meta.background, 'large')
      var poster = Api.posterUrl(meta.poster, 'large')
      var yearText = /^\d{4}(–\d{4})?$/.test(String(meta.releaseInfo || '')) ? meta.releaseInfo : (util.yearOf(meta) || '')
      var localCert = meta.certification || meta.contentRating || meta.ageRating || meta.rated || ''
      var metaBits = []
      if (yearText) metaBits.push('<span>' + esc(yearText) + '</span>')
      if (meta.imdbRating) metaBits.push('<span class="rating">' + UI.icon('star') + '<b>' + esc(meta.imdbRating) + '</b><span class="rating-scale">/10</span></span>')
      if (meta.runtime) metaBits.push('<span>' + esc(meta.runtime) + '</span>')
      metaBits.push('<span class="cert' + (localCert ? '' : ' is-pending') + '" id="detailCert">' + esc(localCert ? TV.data.certLabel(localCert) : 'Classificação…') + '</span>')

      var genres = (meta.genres || meta.genre || []).filter(Boolean)
      var inList = Store.isInList(realType, id)
      var catalogRoute = isSeries ? 'series' : 'movies'

      var primaryLabel = 'Assistir'
      if (isSeries && targetEp) {
        var pct = savedTarget && !savedTarget.finished && savedTarget.duration > 0 ? savedTarget.currentTime / savedTarget.duration : 0
        primaryLabel = pct > 0.02 && pct < 0.97
          ? 'Continuar ' + epLabel(targetEp) + ' · ' + util.fmtTime(savedTarget.currentTime)
          : 'Assistir ' + epLabel(targetEp)
      }

      var credits = []
      if (joinList(meta.director)) credits.push({ label: 'Direção', value: joinList(meta.director) })
      if (joinList(meta.writer)) credits.push({ label: 'Roteiro', value: joinList(meta.writer) })
      if (joinList(meta.cast)) credits.push({ label: 'Elenco', value: joinList(meta.cast).split(', ').slice(0, 8).join(', ') })
      if (joinList(meta.country)) credits.push({ label: 'País', value: joinList(meta.country) })
      if (joinList(meta.awards)) credits.push({ label: 'Prêmios', value: joinList(meta.awards) })

      var eyebrow = (isSeries ? 'Série' : 'Filme') + (isSeries && meta.status ? ' · ' + TV.data.statusLabel(meta.status) : '')
      var genresHtml = ''
      for (var gi = 0; gi < genres.length; gi++) {
        genresHtml += '<button type="button" class="chip genre-chip focusable" data-genre="' + esc(genres[gi]) + '" data-focus-key="detail:genre:' + gi + '">' + esc(TV.data.genreLabel(genres[gi])) + '</button>'
      }
      var creditsHtml = ''
      if (credits.length) {
        for (var ci = 0; ci < credits.length; ci++) {
          creditsHtml += '<div class="credit-item"><dt>' + esc(credits[ci].label) + '</dt><dd>' + esc(credits[ci].value) + '</dd></div>'
        }
        creditsHtml = '<dl class="detail-credits">' + creditsHtml + '</dl>'
      }

      container.innerHTML =
        '<div class="detail">' +
          '<div class="detail-backdrop">' + (bg ? '<img src="' + esc(bg) + '" alt="" onerror="this.style.display=\'none\'">' : '') + '</div>' +
          '<div class="detail-inner">' +
            '<button type="button" class="back-link focusable" id="detailBack" data-focus-key="detail:back">' + UI.icon('back') + '<span>Voltar</span></button>' +
            '<div class="detail-hero">' +
              '<div class="detail-poster">' + (poster ? '<img src="' + esc(poster) + '" alt="' + esc(name) + '" onerror="this.style.display=\'none\'"><span class="poster-fallback">' + esc(name) + '</span>' : '<span class="poster-fallback">' + esc(name) + '</span>') + '</div>' +
              '<div class="detail-info">' +
                '<span class="detail-eyebrow">' + esc(eyebrow) + '</span>' +
                '<h1 class="detail-title">' + esc(name) + '</h1>' +
                '<div class="detail-meta">' + metaBits.join('<span class="sep"></span>') + '</div>' +
                (genresHtml ? '<div class="detail-genres">' + genresHtml + '</div>' : '') +
                (meta.description ? '<p class="detail-desc">' + esc(meta.description) + '</p>' : '') +
                '<div class="detail-actions">' +
                  '<button type="button" class="btn btn-primary btn-lg focusable" id="detailPlay" data-focus-key="detail:play"' + (isSeries && !targetEp ? ' disabled' : '') + '>' + UI.icon('play') + '<span>' + esc(primaryLabel) + '</span></button>' +
                  '<button type="button" class="btn btn-glass btn-lg focusable' + (inList ? ' on' : '') + '" id="detailList" data-focus-key="detail:list">' + UI.icon(inList ? 'check' : 'plus') + '<span>' + (inList ? 'Na lista' : 'Minha lista') + '</span></button>' +
                '</div>' +
                creditsHtml +
              '</div>' +
            '</div>' +
            '<div id="episodesHost"></div>' +
            '<div id="similarHost"></div>' +
          '</div>' +
        '</div>'

      // ---- ações principais ----
      var backBtn = container.querySelector('#detailBack')
      backBtn.addEventListener('click', function () { ctx.back() })

      var playBtn = container.querySelector('#detailPlay')
      playBtn.addEventListener('click', function () {
        if (isSeries) {
          if (!targetEp) { UI.toast('Esta série não tem episódios listados no catálogo.', 'err'); return }
          TV.Picker.open({ media: media, episode: targetEp, season: targetEp.season })
        } else {
          TV.Picker.open({ media: media, episode: null, season: null })
        }
      })

      var listBtn = container.querySelector('#detailList')
      listBtn.addEventListener('click', function () {
        var added = Store.toggleList({ type: realType, id: id, name: name, poster: meta.poster || '', background: meta.background || '' })
        listBtn.innerHTML = UI.icon(added ? 'check' : 'plus') + '<span>' + (added ? 'Na lista' : 'Minha lista') + '</span>'
        if (added) util.addClass(listBtn, 'on'); else util.removeClass(listBtn, 'on')
        UI.toast(added ? 'Adicionado à Minha Lista.' : 'Removido da Minha Lista.', added ? 'ok' : '')
      })

      var genresHost = container.querySelector('.detail-genres')
      if (genresHost) {
        genresHost.addEventListener('click', function (e) {
          var b = util.closestWithAttr(e.target, 'data-genre')
          if (!b) return
          ctx.navigate({ name: catalogRoute, params: { genre: b.getAttribute('data-genre'), sort: 'popular' } })
        })
      }

      // ---- classificação indicativa ----
      var certEl = container.querySelector('#detailCert')
      if (certEl) {
        var imdbId = /^tt\d{5,12}$/.test(String(meta.imdb_id || id)) ? String(meta.imdb_id || id) : ''
        if (imdbId && !localCert) {
          Api.getCertification(imdbId, function (err, res) {
            if (ctx.isStale() || !certEl.parentNode) return
            var label = !err && res ? TV.data.certLabel(res.certification) : ''
            certEl.textContent = label || 'Não informada'
            util.removeClass(certEl, 'is-pending')
            if (!label) util.addClass(certEl, 'is-empty')
          })
        } else if (!localCert) {
          certEl.textContent = 'Não informada'
          util.removeClass(certEl, 'is-pending')
          util.addClass(certEl, 'is-empty')
        }
      }

      // ---- sinopse traduzida ----
      var descEl = container.querySelector('.detail-desc')
      if (descEl && meta.description) {
        Api.translateTexts([meta.description], function (arr) {
          if (ctx.isStale() || !descEl.parentNode) return
          if (arr && arr[0] && arr[0] !== meta.description) descEl.textContent = arr[0]
        })
      }

      Nav.focusByKey('detail:play', container) || Nav.focusByKey('detail:back', container)

      // ---- episódios ----
      if (isSeries) renderEpisodesHost()

      // ---- semelhantes ----
      loadSimilar()

      function renderEpisodesHost () {
        var host = container.querySelector('#episodesHost')
        if (!host) return
        if (!episodes.length) {
          host.innerHTML = '<section class="episodes"><div class="episodes-head"><h2>Episódios</h2></div><div class="ep-empty">O catálogo não trouxe a lista de episódios desta série. Sem ela não é possível escolher um episódio.</div></section>'
          return
        }
        var seasonCount = seasons.filter(function (s) { return s > 0 }).length
        host.innerHTML = '<section class="episodes">' +
          '<div class="episodes-head">' +
            '<div class="episodes-title-wrap"><h2>Episódios</h2><span class="hint">' + episodes.length + (episodes.length === 1 ? ' episódio' : ' episódios') + ' · ' + seasonCount + (seasonCount === 1 ? ' temporada' : ' temporadas') + '</span></div>' +
            '<div class="season-tabs hscroll" id="seasonTabs"></div>' +
          '</div>' +
          '<div class="ep-list" id="epList"></div>' +
        '</section>'
        var tabsEl = host.querySelector('#seasonTabs')
        var listEl = host.querySelector('#epList')
        var epRenderToken = 0

        tabsEl.addEventListener('click', function (e) {
          var btn = util.closestWithAttr(e.target, 'data-season')
          if (!btn) return
          var s = Number(btn.getAttribute('data-season'))
          if (s === selectedSeason) return
          selectedSeason = s
          renderEpisodes(true)
        })

        function renderEpisodes (focusSeasonTab) {
          var myToken = ++epRenderToken
          var tabsHtml = ''
          for (var t = 0; t < seasons.length; t++) {
            var s = seasons[t]
            tabsHtml += '<button type="button" class="season-tab focusable' + (s === selectedSeason ? ' active' : '') + '" data-season="' + s + '" data-focus-key="detail:season:' + s + '">' + (s === 0 ? 'Especiais' : 'Temporada ' + s) + '</button>'
          }
          tabsEl.innerHTML = tabsHtml
          var list = seasonsMap[selectedSeason] || []
          var html = ''
          for (var i = 0; i < list.length; i++) {
            var ep = list[i]
            var saved = Store.getProgressFor(TV.data.progressKey(realType, id, ep.season, ep.episode))
            var ratio = saved && saved.duration > 0 ? saved.currentTime / saved.duration : 0
            var partial = saved && !saved.finished && saved.currentTime > 15 && ratio < 0.97
            var watched = saved && saved.finished
            var sub = ep.title || ('Episódio ' + ep.episode)
            var date = fmtDate(ep.released)
            html += '<button type="button" class="ep focusable" data-ep-index="' + i + '" data-focus-key="detail:ep:' + selectedSeason + ':' + i + '" aria-label="Assistir ' + esc(epLabel(ep)) + ' ' + esc(sub) + '">' +
              '<span class="ep-thumb"><span class="ep-thumb-fallback">' + esc(epLabel(ep)) + '</span>' +
                (ep.thumbnail ? '<img loading="lazy" src="' + esc(ep.thumbnail) + '" alt="" onerror="this.style.display=\'none\'">' : '') +
                '<span class="ep-play-overlay">' + UI.icon('play') + '</span>' +
                (partial ? '<span class="ep-now">' + UI.icon('play') + '</span>' : '') +
              '</span>' +
              '<span class="ep-info">' +
                '<span class="ep-top"><span class="ep-num">' + esc(epLabel(ep)) + '</span><span class="ep-title">' + esc(sub) + '</span>' + (date ? '<span class="ep-date">' + esc(date) + '</span>' : '') + '</span>' +
                (ep.overview ? '<span class="ep-overview">' + esc(ep.overview) + '</span>' : '') +
                (partial ? '<span class="ep-progress"><span style="width:' + Math.max(2, Math.min(98, Math.round(ratio * 100))) + '%"></span></span>' : '') +
                (watched ? '<span class="ep-watched">✓ Assistido</span>' : '') +
              '</span>' +
            '</button>'
          }
          listEl.innerHTML = html
          var epButtons = util.$$('.ep', listEl)
          for (var b = 0; b < epButtons.length; b++) {
            epButtons[b].addEventListener('click', function () {
              var idx = Number(this.getAttribute('data-ep-index'))
              var ep = list[idx]
              if (ep) TV.Picker.open({ media: media, episode: ep, season: ep.season })
            })
          }
          if (focusSeasonTab) Nav.focusByKey('detail:season:' + selectedSeason, container)

          // Tradução das sinopses dos episódios em segundo plano.
          var items = []
          for (var q = 0; q < list.length; q++) {
            if (list[q].overview && epButtons[q]) items.push({ ep: list[q], el: epButtons[q].querySelector('.ep-overview') })
          }
          if (items.length) {
            Api.translateTexts(items.map(function (x) { return x.ep.overview }), function (trs) {
              if (ctx.isStale() || myToken !== epRenderToken) return
              for (var z = 0; z < items.length; z++) {
                if (items[z].el && items[z].el.parentNode && trs && trs[z]) items[z].el.textContent = trs[z]
              }
            })
          }
        }

        renderEpisodes(false)
      }

      function loadSimilar () {
        var similarHost = container.querySelector('#similarHost')
        if (!similarHost) return
        var info = TV.App.catalogFor(realType, 'top')
        if (!info || !genres.length) { if (similarHost.parentNode) similarHost.parentNode.removeChild(similarHost); return }
        Api.getCatalog(info.addon, realType, info.catalog.id, { genre: genres[0], skip: 0 }, function (err, data) {
          if (ctx.isStale()) return
          if (!similarHost.parentNode) return
          if (err || !data) { similarHost.parentNode.removeChild(similarHost); return }
          var metas = (data.metas || []).filter(function (m) { return m && m.id && m.id !== id }).slice(0, 18)
          if (!metas.length) { similarHost.parentNode.removeChild(similarHost); return }
          var cards = ''
          for (var i = 0; i < metas.length; i++) {
            cards += UI.cardHtml(metas[i], metas[i].type === 'series' ? 'series' : 'movie', { key: 'detail:similar:' + i })
          }
          similarHost.innerHTML = '<section class="similar-section">' +
            '<div class="section-head"><h2>Conteúdos semelhantes</h2><span class="hint">' + esc(TV.data.genreLabel(genres[0])) + '</span>' +
              '<button type="button" class="see-all focusable" id="similarSeeAll" data-focus-key="detail:similar-all">Ver tudo ' + UI.icon('next') + '</button></div>' +
            '<div class="hscroll row-body">' + cards + '</div>' +
          '</section>'
          var seeAll = similarHost.querySelector('#similarSeeAll')
          if (seeAll) seeAll.addEventListener('click', function () {
            ctx.navigate({ name: catalogRoute, params: { genre: genres[0], sort: 'popular' } })
          })
        })
      }
    }

    load()
  }

  TV.Views = TV.Views || {}
  TV.Views.detail = { render: render }
})(window)
