// EmmanFlix — página de detalhes (filme ou série, com temporadas, episódios e semelhantes).

import {
  $, api, backdropUrl, certLabel, esc, fmtTime, icons, isNativeOffline, posterUrl, progressKey, store, toast, translateTexts, yearOf
} from './api.js?v=140'
import { openStreamPicker } from './picker.js?v=140'
import { openTravelPlanner } from './travel.js?v=140'

const STATUS_PT = {
  'returning series': 'Em andamento',
  'in production': 'Em produção',
  ended: 'Finalizada',
  canceled: 'Cancelada',
  cancelled: 'Cancelada',
  planned: 'Planejada',
  pilot: 'Piloto'
}
function statusLabel (raw) {
  const key = String(raw || '').trim().toLowerCase()
  return STATUS_PT[key] || raw
}

function pad2 (n) { return String(n ?? 0).padStart(2, '0') }

function makeEp (v) {
  return {
    id: v.id,
    season: Number(v.season) || 0,
    episode: Number(v.episode ?? v.number) || 0,
    // O Cinemeta entrega o título do episódio em `name`; alguns addons usam `title`.
    title: v.title || v.name || '',
    overview: v.overview || v.description || '',
    thumbnail: v.thumbnail || '',
    released: v.released || v.firstAired || ''
  }
}

function fmtDate (iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''))
  return m ? `${m[3]}/${m[2]}/${m[1]}` : ''
}

function epLabel (ep) {
  return `T${pad2(ep.season)} E${pad2(ep.episode)}`
}

const STAR_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2Z"/></svg>'

// Escolhe qual episódio o botão principal deve abrir:
// 1) um episódio parcialmente assistido (o mais recente); 2) o primeiro não assistido; 3) o primeiro.
function pickTargetEpisode (type, id, episodes) {
  if (!episodes.length) return null
  const regular = episodes.filter((ep) => ep.season > 0)
  const pool = regular.length ? regular : episodes
  const entries = pool.map((ep) => ({ ep, saved: store.getProgressFor(progressKey(type, id, ep.season, ep.episode)) }))
  const partial = entries
    .filter(({ saved }) => saved && !saved.finished && saved.duration > 0 && saved.currentTime > 15 && saved.currentTime / saved.duration < 0.97)
    .sort((a, b) => (b.saved.updatedAt || 0) - (a.saved.updatedAt || 0))[0]
  if (partial) return partial.ep
  const unwatched = entries.find(({ saved }) => !saved || !saved.finished)
  return (unwatched || entries[0]).ep
}

function similarCardHtml (meta, type) {
  const name = meta.name || ''
  const poster = posterUrl(meta.poster, 'medium')
  const inList = store.isInList(type, meta.id)
  return `<div class="card" tabindex="0" role="link" aria-label="${esc(name)}" data-href="#/title/${type}/${encodeURIComponent(meta.id)}">
    <div class="card-poster">
      <div class="card-fallback">${esc(name)}</div>
      ${poster ? `<img loading="lazy" decoding="async" src="${esc(poster)}" alt="" onload="this.classList.add('loaded')" onerror="this.remove()">` : ''}
      ${meta.imdbRating ? `<span class="card-rate">${STAR_SVG}${esc(meta.imdbRating)}</span>` : ''}
      <button class="card-fav ${inList ? 'on' : ''}" data-fav="1" aria-pressed="${inList}" aria-label="Minha Lista" title="${inList ? 'Remover da Minha Lista' : 'Minha Lista'}"
        data-type="${esc(type)}" data-id="${esc(meta.id)}" data-name="${esc(name)}"
        data-poster="${esc(meta.poster || '')}" data-background="${esc(meta.background || '')}">${inList ? icons.check : icons.plus}</button>
      <span class="card-play-hint">${icons.play}</span>
    </div>
    <div class="card-title">${esc(name)}</div>
  </div>`
}

