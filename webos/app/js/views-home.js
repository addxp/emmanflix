// EmmanFlix TV — Início: destaque, fileiras por gênero/ordem, recomendados e
// "Continuar assistindo". As fileiras carregam sob demanda ao rolar.
(function (root) {
  'use strict'

  var TV = root.TV = root.TV || {}
  var util = TV.util, UI = TV.UI, Api = TV.Api, Store = TV.store, Nav = TV.Nav
  var esc = util.esc

  // Última rolagem/foco da home, para voltar do detalhe/player no mesmo lugar.
  var memory = null

  function skeletonHero () {
    return '<div class="hero-loading-inner">' +
      '<span class="sk-line sk-block" style="width:130px;height:16px"></span>' +
      '<span class="sk-line sk-block" style="width:560px;height:86px;margin-top:22px"></span>' +
      '<span class="sk-line sk-block" style="width:250px;height:18px;margin-top:22px"></span>' +
      '<span class="sk-line sk-block" style="width:640px;height:18px;margin-top:22px"></span>' +
      '<span class="sk-line sk-block" style="width:310px;height:58px;margin-top:28px;border-radius:12px"></span>' +
    '</div>'
  }

  function rowShell (row) {
    var key = esc(row.key)
    return '<section class="section" data-row-key="' + key + '">' +
      '<div class="section-head">' +
        '<h2>' + esc(row.title) + '</h2>' +
        (row.hint ? '<span class="hint">' + esc(row.hint) + '</span>' : '') +
        (row.seeAll ? '<button type="button" class="see-all focusable" data-see-all="' + key + '" data-focus-key="home:seeall:' + key + '">Ver tudo ' + UI.icon('next') + '</button>' : '') +
      '</div>' +
      '<div class="hscroll row-body" data-row-body="' + key + '"><div class="row-msg"><span class="spinner sm"></span> Carregando…</div></div>' +
    '</section>'
  }

  function openContinueEntry (entry) {
    var media = { type: entry.type, id: entry.id, name: entry.name, poster: entry.poster || '', background: entry.background || '' }
    var episode = entry.type === 'series' && entry.season !== null && entry.season !== undefined && entry.episodeId
      ? { id: entry.episodeId, season: Number(entry.season), episode: Number(entry.episode), title: entry.episodeTitle || '' }
      : null
    TV.Picker.open({ media: media, episode: episode, season: episode ? episode.season : null })
  }

  function continueSectionHtml (list, opts) {
    if (!list || !list.length) return ''
    opts = opts || {}
    var focusPrefix = opts.focusPrefix || 'home:continue:'
    var sectionId = opts.sectionId || 'continue-section'
    var rowId = opts.rowId || 'continueRow'
    var cards = ''
    for (var i = 0; i < list.length; i++) {
      var e = list[i]
      var pct = Math.max(2, Math.min(98, Math.round((e.currentTime / e.duration) * 100)))
      var poster = Api.posterUrl(e.poster, 'medium')
      var epCode = e.type === 'series' && e.season !== null && e.season !== undefined ? 'T' + util.pad2(e.season) + ' E' + util.pad2(e.episode) : ''
      var epTitle = e.type === 'series' && e.episodeTitle ? e.episodeTitle : ''
      var sub = [e.type === 'series' ? 'Série' : 'Filme', epCode, epTitle].filter(function (x) { return !!x }).join(' · ')
      cards += '<button type="button" class="cont-card focusable" data-continue-index="' + i + '" data-focus-key="' + esc(focusPrefix) + i + '" aria-label="Continuar ' + esc(e.name) + '">' +
        '<span class="cont-thumb"><span class="cont-fallback">' + esc(e.name) + '</span>' +
          (poster ? '<img loading="lazy" src="' + esc(poster) + '" alt="" onerror="this.style.display=\'none\'">' : '') +
          '<span class="cont-play-ico">' + UI.icon('play') + '</span>' +
          '<span class="cont-bar"><span style="width:' + pct + '%"></span></span>' +
        '</span>' +
        '<span class="cont-info"><span class="cont-name">' + esc(e.name) + '</span><span class="cont-sub">' + esc(sub) + ' · ' + esc(util.fmtTime(e.currentTime)) + ' de ' + esc(util.fmtTime(e.duration)) + '</span></span>' +
      '</button>'
    }
    return '<section class="section" id="' + esc(sectionId) + '">' +
      '<div class="section-head"><h2>Continuar assistindo</h2><span class="hint">' + list.length + (list.length === 1 ? ' título' : ' títulos') + '</span></div>' +
      '<div class="hscroll row-body" id="' + esc(rowId) + '">' + cards + '</div>' +
    '</section>'
  }

  function render (container, params, ctx) {
    var topInfo = TV.App.catalogFor('movie', 'top')
    if (!topInfo) {
      var boot = TV.App.boot || {}
      container.innerHTML = '<div class="boot-screen"><div class="empty-state">' +
        '<span class="empty-icon">' + UI.icon('film') + '</span>' +
        '<h3>Não foi possível carregar o catálogo</h3>' +
        '<p>O app não conseguiu falar com o servidor <b>' + esc(Api.getServer()) + '</b>.<br>' + (boot.error ? esc(boot.error) : 'Verifique a internet da TV e o endereço do servidor em Ajustes.') + '</p>' +
        '<div class="empty-actions">' +
          '<button type="button" class="btn btn-primary focusable" id="homeRetryBoot" data-focus-key="home:retry">' + UI.icon('refresh') + '<span>Tentar novamente</span></button>' +
          '<button type="button" class="btn btn-glass focusable" id="homeGoSettings" data-focus-key="home:settings">' + UI.icon('settings') + '<span>Abrir Ajustes</span></button>' +
        '</div></div></div>'
      container.querySelector('#homeRetryBoot').addEventListener('click', function () { ctx.refresh() })
      container.querySelector('#homeGoSettings').addEventListener('click', function () { ctx.navigate({ name: 'settings', params: {} }) })
      Nav.focusByKey('home:retry', container)
      return
    }

    var restore = ctx.restoring && memory ? memory : null
    memory = null

    var cont = Store.continueWatching()
    var rows = []
    function addRow (row) { if (row && row.sources && row.sources.length) rows.push(row) }
    var topMovie = TV.App.catalogFor('movie', 'top')
    var topSeries = TV.App.catalogFor('series', 'top')
    var yearMovie = TV.App.catalogFor('movie', 'year')
    var yearSeries = TV.App.catalogFor('series', 'year')
    var rateMovie = TV.App.catalogFor('movie', 'imdbRating')
    var rateSeries = TV.App.catalogFor('series', 'imdbRating')

    addRow({ key: 'trending', title: 'Em alta', hint: 'Filmes e séries em destaque', sources: [rs(topMovie, 'movie'), rs(topSeries, 'series')].filter(Boolean) })
    addRow({ key: 'new', title: 'Lançamentos', hint: 'Novidades recentes', sources: [rs(yearMovie, 'movie'), rs(yearSeries, 'series')].filter(Boolean), seeAll: { route: 'movies', params: { sort: 'release' } } })
    addRow({ key: 'movies-popular', title: 'Filmes populares', sources: [rs(topMovie, 'movie')].filter(Boolean), seeAll: { route: 'movies', params: { sort: 'popular' } } })
    addRow({ key: 'series-popular', title: 'Séries populares', sources: [rs(topSeries, 'series')].filter(Boolean), seeAll: { route: 'series', params: { sort: 'popular' } } })
    addRow({ key: 'top-rated', title: 'Mais bem avaliados', hint: 'Notas IMDb', sources: [rs(rateMovie, 'movie'), rs(rateSeries, 'series')].filter(Boolean), sortBy: 'rating', seeAll: { route: 'movies', params: { sort: 'rating' } } })

    function rs (info, type, extra) {
      if (!info) return null
      return { addon: info.addon, type: type, catalogId: info.catalog.id, extra: extra || {} }
    }

    var rowsHtml = ''
    for (var i = 0; i < rows.length; i++) rowsHtml += rowShell(rows[i])

    container.innerHTML =
      '<div class="home-page">' +
        '<section class="hero hero-loading" id="hero">' + skeletonHero() + '</section>' +
        '<div class="sections" id="sections">' + continueSectionHtml(cont) + rowsHtml + '</div>' +
      '</div>'

    var heroEl = container.querySelector('#hero')
    var sections = container.querySelector('#sections')
    var rowState = {}
    var rowOrder = []
    var scrollRaf = 0
    var heroReady = false
    var restorePending = restore && restore.focusKey ? restore.focusKey : ''
    var restorePositionOnly = !!(restore && !restore.focusKey)
    var restoreTimer = null

    function cleanupRestore () {
      restorePending = ''
      if (restoreTimer) { clearTimeout(restoreTimer); restoreTimer = null }
    }

    function restoreBelongsHere (key) {
      return !!restorePending && restorePending.indexOf('home:' + key + ':card:') === 0
    }

    // Foco em algo visível na tela atual, sem rolar a página (usado quando o
    // item salvo não existe mais ou quando só a posição foi guardada).
    function pickVisibleFallback () {
      var list = container.querySelectorAll('.focusable')
      var vh = root.innerHeight || document.documentElement.clientHeight || 1080
      var vw = root.innerWidth || document.documentElement.clientWidth || 1920
      var safeTop = 100
      var safeBottom = vh - 24
      var best = null
      var bestScore = Infinity
      for (var i = 0; i < list.length; i++) {
        var el = list[i]
        if (el.disabled || util.hasClass(el, 'disabled')) continue
        var r = el.getBoundingClientRect()
        if (r.width < 2 || r.height < 2) continue
        if (r.bottom <= safeTop || r.top >= safeBottom) continue
        var visTop = Math.max(r.top, safeTop)
        var visBottom = Math.min(r.bottom, safeBottom)
        var ratio = Math.max(0, visBottom - visTop) / r.height
        var cx = r.left + r.width / 2
        var cy = r.top + r.height / 2
        var score = (1 - ratio) * 900 + Math.abs(cy - vh * 0.55) * 0.35 + Math.abs(cx - vw / 2) * 0.06
        if (score < bestScore) { bestScore = score; best = el }
      }
      return best
    }

    function focusDefault (noScroll) {
      var key = cont.length ? 'home:continue:0' : 'home:play'
      var el = util.byFocusKey(container, key)
      if (el) return Nav.focus(el, !!noScroll)
      return false
    }

    function failRestoreFocus () {
      if (!restorePending) return
      cleanupRestore()
      if (Nav.getFocus()) return
      var vis = pickVisibleFallback()
      if (vis) { Nav.focus(vis, true); return }
      if (heroReady || cont.length) focusDefault(false)
    }

    function tryRestoreFocus () {
      if (!restorePending) return true
      var el = util.byFocusKey(container, restorePending)
      if (el && Nav.focus(el, false, true)) {
        cleanupRestore()
        return true
      }
      return false
    }

    function afterFocusReady () {
      if (restorePending) tryRestoreFocus()
      if (restorePositionOnly && !Nav.getFocus()) {
        var posTarget = pickVisibleFallback()
        if (posTarget) { restorePositionOnly = false; Nav.focus(posTarget, true); return }
        if (!restoreTimer) {
          restoreTimer = setTimeout(function () {
            restoreTimer = null
            if (ctx.isStale() || Nav.getFocus()) return
            var vis = pickVisibleFallback()
            if (vis) { Nav.focus(vis, true); restorePositionOnly = false; return }
            if (restorePositionOnly) { restorePositionOnly = false; focusDefault(false) }
          }, 1200)
        }
        return
      }
      if (!restorePending && !Nav.getFocus()) focusDefault(false)
    }

    for (var r = 0; r < rows.length; r++) {
      rowState[rows[r].key] = {
        row: rows[r],
        section: sections.querySelector('[data-row-key="' + rows[r].key + '"]'),
        loaded: false,
        loading: false,
        metas: null
      }
      rowOrder.push(rows[r].key)
    }

    // ---- fileiras sob demanda ----
    function setRowMessage (key, html) {
      var st = rowState[key]
      if (!st || !st.section) return
      var body = st.section.querySelector('[data-row-body]')
      if (body) body.innerHTML = html
    }

    function loadRow (key) {
      var st = rowState[key]
      if (!st || st.loaded || st.loading) return
      st.loading = true
      setRowMessage(key, '<div class="row-msg"><span class="spinner sm"></span> Carregando…</div>')
      fetchRowMetas(st.row, function (err, metas) {
        if (ctx.isStale()) return
        st.loading = false
        if (err) {
          st.loaded = false
          setRowMessage(key, '<div class="row-msg">Não foi possível carregar esta fileira: ' + esc(err.message || 'erro desconhecido') + ' <button type="button" class="btn btn-sm btn-glass focusable" data-row-retry="' + esc(key) + '" data-focus-key="home:retry:' + esc(key) + '">Tentar novamente</button></div>')
          if (restoreBelongsHere(key)) failRestoreFocus()
          return
        }
        if (!metas.length) {
          st.loaded = true
          setRowMessage(key, '<div class="row-msg">Nenhum título disponível nesta fileira agora.</div>')
          if (restoreBelongsHere(key)) failRestoreFocus()
          return
        }
        st.loaded = true
        st.metas = metas
        var html = ''
        for (var m = 0; m < metas.length; m++) {
          html += UI.cardHtml(metas[m], metas[m].type === 'series' ? 'series' : 'movie', { key: 'home:' + key + ':card:' + m })
        }
        setRowMessage(key, html)
        if (restorePending) tryRestoreFocus()
        if (restorePositionOnly && heroReady && !Nav.getFocus()) {
          var posEl = pickVisibleFallback()
          if (posEl) { restorePositionOnly = false; Nav.focus(posEl, true); return }
        }
        if (!restorePending && !restorePositionOnly && !Nav.getFocus() && heroReady) {
          var firstCard = st.section.querySelector('.card')
          if (firstCard) Nav.focus(firstCard, true)
        }
      })
    }

    function maybeLoadRows () {
      if (ctx.isStale()) return
      var vh = root.innerHeight || document.documentElement.clientHeight || 1080
      for (var k = 0; k < rowOrder.length; k++) {
        var key = rowOrder[k]
        var st = rowState[key]
        if (!st || st.loaded || st.loading || !st.section) continue
        var rect = st.section.getBoundingClientRect()
        if (rect.top < vh + 360 && rect.bottom > -200) loadRow(key)
      }
    }

    function onScroll () {
      if (ctx.isStale()) return
      if (scrollRaf) return
      scrollRaf = requestAnimationFrame(function () { scrollRaf = 0; maybeLoadRows() })
    }
    root.addEventListener('scroll', onScroll, false)
    ctx.onCleanup(function () {
      root.removeEventListener('scroll', onScroll, false)
      if (scrollRaf) { try { cancelAnimationFrame(scrollRaf) } catch (e) {} scrollRaf = 0 }
    })
    ctx.onCleanup(function () {
      var f = Nav.getFocus()
      memory = {
        scrollY: root.pageYOffset || document.documentElement.scrollTop || 0,
        focusKey: f && container.contains(f) ? Nav.getFocusKey() : ''
      }
    })

    // ---- interações (delegação) ----
    container.addEventListener('click', function (e) {
      var contBtn = util.closestWithAttr(e.target, 'data-continue-index')
      if (contBtn) {
        var idx = Number(contBtn.getAttribute('data-continue-index'))
        var entry = cont[idx]
        if (entry) openContinueEntry(entry)
        return
      }
      var see = util.closestWithAttr(e.target, 'data-see-all')
      if (see) {
        var key = see.getAttribute('data-see-all')
        var st = rowState[key]
        if (st && st.row && st.row.seeAll) ctx.navigate({ name: st.row.seeAll.route, params: st.row.seeAll.params })
        return
      }
      var retry = util.closestWithAttr(e.target, 'data-row-retry')
      if (retry) {
        var rk = retry.getAttribute('data-row-retry')
        var rsx = rowState[rk]
        if (rsx) { rsx.loading = false; rsx.loaded = false; loadRow(rk) }
      }
    })

    // ---- rolagem/foco restaurados ao voltar de detalhes/player ----
    if (restore) {
      var savedY = Math.max(0, Number(restore.scrollY) || 0)
      if (savedY) { try { root.scrollTo(0, savedY) } catch (e) { /* ignora */ } }
      if (restorePending) {
        if (!tryRestoreFocus()) {
          restoreTimer = setTimeout(function () {
            if (ctx.isStale()) return
            failRestoreFocus()
          }, 10000)
        }
      }
    }

    // ---- fileira "Continuar assistindo" ----
    if (!restorePending && !restorePositionOnly && !Nav.getFocus()) {
      if (cont.length) Nav.focusByKey('home:continue:0', container)
    }

    maybeLoadRows()

    // ---- destaque ----
    function renderHero (meta) {
      if (ctx.isStale()) return
      var bg = Api.backdropUrl(meta.background, 'large')
      var genres = (meta.genres || meta.genre || []).filter(Boolean)
      var bits = []
      var year = util.yearOf(meta)
      if (year) bits.push(esc(year))
      if (meta.imdbRating) bits.push('<span class="hero-rate">' + UI.icon('star') + esc(meta.imdbRating) + '</span>')
      if (meta.runtime) bits.push(esc(meta.runtime))
      var rawCert = meta.certification || meta.contentRating || meta.ageRating || meta.rated || ''
      if (rawCert) bits.push(esc(TV.data.certLabel(rawCert)))
      if (genres.length) bits.push(esc(genres.slice(0, 3).map(TV.data.genreLabel).join(' · ')))
      heroEl.className = 'hero hero-ready'
      heroEl.innerHTML =
        '<div class="hero-bg">' + (bg ? '<img src="' + esc(bg) + '" alt="" onerror="this.style.display=\'none\'">' : '') + '</div>' +
        '<div class="hero-shade"></div>' +
        '<div class="hero-content">' +
          '<span class="hero-eyebrow">Destaque EmmanFlix</span>' +
          '<h1 class="hero-title">' + esc(meta.name || 'Sem título') + '</h1>' +
          '<div class="hero-meta">' + bits.map(function (b) { return '<span>' + b + '</span>' }).join('<i class="dot"></i>') + '</div>' +
          (meta.description ? '<p class="hero-desc">' + esc(meta.description) + '</p>' : '') +
          '<div class="hero-actions">' +
            '<button type="button" class="btn btn-primary btn-lg focusable" id="heroPlay" data-focus-key="home:play">' + UI.icon('play') + '<span>Assistir</span></button>' +
            '<button type="button" class="btn btn-glass btn-lg focusable" id="heroInfo" data-focus-key="home:info">' + UI.icon('info') + '<span>Mais informações</span></button>' +
          '</div>' +
        '</div>'
      heroEl.querySelector('#heroPlay').addEventListener('click', function () {
        TV.Picker.open({ media: { type: 'movie', id: meta.id, name: meta.name, poster: meta.poster || '', background: meta.background || '', meta: meta } })
      })
      heroEl.querySelector('#heroInfo').addEventListener('click', function () { ctx.navigate({ name: 'detail', params: { type: 'movie', id: meta.id } }) })
      if (meta.description) {
        var descEl = heroEl.querySelector('.hero-desc')
        Api.translateTexts([meta.description], function (arr) {
          if (ctx.isStale() || !descEl || !descEl.parentNode) return
          if (arr && arr[0] && arr[0] !== meta.description) descEl.textContent = arr[0]
        })
      }
      heroReady = true
      afterFocusReady()
      maybeLoadRows()
    }

    function renderFallbackHero (message) {
      if (ctx.isStale()) return
      heroEl.className = 'hero hero-ready hero-fallback'
      heroEl.innerHTML =
        '<div class="hero-shade"></div>' +
        '<div class="hero-content">' +
          '<span class="hero-eyebrow">EmmanFlix</span>' +
          '<h1 class="hero-title">Filmes e séries<br>para a sua TV</h1>' +
          '<p class="hero-desc">' + esc(message || 'Escolha um título no catálogo abaixo para começar.') + '</p>' +
          '<div class="hero-actions">' +
            '<button type="button" class="btn btn-primary btn-lg focusable" id="heroMovies" data-focus-key="home:play">' + UI.icon('film') + '<span>Explorar filmes</span></button>' +
            '<button type="button" class="btn btn-glass btn-lg focusable" id="heroSeries" data-focus-key="home:info">' + UI.icon('tv') + '<span>Explorar séries</span></button>' +
          '</div>' +
        '</div>'
      heroEl.querySelector('#heroMovies').addEventListener('click', function () { ctx.navigate({ name: 'movies', params: { sort: 'popular' } }) })
      heroEl.querySelector('#heroSeries').addEventListener('click', function () { ctx.navigate({ name: 'series', params: { sort: 'popular' } }) })
      heroReady = true
      afterFocusReady()
      maybeLoadRows()
    }

    // ---- recomendados (depende de gostos salvos ou do destaque) ----
    function insertRecommended (heroMeta) {
      if (ctx.isStale()) return
      var saved = Store.getList()
      var signals = cont.concat(saved)
      function finish (genre, type, basis) {
        if (ctx.isStale() || !genre) return
        var info = TV.App.catalogFor(type, 'top')
        if (!info) return
        var exclude = {}
        for (var a = 0; a < cont.length; a++) exclude[cont[a].type + ':' + cont[a].id] = 1
        for (var b = 0; b < saved.length; b++) exclude[saved[b].type + ':' + saved[b].id] = 1
        if (heroMeta) exclude['movie:' + heroMeta.id] = 1
        var rec = {
          key: 'recommended',
          title: 'Recomendados',
          hint: basis ? 'Baseado em ' + basis : TV.data.genreLabel(genre),
          seeAll: { route: type === 'series' ? 'series' : 'movies', params: { genre: genre, sort: 'popular' } },
          sources: [{ addon: info.addon, type: type, catalogId: info.catalog.id, extra: { genre: genre } }],
          exclude: exclude
        }
        if (rowState.recommended) return
        var holder = document.createElement('div')
        holder.innerHTML = rowShell(rec)
        var section = holder.firstChild
        if (!section) return
        // "Continuar assistindo" fica sempre em primeiro; recomendados entram no fim.
        sections.appendChild(section)
        rowState.recommended = { row: rec, section: section, loaded: false, loading: false, metas: null }
        rowOrder.push('recommended')
        maybeLoadRows()
      }
      function fromHero () {
        if (!heroMeta) { finish('', '', ''); return }
        var gs = (heroMeta.genres || heroMeta.genre || []).filter(Boolean)
        if (!gs.length) return
        finish(gs[0], 'movie', heroMeta.name || '')
      }
      if (signals.length) {
        var first = signals[0]
        Api.getMeta(first.type, first.id, function (err, data) {
          if (ctx.isStale()) return
          var full = !err && data ? data.meta : null
          var gs = full ? (full.genres || full.genre || []).filter(Boolean) : []
          if (gs.length) finish(gs[0], first.type === 'series' ? 'series' : 'movie', first.name || (full && full.name) || '')
          else fromHero()
        })
      } else {
        fromHero()
      }
    }

    function fetchRowMetas (row, cb) {
      var sources = row.sources || []
      if (!sources.length) { cb(null, []); return }
      var lists = new Array(sources.length)
      var remaining = sources.length
      var failures = 0
      var lastErr = ''
      var done = false
      for (var si = 0; si < sources.length; si++) {
        (function (src, index) {
          var extra = util.extend({ skip: 0 }, src.extra || {})
          Api.getCatalog(src.addon, src.type, src.catalogId, extra, function (err, data) {
            if (done) return
            if (err) {
              failures++
              lastErr = err.message || lastErr
              lists[index] = []
            } else {
              var metas = data && Object.prototype.toString.call(data.metas) === '[object Array]' ? data.metas : []
              var out = []
              for (var mi = 0; mi < metas.length; mi++) {
                var m = metas[mi]
                if (!m || !m.id) continue
                m = util.extend({}, m)
                m.type = m.type === 'series' || m.type === 'movie' ? m.type : src.type
                out.push(m)
              }
              lists[index] = out
            }
            remaining--
            if (remaining > 0) return
            done = true
            if (failures === sources.length) { cb(new Error(lastErr || 'Falha ao carregar a fileira')); return }
            var nonEmpty = lists.filter(function (l) { return l && l.length })
            if (!nonEmpty.length) { cb(null, []); return }
            var seen = {}
            var exclude = row.exclude || {}
            var result = []
            function push (m) {
              if (!m || !m.id) return
              var key = m.type + ':' + m.id
              if (seen[key] || exclude[key]) return
              seen[key] = 1
              result.push(m)
            }
            if (row.sortBy === 'rating') {
              var all = []
              for (var li = 0; li < lists.length; li++) all = all.concat(lists[li] || [])
              all.sort(function (a, b) { return (Number(b.imdbRating) || 0) - (Number(a.imdbRating) || 0) })
              for (var ai = 0; ai < all.length; ai++) push(all[ai])
            } else if (nonEmpty.length === 1) {
              for (var ni = 0; ni < nonEmpty[0].length; ni++) push(nonEmpty[0][ni])
            } else {
              var max = 0
              for (var ml = 0; ml < nonEmpty.length; ml++) max = Math.max(max, nonEmpty[ml].length)
              for (var pi = 0; pi < max; pi++) {
                for (var q = 0; q < nonEmpty.length; q++) if (nonEmpty[q][pi]) push(nonEmpty[q][pi])
              }
            }
            cb(null, result.slice(0, 22))
          })
        })(sources[si], si)
      }
    }

    // Busca o destaque (metadados completos) e cai no fallback se falhar.
    Api.getCatalog(topInfo.addon, 'movie', topInfo.catalog.id, { skip: 0 }, function (err, data) {
      if (ctx.isStale()) return
      if (err || !data) {
        renderFallbackHero('Não foi possível carregar o destaque agora. O catálogo continua disponível abaixo.')
        insertRecommended(null)
        return
      }
      var metas = (data.metas || []).filter(function (m) { return m && m.id })
      var candidate = metas.filter(function (m) { return m.background && m.description })[0] || metas.filter(function (m) { return m.background })[0] || metas[0]
      if (!candidate) {
        renderFallbackHero('O catálogo não trouxe um destaque agora. Escolha um título abaixo.')
        insertRecommended(null)
        return
      }
      Api.getMeta('movie', candidate.id, function (err2, full) {
        if (ctx.isStale()) return
        var merged = util.extend({}, candidate)
        if (!err2 && full && full.meta) merged = util.extend(merged, full.meta)
        merged.type = 'movie'
        renderHero(merged)
        insertRecommended(merged)
      })
    })
  }

  TV.Views = TV.Views || {}
  TV.Views.home = { render: render }
  // Reaproveitado pelo catálogo (Filmes/Séries) para mostrar "Continuar assistindo" no topo.
  TV.continueRow = { html: continueSectionHtml, openEntry: openContinueEntry }
})(window)