function bindSimilarPager (host) {
  const row = host.querySelector('.row')
  const pager = host.querySelector('[data-pager]')
  if (!row || !pager) return
  const render = () => {
    const max = row.scrollWidth - row.clientWidth
    if (max <= 8 || row.children.length < 2) {
      pager.innerHTML = ''
      pager.dataset.count = '0'
      return
    }
    const count = Math.max(2, Math.min(6, Math.round(row.scrollWidth / Math.max(1, row.clientWidth))))
    if (pager.dataset.count !== String(count)) {
      pager.dataset.count = String(count)
      pager.innerHTML = Array.from({ length: count }, (_, i) => `<button type="button" class="pager-dot" data-page="${i}" aria-label="Ir para a página ${i + 1}"></button>`).join('')
      pager.querySelectorAll('.pager-dot').forEach((dot) => {
        dot.addEventListener('click', () => {
          const idx = Number(dot.dataset.page)
          row.scrollTo({ left: idx * ((row.scrollWidth - row.clientWidth) / Math.max(1, count - 1)), behavior: 'smooth' })
        })
      })
    }
    const activeIdx = Math.round((Math.max(0, row.scrollLeft) / max) * (count - 1))
    pager.querySelectorAll('.pager-dot').forEach((dot, i) => dot.classList.toggle('active', i === activeIdx))
  }
  let raf = 0
  row.addEventListener('scroll', () => {
    cancelAnimationFrame(raf)
    raf = requestAnimationFrame(render)
  }, { passive: true })
  window.addEventListener('resize', () => {
    clearTimeout(host._pagerTimer)
    host._pagerTimer = setTimeout(render, 150)
  })
  render()
}

function skeletonRow (count = 8) {
  return Array.from({ length: count }, () => '<div class="sk-card"><div class="sk-poster sk-block"></div><div class="sk-line sk-block"></div><div class="sk-line sk-block" style="width:62%"></div></div>').join('')
}

export async function renderDetail (viewEl, route, ctx) {
  const type = route.type
  const requestedId = route.id
  viewEl.innerHTML = '<div class="detail detail-loading"><div class="detail-inner"><div class="loading-block"><span class="spinner"></span><span>Carregando detalhes…</span></div></div></div>'

  let meta
  try {
    const data = await api.getMeta(type, requestedId)
    meta = data?.meta
    if (!meta || !meta.id) throw new Error('Metadados não encontrados')
  } catch (err) {
    if (ctx.isStale()) return
    viewEl.innerHTML = `<div class="page"><div class="error-box"><h3>Não foi possível carregar este título</h3><p>${esc(err.message || 'Erro desconhecido')}</p><div style="margin-top:16px;display:flex;gap:10px;flex-wrap:wrap"><a class="btn btn-glass" href="#/">Voltar ao início</a><button class="btn btn-primary" id="detailRetry">Tentar novamente</button></div></div></div>`
    $('#detailRetry', viewEl)?.addEventListener('click', () => ctx.refresh())
    return
  }
  if (ctx.isStale()) return

  const id = meta.id
  const name = meta.name || 'Sem título'
  const originalName = String(meta.nameOriginal || '').trim()
  const realType = meta.type === 'series' ? 'series' : (meta.type === 'movie' ? 'movie' : type)
  const isSeries = realType === 'series'
  document.title = `${name} — EmmanFlix`

  const media = {
    type: realType,
    id,
    name,
    poster: meta.poster || '',
    background: meta.background || '',
    meta
  }

  const episodes = isSeries && Array.isArray(meta.videos)
    ? meta.videos.filter((v) => v && (v.id || (v.season !== undefined && v.episode !== undefined))).map(makeEp).sort((a, b) => a.season - b.season || a.episode - b.episode)
    : []

  const seasonsMap = new Map()
  for (const ep of episodes) {
    if (!seasonsMap.has(ep.season)) seasonsMap.set(ep.season, [])
    seasonsMap.get(ep.season).push(ep)
  }
  const seasons = [...seasonsMap.keys()].sort((a, b) => (a === 0 ? 1 : 0) - (b === 0 ? 1 : 0) || a - b)

  const targetEp = isSeries ? pickTargetEpisode(realType, id, episodes) : null
  const savedTarget = targetEp ? store.getProgressFor(progressKey(realType, id, targetEp.season, targetEp.episode)) : null
  let selectedSeason = targetEp ? targetEp.season : (seasons[0] ?? 0)

  // ---- Cabeçalho / informações ----
  const bg = backdropUrl(meta.background, 'large')
  const poster = posterUrl(meta.poster, 'large')
  const yearText = /^\d{4}(–\d{4})?$/.test(String(meta.releaseInfo || '')) ? meta.releaseInfo : (yearOf(meta) || '')
  const metaBits = []
  if (yearText) metaBits.push(`<span>${esc(yearText)}</span>`)
  if (meta.imdbRating) metaBits.push(`<span class="rating">${STAR_SVG}<b>${esc(meta.imdbRating)}</b><span class="rating-scale">/10</span></span>`)
  if (meta.runtime) metaBits.push(`<span>${esc(meta.runtime)}</span>`)
  const localCert = meta.certification || meta.contentRating || meta.ageRating || meta.rated || ''
  metaBits.push(`<span class="cert ${localCert ? '' : 'is-pending'}" id="detailCert" title="Classificação indicativa">${esc(localCert ? certLabel(localCert) : 'Classificação…')}</span>`)

  const genres = (meta.genres || meta.genre || []).filter(Boolean)
  const inList = store.isInList(realType, id)
  const catalogBase = isSeries ? '#/series' : '#/movies'

  let primaryLabel = 'Assistir'
  if (isSeries && targetEp) {
    const pct = savedTarget && !savedTarget.finished && savedTarget.duration > 0 ? savedTarget.currentTime / savedTarget.duration : 0
    primaryLabel = pct > 0.02 && pct < 0.97
      ? `Continuar ${epLabel(targetEp)} · ${fmtTime(savedTarget.currentTime)}`
      : `Assistir ${epLabel(targetEp)}`
  }

  const canDownloadSeason = isSeries && isNativeOffline() && episodes.length > 0
  const trailerId = meta.trailerStreams?.[0]?.ytId || meta.trailers?.[0]?.ytId || meta.trailers?.[0]?.source || ''
  const joinList = (v) => (Array.isArray(v) ? v.filter(Boolean).join(', ') : (v || ''))
  const credits = []
  if (joinList(meta.director)) credits.push({ label: 'Direção', value: joinList(meta.director) })
  if (joinList(meta.writer)) credits.push({ label: 'Roteiro', value: joinList(meta.writer) })
  if (joinList(meta.cast)) credits.push({ label: 'Elenco', value: joinList(meta.cast).split(', ').slice(0, 8).join(', ') })
  if (joinList(meta.country)) credits.push({ label: 'País', value: joinList(meta.country) })
  if (joinList(meta.awards)) credits.push({ label: 'Prêmios', value: joinList(meta.awards) })

  const eyebrow = `${isSeries ? 'Série' : 'Filme'}${isSeries && meta.status ? ` · ${esc(statusLabel(meta.status))}` : ''}`
  const hasSimilarGenre = genres.length > 0

  viewEl.innerHTML = `<div class="detail">
    <div class="detail-backdrop">${bg ? `<img src="${esc(bg)}" alt="" onload="this.classList.add('loaded')" onerror="this.remove()">` : ''}</div>
    <div class="detail-inner">
      <a class="back-link" href="#/" id="detailBack">${icons.back} Voltar</a>
      <div class="detail-hero">
        <div class="detail-poster">
          ${poster ? `<img src="${esc(poster)}" alt="${esc(name)}" onerror="this.remove()">` : `<div class="card-fallback">${esc(name)}</div>`}
        </div>
        <div class="detail-info">
          <span class="detail-eyebrow">${eyebrow}</span>
          <h1 class="detail-title">${esc(name)}</h1>
          ${originalName && originalName !== name ? `<p class="detail-original-title">Título original: <span lang="en">${esc(originalName)}</span></p>` : ''}
          <div class="detail-meta">${metaBits.join('<span class="sep"></span>')}</div>
          ${genres.length ? `<div class="detail-genres">${genres.map((g) => `<a class="chip genre-chip" href="${catalogBase}?genre=${encodeURIComponent(g)}&sort=popular" title="Ver ${esc(ctx.genreLabel ? ctx.genreLabel(g) : g)}">${esc(ctx.genreLabel ? ctx.genreLabel(g) : g)}</a>`).join('')}</div>` : ''}
          ${meta.description ? `<p class="detail-desc">${esc(meta.description)}</p>` : ''}
          <div class="detail-actions">
            <button class="btn btn-primary btn-lg" id="detailPlay" ${isSeries && !targetEp ? 'disabled' : ''}>${icons.play} ${esc(primaryLabel)}</button>
            <button class="btn btn-glass btn-lg ${inList ? 'on' : ''}" data-fav="1" data-fav-label="Minha lista" data-fav-on="Na lista" aria-pressed="${inList}"
              data-type="${esc(realType)}" data-id="${esc(id)}" data-name="${esc(name)}"
              data-poster="${esc(meta.poster || '')}" data-background="${esc(meta.background || '')}">${inList ? icons.check : icons.plus}<span>${inList ? 'Na lista' : 'Minha lista'}</span></button>
            ${canDownloadSeason ? `<button class="btn btn-glass btn-lg" id="detailDownloadSeason" title="Escolher os episódios e baixar a temporada para assistir sem internet">${icons.download}<span>Baixar temporada</span></button>` : ''}
            ${trailerId ? `<a class="btn btn-glass btn-lg" href="https://www.youtube.com/watch?v=${encodeURIComponent(trailerId)}" target="_blank" rel="noopener noreferrer">${icons.link} Trailer</a>` : ''}
          </div>
          ${credits.length ? `<dl class="detail-credits">${credits.map((c) => `<div class="credit-item"><dt>${esc(c.label)}</dt><dd>${esc(c.value)}</dd></div>`).join('')}</dl>` : ''}
        </div>
      </div>
      <div id="episodesHost"></div>
      ${hasSimilarGenre ? `<div id="similarHost" class="similar-section">
        <div class="section-head section-head-inline">
          <div class="section-heading">
            <span class="section-eyebrow">Semelhantes</span>
            <div class="section-title-row"><h2>Conteúdos semelhantes</h2></div>
          </div>
          <div class="row-pager" data-pager aria-hidden="true"></div>
        </div>
        <div class="row-wrap"><div class="row">${skeletonRow(8)}</div></div>
      </div>` : ''}
    </div>
  </div>`

  // Classificação indicativa (ClassInd via Wikidata, atualizada em segundo plano).
  const certEl = $('#detailCert', viewEl)
  if (certEl) {
    const imdbId = /^tt\d{5,12}$/.test(String(meta.imdb_id || id)) ? String(meta.imdb_id || id) : ''
    if (imdbId && !localCert) {
      api.getCertification(imdbId).then((res) => {
        if (ctx.isStale() || !certEl.isConnected) return
        const label = certLabel(res?.certification)
        certEl.textContent = label || 'Não informada'
        certEl.classList.remove('is-pending')
        certEl.classList.toggle('is-empty', !label)
      }).catch(() => {
        if (ctx.isStale() || !certEl.isConnected) return
        certEl.textContent = 'Não informada'
        certEl.classList.remove('is-pending')
        certEl.classList.add('is-empty')
      })
    } else if (!localCert) {
      certEl.textContent = 'Não informada'
      certEl.classList.remove('is-pending')
      certEl.classList.add('is-empty')
    }
  }

  // Sinopse: mostra o texto original e troca pela tradução em pt-BR assim que ela chega.
  const descEl = $('.detail-desc', viewEl)
  if (descEl && meta.description) {
    translateTexts([meta.description]).then(([translated]) => {
      if (ctx.isStale() || !descEl.isConnected) return
      if (translated && translated !== meta.description) descEl.textContent = translated
    }).catch(() => { /* mantém o original */ })
  }

  // Voltar: usa o histórico quando possível; senão, vai para o início.
  $('#detailBack', viewEl)?.addEventListener('click', (event) => {
    if (window.history.length > 1 && document.referrer && document.referrer.startsWith(location.origin)) {
      event.preventDefault()
      window.history.back()
    }
  })

  $('#detailPlay', viewEl)?.addEventListener('click', () => {
    if (isSeries) {
      if (!targetEp) { toast('Esta série não tem episódios listados no catálogo.', 'err'); return }
      openStreamPicker({ media, episode: targetEp, season: targetEp.season })
    } else {
      openStreamPicker({ media, episode: null, season: null })
    }
  })

  // "Baixar temporada" (somente no app Android com downloads offline): abre o
  // planejador "Preparar viagem" com os episódios da temporada selecionada.
  $('#detailDownloadSeason', viewEl)?.addEventListener('click', () => {
    const seasonEps = (seasonsMap.get(selectedSeason) || []).filter((ep) => ep && ep.id)
    if (!seasonEps.length) { toast('Não há episódios para baixar nesta temporada.', 'err'); return }
    openTravelPlanner({
      media,
      episodes: seasonEps,
      season: selectedSeason > 0 ? selectedSeason : null
    })
  })

  // ---- Conteúdos semelhantes (mesmo gênero, catálogo real) ----
  const similarHost = $('#similarHost', viewEl)
  function loadSimilar () {
    if (!similarHost) return
    const info = ctx.catalogInfo ? ctx.catalogInfo(realType, 'top') : null
    if (!info || !genres.length) { similarHost.remove(); return }
    api.getCatalog(info.addon, realType, info.catalog.id, { genre: genres[0], skip: 0 }).then((data) => {
      if (ctx.isStale() || !similarHost.isConnected) return
      const metas = (data.metas || []).filter((m) => m && m.id && m.id !== id).slice(0, 18)
      if (!metas.length) { similarHost.remove(); return }
      const label = ctx.genreLabel ? ctx.genreLabel(genres[0]) : genres[0]
      similarHost.innerHTML = `<div class="section-head section-head-inline">
          <div class="section-heading">
            <span class="section-eyebrow">Semelhantes</span>
            <div class="section-title-row">
              <h2>Conteúdos semelhantes</h2>
              <span class="hint">${esc(label)}</span>
              <a class="see-all" href="${catalogBase}?genre=${encodeURIComponent(genres[0])}&sort=popular">Ver tudo ${icons.right}</a>
            </div>
          </div>
          <div class="row-pager" data-pager aria-hidden="true"></div>
        </div>
        <div class="row-wrap">
          <button class="row-arrow left" tabindex="-1" aria-label="Rolar para a esquerda">${icons.left}</button>
          <div class="row">${metas.map((m) => similarCardHtml(m, m.type === 'series' ? 'series' : 'movie')).join('')}</div>
          <button class="row-arrow right" tabindex="-1" aria-label="Rolar para a direita">${icons.right}</button>
        </div>`
      const wrap = similarHost.querySelector('.row-wrap')
      const row = wrap?.querySelector('.row')
      const scroll = (dir) => row?.scrollBy({ left: dir * row.clientWidth * 0.85, behavior: 'smooth' })
      wrap?.querySelector('.row-arrow.left')?.addEventListener('click', () => scroll(-1))
      wrap?.querySelector('.row-arrow.right')?.addEventListener('click', () => scroll(1))
      bindSimilarPager(similarHost)
    }).catch(() => {
      if (!ctx.isStale() && similarHost.isConnected) similarHost.remove()
    })
  }
  loadSimilar()

  if (!isSeries) return

  const host = $('#episodesHost', viewEl)
  if (!episodes.length) {
    host.innerHTML = '<section class="episodes"><div class="episodes-head"><div class="section-title-wrap"><h2>Episódios</h2></div></div><div class="empty">O catálogo não trouxe a lista de episódios desta série. Sem ela não é possível escolher um episódio.</div></section>'
    return
  }

  host.innerHTML = `<section class="episodes">
    <div class="episodes-head">
      <div class="section-title-wrap">
        <h2>Episódios</h2>
        <span class="hint">${episodes.length} ${episodes.length === 1 ? 'episódio' : 'episódios'} · ${seasons.filter((s) => s > 0).length} ${seasons.filter((s) => s > 0).length === 1 ? 'temporada' : 'temporadas'}</span>
      </div>
      <div class="season-tabs" id="seasonTabs"></div>
    </div>
    <div class="ep-list" id="epList"></div>
  </section>`

  const tabsEl = $('#seasonTabs', host)
  const listEl = $('#epList', host)
  let epRenderToken = 0

  function renderEpisodes () {
    const myToken = ++epRenderToken
    tabsEl.innerHTML = seasons.map((s) => `<button class="season-tab ${s === selectedSeason ? 'active' : ''}" data-season="${s}">${s === 0 ? 'Especiais' : `Temporada ${s}`}</button>`).join('')
    tabsEl.querySelectorAll('.season-tab').forEach((btn) => btn.addEventListener('click', () => {
      selectedSeason = Number(btn.dataset.season)
      renderEpisodes()
    }))

    const list = seasonsMap.get(selectedSeason) || []
    listEl.innerHTML = list.map((ep, i) => {
      const saved = store.getProgressFor(progressKey(realType, id, ep.season, ep.episode))
      const ratio = saved && saved.duration > 0 ? saved.currentTime / saved.duration : 0
      const partial = saved && !saved.finished && saved.currentTime > 15 && ratio < 0.97
      const watched = saved && saved.finished
      const sub = `${ep.title || `Episódio ${ep.episode}`}`
      const date = fmtDate(ep.released)
      const thumb = ep.thumbnail
        ? `<img loading="lazy" src="${esc(ep.thumbnail)}" alt="" onload="this.classList.add('loaded')" onerror="this.remove()">`
        : ''
      return `<button type="button" class="ep" data-ep-index="${i}" aria-label="Assistir ${esc(epLabel(ep))} ${esc(sub)}">
        <span class="ep-thumb">${thumb}<span class="ep-play-overlay">${icons.play}</span>${partial ? `<span class="ep-now"><span>${icons.play}</span></span>` : ''}</span>
        <span class="ep-info">
          <span class="ep-top">
            <span class="ep-num">${esc(epLabel(ep))}</span>
            <span class="ep-title">${esc(sub)}</span>
            ${date ? `<span class="ep-date">${esc(date)}</span>` : ''}
          </span>
          ${ep.overview ? `<span class="ep-overview">${esc(ep.overview)}</span>` : ''}
          ${partial ? `<span class="ep-progress" style="display:block"><span style="width:${Math.max(2, Math.min(98, Math.round(ratio * 100)))}%"></span></span>` : ''}
          ${watched ? '<span class="ep-watched" style="display:block">✓ Assistido</span>' : ''}
        </span>
      </button>`
    }).join('')

    listEl.querySelectorAll('.ep').forEach((btn) => btn.addEventListener('click', () => {
      const ep = list[Number(btn.dataset.epIndex)]
      if (ep) openStreamPicker({ media, episode: ep, season: ep.season })
    }))

    // Traduz as sinopses dos episódios desta temporada (em segundo plano).
    const items = [...listEl.querySelectorAll('.ep[data-ep-index]')]
      .map((btn) => ({ ep: list[Number(btn.dataset.epIndex)], el: btn.querySelector('.ep-overview') }))
      .filter((x) => x.ep && x.el && x.ep.overview)
    if (items.length) {
      translateTexts(items.map((x) => x.ep.overview)).then((trs) => {
        if (ctx.isStale() || myToken !== epRenderToken) return
        items.forEach((x, i) => {
          if (trs[i] && x.el.isConnected) x.el.textContent = trs[i]
        })
      }).catch(() => { /* mantém o original */ })
    }

    // Traduz os títulos dos episódios pelo dicionário do servidor (em segundo plano).
    const titleItems = [...listEl.querySelectorAll('.ep[data-ep-index]')]
      .map((btn) => ({ ep: list[Number(btn.dataset.epIndex)], el: btn.querySelector('.ep-title') }))
      .filter((x) => x.ep && x.el && x.ep.title)
    if (titleItems.length) {
      api.localizeTitles(titleItems.map((x) => x.ep.title)).then((res) => {
        if (ctx.isStale() || myToken !== epRenderToken) return
        const trs = Array.isArray(res?.translations) ? res.translations : []
        titleItems.forEach((x, i) => {
          const pt = String(trs[i] ?? '').trim()
          if (pt && pt !== x.ep.title && x.el.isConnected) x.el.textContent = pt
        })
      }).catch(() => { /* mantém o título original */ })
    }
  }

  renderEpisodes()
}
