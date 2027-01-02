// EmmanFlix — SPA: roteamento, início, catálogo, busca e biblioteca.

import {
  $, $$, api, backdropUrl, debounce, esc, fmtTime, icons, posterUrl, store, toast, translateTexts, yearOf
} from './api.js?v=140'
import { closePlayer, isPlayerOpen } from './player.js?v=140'
import { closePicker, openStreamPicker, isPickerOpen } from './picker.js?v=140'
import { renderDetail } from './detail.js?v=140'

const viewEl = document.getElementById('view')
const headerEl = document.getElementById('header')
const searchForm = document.getElementById('searchForm')
const searchInput = document.getElementById('searchInput')
const routeBar = document.getElementById('routeBar')
const scrollProgress = document.getElementById('scrollProgress')

let boot = null
let metaAddons = []
let renderToken = 0
let currentRoute = { name: 'home' }
let rowObserver = null
let rowMap = new Map()
let heroState = null
const HERO_MAX_SLIDES = 4
const HERO_INTERVAL = 9000

function stopHeroCarousel () {
  if (heroState && heroState.timer) clearInterval(heroState.timer)
  heroState = null
}

const GENRE_PT = {
  Action: 'Ação', Adventure: 'Aventura', Animation: 'Animação', Biography: 'Biografia', Comedy: 'Comédia',
  Crime: 'Crime', Documentary: 'Documentário', Drama: 'Drama', Family: 'Família', Fantasy: 'Fantasia',
  History: 'História', Horror: 'Terror', Mystery: 'Mistério', Romance: 'Romance', 'Sci-Fi': 'Ficção científica',
  Sport: 'Esporte', Thriller: 'Suspense', War: 'Guerra', Western: 'Faroeste', 'Reality-TV': 'Reality show',
  'Talk-Show': 'Talk show', 'Game-Show': 'Game show', Music: 'Música', Musical: 'Musical', News: 'Notícias',
  Short: 'Curta-metragem', 'Film-Noir': 'Noir', 'Sci-Fi & Fantasy': 'Ficção científica e fantasia'
}
export function genreLabel (g) { return GENRE_PT[g] || g }

function pad2 (n) { return String(n ?? 0).padStart(2, '0') }

function supports (manifest, name, type) {
  const resources = manifest.resources || []
  return resources.some((r) => {
    if (typeof r === 'string') return r === name
    if (!r || r.name !== name) return false
    if (type && Array.isArray(r.types) && r.types.length && !r.types.includes(type)) return false
    return true
  })
}

function withTimeout (promise, ms, fallback) {
  return Promise.race([
    Promise.resolve(promise).catch(() => fallback),
    new Promise((resolve) => setTimeout(() => resolve(fallback), ms))
  ])
}

// ---------------------------------------------------------------------------
// Roteamento
// ---------------------------------------------------------------------------

function parseRoute () {
  const hash = location.hash || '#/'
  const raw = hash.slice(1) || '/'
  const [pathPart, queryPart] = raw.split('?')
  let segs
  try { segs = pathPart.split('/').filter(Boolean).map(decodeURIComponent) } catch { segs = [] }
  const params = new URLSearchParams(queryPart || '')
  if (!segs.length) return { name: 'home' }
  if (segs[0] === 'movies') return { name: 'catalog', type: 'movie', genre: params.get('genre') || '', sort: params.get('sort') || '' }
  if (segs[0] === 'series') return { name: 'catalog', type: 'series', genre: params.get('genre') || '', sort: params.get('sort') || '' }
  if (segs[0] === 'releases') return { name: 'releases', year: params.get('year') || '', type: ['movie', 'series'].includes(params.get('type')) ? params.get('type') : 'all' }
  if (segs[0] === 'collections') return segs[1] ? { name: 'collection', id: segs[1] } : { name: 'collections' }
  if (segs[0] === 'library') return { name: 'library' }
  if (segs[0] === 'search') return { name: 'search', q: params.get('q') || '' }
  if (segs[0] === 'title' && (segs[1] === 'movie' || segs[1] === 'series') && segs[2]) return { name: 'detail', type: segs[1], id: segs[2] }
  return { name: 'notfound' }
}

function setActiveNav (route) {
  let active = ''
  if (route.name === 'home') active = 'home'
  else if (route.name === 'catalog') active = route.type === 'movie' ? 'movies' : 'series'
  else if (route.name === 'releases') active = 'releases'
  else if (route.name === 'collections' || route.name === 'collection') active = 'collections'
  else if (route.name === 'library') active = 'library'
  else if (route.name === 'search') active = 'search'
  $$('.nav a[data-nav], .bottom-nav a[data-nav]').forEach((a) => {
    const on = a.dataset.nav === active
    a.classList.toggle('active', on)
    if (on) a.setAttribute('aria-current', 'page')
    else a.removeAttribute('aria-current')
  })
}

function stopRowObserver () {
  if (rowObserver) { rowObserver.disconnect(); rowObserver = null }
  rowMap = new Map()
}

let routeRendering = false

function pulseRouteIn () {
  viewEl.classList.remove('route-in')
  void viewEl.offsetWidth
  viewEl.classList.add('route-in')
}

async function renderRoute ({ keepScroll = false } = {}) {
  const token = ++renderToken
  stopHeroCarousel()
  stopRowObserver()
  routeRendering = true
  routeBar?.classList.add('active')
  try {
    if (isPlayerOpen()) closePlayer()
    if (isPickerOpen()) closePicker()
    const route = parseRoute()
    currentRoute = route
    setActiveNav(route)
    // A busca do topo reflete apenas a rota de busca; ao navegar para outras telas
    // o campo é limpo para não deixar o termo antigo visível no cabeçalho.
    if (route.name === 'search') searchInput.value = route.q
    else if (searchInput.value) searchInput.value = ''
    const scrollY = window.scrollY
    if (!keepScroll) window.scrollTo(0, 0)
    if (!keepScroll) pulseRouteIn()
    if (route.name === 'home') await renderHome(token)
    else if (route.name === 'catalog') await renderCatalog(token, route)
    else if (route.name === 'releases') await renderReleases(token, route)
    else if (route.name === 'collections') await renderCollections(token)
    else if (route.name === 'collection') await renderCollection(token, route)
    else if (route.name === 'search') await renderSearch(token, route.q)
    else if (route.name === 'library') await renderLibrary(token)
    else if (route.name === 'detail') {
      await renderDetail(viewEl, route, { isStale: () => token !== renderToken, refresh: () => renderRoute({ keepScroll: true }), genreLabel, catalogInfo: (type, id) => catalogFor(type, id) })
    } else renderNotFound()
    if (token !== renderToken) return
    if (keepScroll) window.scrollTo(0, scrollY)
  } catch (err) {
    if (token === renderToken) renderError(err)
  } finally {
    if (token === renderToken) {
      routeRendering = false
      routeBar?.classList.remove('active')
    }
  }
}

// ---------------------------------------------------------------------------
// Cartões e fileiras
// ---------------------------------------------------------------------------

function favButtonHtml (type, meta) {
  const on = store.isInList(type, meta.id)
  const name = meta.name || meta.title || ''
  return `<button class="card-fav ${on ? 'on' : ''}" data-fav="1" aria-pressed="${on}" aria-label="${on ? 'Remover da Minha Lista' : 'Adicionar à Minha Lista'}" title="${on ? 'Remover da Minha Lista' : 'Minha Lista'}"
    data-type="${esc(type)}" data-id="${esc(meta.id)}" data-name="${esc(name)}"
    data-poster="${esc(meta.poster || '')}" data-background="${esc(meta.background || '')}">${on ? icons.check : icons.plus}</button>`
}

function cardHtml (meta, type, { fav = true, sub = '', rank = 0 } = {}) {
  const name = meta.name || ''
  const poster = posterUrl(meta.poster, 'medium')
  return `<div class="card${rank ? ' card-ranked' : ''}" tabindex="0" role="link" aria-label="${esc(name)}" data-href="#/title/${type}/${encodeURIComponent(meta.id)}">
    ${rank ? `<span class="card-rank" aria-hidden="true">${rank}</span>` : ''}
    <div class="card-poster">
      <div class="card-fallback">${esc(name)}</div>
      ${poster ? `<img loading="lazy" decoding="async" src="${esc(poster)}" alt="" onload="this.classList.add('loaded')" onerror="this.remove()">` : ''}
      ${meta.imdbRating ? `<span class="card-rate">${icons.star}${esc(meta.imdbRating)}</span>` : ''}
      ${fav ? favButtonHtml(type, meta) : ''}
      <span class="card-play-hint">${icons.play}</span>
    </div>
    <div class="card-title">${esc(name)}</div>
    ${sub ? `<div class="card-sub">${esc(sub)}</div>` : ''}
  </div>`
}

function releaseDate (meta) {
  const raw = meta?.released || ''
  if (!raw) return null
  const t = Date.parse(raw)
  return Number.isFinite(t) ? new Date(t) : null
}
function fmtReleaseDay (date) {
  return `${String(date.getUTCDate()).padStart(2, '0')}/${String(date.getUTCMonth() + 1).padStart(2, '0')}/${date.getUTCFullYear()}`
}
// Ano de estreia da obra (releaseInfo, ex.: "2025–" → "2025"); ignora "released",
// que em séries antigas pode ser a data de um episódio mais recente.
function startYearOf (meta) {
  const raw = meta?.releaseInfo || meta?.year || ''
  const m = /\b(19|20)\d{2}\b/.exec(String(raw))
  return m ? m[0] : ''
}

function skeletonCards (count = 8) {
  return Array.from({ length: count }, () => `<div class="sk-card"><div class="sk-poster sk-block"></div><div class="sk-line sk-block"></div><div class="sk-line sk-block" style="width:62%"></div></div>`).join('')
}

function continueCardHtml (entry) {
  const pct = Math.max(2, Math.min(98, Math.round((entry.currentTime / entry.duration) * 100)))
  const still = backdropUrl(entry.background, 'large') || posterUrl(entry.poster, 'medium')
  const hasEpisode = entry.type === 'series' && entry.season !== null && entry.season !== undefined
  const sub = hasEpisode
    ? `T${pad2(entry.season)} E${pad2(entry.episode)} · ${fmtTime(entry.currentTime)}`
    : `${fmtTime(entry.currentTime)} assistidos`
  return `<div class="card card-continue" tabindex="0" role="button" aria-label="Continuar ${esc(entry.name)}"
      data-continue="1" data-type="${esc(entry.type)}" data-id="${esc(entry.id)}" data-name="${esc(entry.name)}"
      data-poster="${esc(entry.poster || '')}" data-background="${esc(entry.background || '')}"
      data-season="${entry.season ?? ''}" data-episode="${entry.episode ?? ''}" data-episode-id="${esc(entry.episodeId || '')}"
      data-episode-title="${esc(entry.episodeTitle || '')}">
    <div class="card-poster">
      <div class="card-fallback">${esc(entry.name)}</div>
      ${still ? `<img loading="lazy" decoding="async" src="${esc(still)}" alt="" onload="this.classList.add('loaded')" onerror="this.remove()">` : ''}
      <span class="card-play-hint">${icons.play}</span>
      ${hasEpisode ? `<span class="card-ep">T${pad2(entry.season)} · E${pad2(entry.episode)}</span>` : ''}
      <div class="card-progress"><span style="width:${pct}%"></span></div>
    </div>
    <div class="card-title">${esc(entry.name)}</div>
    <div class="card-sub">${esc(sub)}</div>
  </div>`
}

const SECTION_EYEBROWS = {
  trending: 'Destaques',
  new: 'Recém-chegados',
  'movies-popular': 'Cinema',
  'series-popular': 'Maratonas',
  'top-rated': 'Aclamados',
  recommended: 'Escolhidos para você',
  'continue-section': 'Retome de onde parou'
}

function bindRowPager (wrap) {
  const row = wrap.querySelector('.row')
  const pager = wrap.closest('.section')?.querySelector('[data-pager]')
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
  if (!wrap.dataset.pagerBound) {
    wrap.dataset.pagerBound = '1'
    let raf = 0
    row.addEventListener('scroll', () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(render)
    }, { passive: true })
    window.addEventListener('resize', () => {
      clearTimeout(wrap._pagerTimer)
      wrap._pagerTimer = setTimeout(render, 150)
    })
  }
  render()
}

function attachRowArrows (root) {
  $$('.row-wrap', root).forEach((wrap) => {
    const row = wrap.querySelector('.row')
    if (!wrap.dataset.arrowsBound) {
      wrap.dataset.arrowsBound = '1'
      const left = wrap.querySelector('.row-arrow.left')
      const right = wrap.querySelector('.row-arrow.right')
      const scroll = (dir) => row?.scrollBy({ left: dir * row.clientWidth * 0.85, behavior: 'smooth' })
      left?.addEventListener('click', () => scroll(-1))
      right?.addEventListener('click', () => scroll(1))
    }
    bindRowPager(wrap)
  })
}

function rowShell (row) {
  const eyebrow = SECTION_EYEBROWS[row.key] || 'EmmanFlix'
  return `<section class="section" data-row-key="${esc(row.key)}">
    <div class="section-head">
      <div class="section-heading">
        <span class="section-eyebrow">${esc(eyebrow)}</span>
        <div class="section-title-row">
          <h2>${esc(row.title)}</h2>
          ${row.seeAll ? `<a class="see-all" href="${esc(row.seeAll)}">Ver tudo ${icons.right}</a>` : ''}
        </div>
      </div>
      <div class="row-pager" data-pager aria-hidden="true"></div>
    </div>
    <div class="row-wrap">
      <button class="row-arrow left" tabindex="-1" aria-label="Rolar para a esquerda">${icons.left}</button>
      <div class="row" data-row-body>${skeletonCards(8)}</div>
      <button class="row-arrow right" tabindex="-1" aria-label="Rolar para a direita">${icons.right}</button>
    </div>
  </section>`
}

function continueSectionHtml (list) {
  return `<section class="section" id="continue-section">
    <div class="section-head">
      <div class="section-heading">
        <span class="section-eyebrow">Retome de onde parou</span>
        <div class="section-title-row">
          <h2>Continuar assistindo</h2>
          <span class="hint">${list.length} ${list.length === 1 ? 'título' : 'títulos'}</span>
        </div>
      </div>
      <div class="row-pager" data-pager aria-hidden="true"></div>
    </div>
    <div class="row-wrap">
      <button class="row-arrow left" tabindex="-1" aria-label="Rolar para a esquerda">${icons.left}</button>
      <div class="row">${list.map(continueCardHtml).join('')}</div>
      <button class="row-arrow right" tabindex="-1" aria-label="Rolar para a direita">${icons.right}</button>
    </div>
  </section>`
}

// ---------------------------------------------------------------------------
// Catálogos (consulta aos addons de metadados)
// ---------------------------------------------------------------------------

function catalogFor (type, catalogId, extraName) {
  for (const addon of metaAddons) {
    for (const c of addon.manifest.catalogs || []) {
      if (c.type !== type || c.id !== catalogId) continue
      if (extraName) {
        const supported = c.extraSupported || (c.extra || []).map((e) => e.name)
        if (!supported.includes(extraName)) continue
      }
      return { addon: addon.base, catalog: c }
    }
  }
  return null
}

function filterOptionsFor (info) {
  if (!info) return []
  const extra = info.catalog.extra || []
  const opts = extra.find((e) => e.name === 'genre')?.options
  if (Array.isArray(opts) && opts.length) return opts
  return Array.isArray(info.catalog.genres) ? info.catalog.genres : []
}

function rowSource (info, type, extra = {}) {
  if (!info) return null
  return { addon: info.addon, type, catalogId: info.catalog.id, extra }
}

function buildHomeRows (heroMeta, recRow) {
  const topMovie = catalogFor('movie', 'top')
  const topSeries = catalogFor('series', 'top')
  const yearMovie = catalogFor('movie', 'year')
  const yearSeries = catalogFor('series', 'year')
  const rateMovie = catalogFor('movie', 'imdbRating')
  const rateSeries = catalogFor('series', 'imdbRating')
  const rows = []
  const add = (row) => {
    if (row.sources.length) rows.push(row)
  }

  add({
    key: 'trending',
    title: 'Em alta',
    hint: 'Filmes e séries em destaque',
    sources: [rowSource(topMovie, 'movie'), rowSource(topSeries, 'series')].filter(Boolean)
  })
  add({
    key: 'new',
    title: 'Lançamentos',
    hint: 'Novidades recentes',
    sources: [rowSource(yearMovie, 'movie'), rowSource(yearSeries, 'series')].filter(Boolean),
    sortBy: 'release',
    seeAll: '#/releases'
  })
  add({
    key: 'movies-popular',
    title: 'Filmes populares',
    sources: [rowSource(topMovie, 'movie')].filter(Boolean),
    seeAll: '#/movies?sort=popular'
  })
  add({
    key: 'series-popular',
    title: 'Séries populares',
    sources: [rowSource(topSeries, 'series')].filter(Boolean),
    seeAll: '#/series?sort=popular'
  })
  add({
    key: 'top-rated',
    title: 'Mais bem avaliados',
    hint: 'Notas IMDb',
    sources: [rowSource(rateMovie, 'movie'), rowSource(rateSeries, 'series')].filter(Boolean),
    sortBy: 'rating',
    seeAll: '#/movies?sort=rating'
  })
  if (recRow) add(recRow)
  return rows
}

async function buildRecommendedRow (token, heroMeta) {
  const saved = store.getList()
  const cont = store.continueWatching()
  const signals = [...cont, ...saved]
  let genre = ''
  let type = 'movie'
  let basis = ''
  if (signals.length) {
    const first = signals[0]
    const data = await withTimeout(api.getMeta(first.type, first.id), 3500, null)
    if (token !== renderToken) return null
    const full = data?.meta
    const gs = (full?.genres || full?.genre || []).filter(Boolean)
    if (gs.length) {
      genre = gs[0]
      type = first.type === 'series' ? 'series' : 'movie'
      basis = first.name || full?.name || ''
    }
  }
  if (!genre && heroMeta) {
    const gs = (heroMeta.genres || heroMeta.genre || []).filter(Boolean)
    if (gs.length) {
      genre = gs[0]
      type = 'movie'
      basis = heroMeta.name || ''
    }
  }
  if (!genre) return null
  const info = catalogFor(type, 'top')
  if (!info) return null
  const exclude = new Set([
    ...cont.map((e) => `${e.type}:${e.id}`),
    ...saved.map((e) => `${e.type}:${e.id}`)
  ])
  if (heroMeta) exclude.add(`movie:${heroMeta.id}`)
  return {
    key: 'recommended',
    title: 'Recomendados',
    hint: basis ? `Baseado em ${basis}` : genreLabel(genre),
    seeAll: `#/${type === 'series' ? 'series' : 'movies'}?genre=${encodeURIComponent(genre)}&sort=popular`,
    sources: [{ addon: info.addon, type, catalogId: info.catalog.id, extra: { genre } }],
    exclude
  }
}

async function fetchRowMetas (row) {
  const results = await Promise.allSettled(row.sources.map(async (src) => {
    const data = await api.getCatalog(src.addon, src.type, src.catalogId, { ...(src.extra || {}), skip: 0 })
    const metas = (data.metas || [])
      .filter((m) => m && m.id)
      .map((m) => ({ ...m, type: m.type === 'series' || m.type === 'movie' ? m.type : src.type }))
    return metas
  }))
  const lists = results.filter((r) => r.status === 'fulfilled').map((r) => r.value).filter((l) => l.length)
  if (!lists.length && results.every((r) => r.status === 'rejected')) {
    throw results[0].reason || new Error('Falha ao carregar a fileira')
  }
  const seen = new Set()
  const exclude = row.exclude || new Set()
  const out = []
  const push = (m) => {
    if (!m || !m.id) return
    const k = `${m.type}:${m.id}`
    if (seen.has(k) || exclude.has(k)) return
    seen.add(k)
    out.push(m)
  }
  if (row.sortBy === 'rating') {
    lists.flat().sort((a, b) => (Number(b.imdbRating) || 0) - (Number(a.imdbRating) || 0)).forEach(push)
  } else if (row.sortBy === 'release') {
    // Lançamentos: primeiro os já estreados, do mais recente para o mais antigo;
    // depois os que ainda não têm data confirmada (sem datas futuras no topo).
    const now = Date.now()
    const dated = []
    const undated = []
    for (const m of lists.flat()) {
      const d = releaseDate(m)
      if (d) {
        if (d.getTime() <= now) dated.push(m)
      } else undated.push(m)
    }
    dated.sort((a, b) => releaseDate(b).getTime() - releaseDate(a).getTime()).forEach(push)
    undated.sort((a, b) => (Number(b.imdbRating) || 0) - (Number(a.imdbRating) || 0)).forEach(push)
  } else if (lists.length === 1) {
    lists[0].forEach(push)
  } else {
    const max = Math.max(...lists.map((l) => l.length))
    for (let i = 0; i < max; i++) {
      for (const list of lists) if (list[i]) push(list[i])
    }
  }
  return out.slice(0, 22)
}

async function loadRowInto (section, row, token) {
  const body = section.querySelector('[data-row-body]')
  if (!body) return
  try {
    const metas = await fetchRowMetas(row)
    if (token !== renderToken) return
    if (!metas.length) {
      body.innerHTML = '<div class="row-msg">Nenhum título disponível nesta fileira agora.</div>'
      return
    }
    body.innerHTML = metas.map((m, i) => cardHtml(m, m.type || 'movie', { rank: row.key === 'trending' ? i + 1 : 0 })).join('')
    body.classList.add('loaded')
    const wrap = body.closest('.row-wrap')
    if (wrap) bindRowPager(wrap)
  } catch (err) {
    if (token !== renderToken) return
    body.innerHTML = `<div class="row-msg">Não foi possível carregar esta fileira: ${esc(err.message || 'erro desconhecido')}</div>`
  }
}

function ensureRowObserver (token) {
  if (rowObserver) return rowObserver
  rowObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue
      rowObserver?.unobserve(entry.target)
      const section = entry.target
      if (section.dataset.loaded) continue
      section.dataset.loaded = '1'
      const row = rowMap.get(section.dataset.rowKey)
      if (row) loadRowInto(section, row, token)
    }
  }, { rootMargin: '480px 0px' })
  return rowObserver
}

function observeRowSections (root, rows, token) {
  rows.forEach((r) => rowMap.set(r.key, r))
  const sections = $$('.section[data-row-key]', root)
  const loadAll = () => sections.forEach((section) => {
    if (section.dataset.loaded) return
    section.dataset.loaded = '1'
    const row = rowMap.get(section.dataset.rowKey)
    if (row) loadRowInto(section, row, token)
  })
  if (!('IntersectionObserver' in window)) { loadAll(); return }
  const observer = ensureRowObserver(token)
  sections.forEach((s) => observer.observe(s))
}

// ---------------------------------------------------------------------------
// Início
// ---------------------------------------------------------------------------

const STAR_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2Z"/></svg>'

function skeletonHeroHtml () {
  return `<div class="hero-skeleton">
    <div class="sk-line sk-block" style="width:120px;height:14px"></div>
    <div class="sk-line sk-block" style="width:min(430px,72vw);height:58px;margin-top:18px"></div>
    <div class="sk-line sk-block" style="width:220px;height:16px;margin-top:20px"></div>
    <div class="sk-line sk-block" style="width:min(520px,86vw);height:14px;margin-top:22px"></div>
    <div class="sk-line sk-block" style="width:min(460px,80vw);height:14px;margin-top:10px"></div>
    <div class="sk-line sk-block" style="width:340px;height:48px;margin-top:28px;border-radius:12px"></div>
  </div>
  <p class="hero-loading-text">Carregando destaque…</p>`
}

function heroSlideHtml (meta, index) {
  const name = meta.name || ''
  const bg = backdropUrl(meta.background, 'large')
  const year = yearOf(meta)
  const genres = (meta.genres || meta.genre || []).slice(0, 3).map(genreLabel)
  const bits = ['<span class="hero-chip">Filme</span>']
  if (year) bits.push(`<span>${esc(year)}</span>`)
  if (meta.imdbRating) bits.push(`<span class="rating">${STAR_SVG}<b>${esc(meta.imdbRating)}</b></span>`)
  if (meta.runtime) bits.push(`<span>${esc(meta.runtime)}</span>`)
  if (genres.length) bits.push(`<span class="hero-genres">${esc(genres.join(' · '))}</span>`)
  const metaLine = bits.join('')
  const inList = store.isInList('movie', meta.id)
  const active = index === 0
  const titleTag = active ? 'h1' : 'h2'
  return `<div class="hero-slide${active ? ' active' : ''}" data-hero-slide="${index}" aria-hidden="${active ? 'false' : 'true'}">
    ${bg ? `<div class="hero-bg" style="background-image:url('${esc(bg)}')"></div>` : ''}
    <div class="hero-vignette" aria-hidden="true"></div>
    <div class="hero-content">
      <div class="hero-meta">${metaLine}</div>
      <${titleTag} class="hero-title">${esc(name)}</${titleTag}>
      ${meta.description ? `<p class="hero-desc">${esc(meta.description)}</p>` : ''}
      <div class="hero-actions">
        <button type="button" class="btn btn-primary btn-lg" data-hero-play>${icons.play} Assistir agora</button>
        <a class="btn btn-glass btn-lg" href="#/title/movie/${encodeURIComponent(meta.id)}">${icons.info} Mais informações</a>
        <button type="button" class="btn btn-glass btn-lg btn-icon btn-fav ${inList ? 'on' : ''}" data-fav="1" data-fav-icon="1" data-fav-label="Minha lista" data-fav-on="Na lista" aria-pressed="${inList}" aria-label="${inList ? 'Remover da Minha Lista' : 'Adicionar à Minha Lista'}" title="${inList ? 'Remover da Minha Lista' : 'Minha lista'}"
          data-type="movie" data-id="${esc(meta.id)}" data-name="${esc(name)}"
          data-poster="${esc(meta.poster || '')}" data-background="${esc(meta.background || '')}">${inList ? icons.check : icons.plus}</button>
      </div>
    </div>
  </div>`
}

function heroHtml (metas) {
  const rail = metas.length > 1
    ? `<div class="hero-rail">
        <div class="hero-rail-left">
          <span class="hero-counter" aria-hidden="true"><b data-hero-current>01</b><span>/</span>${pad2(metas.length)}</span>
          <div class="hero-dots" role="tablist" aria-label="Destaques">
            ${metas.map((m, i) => `<button type="button" class="hero-dot${i === 0 ? ' active' : ''}" data-hero-go="${i}" role="tab" aria-selected="${i === 0}" aria-label="Destaque ${i + 1}: ${esc(m.name || '')}" title="${esc(m.name || '')}"><span class="hero-dot-fill"></span></button>`).join('')}
          </div>
        </div>
        <div class="hero-arrows">
          <button type="button" class="hero-arrow" data-hero-prev aria-label="Destaque anterior">${icons.left}</button>
          <button type="button" class="hero-arrow" data-hero-next aria-label="Próximo destaque">${icons.right}</button>
        </div>
      </div>`
    : ''
  return `<div class="hero-slides">${metas.map(heroSlideHtml).join('')}</div>${rail}`
}

function initHeroCarousel (heroEl, metas, token) {
  if (!metas.length) return
  let current = 0
  let elapsed = 0
  let paused = false
  const slides = $$('[data-hero-slide]', heroEl)
  const dots = $$('[data-hero-go]', heroEl)
  const counter = $('[data-hero-current]', heroEl)
  const reduceMotion = Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)

  const paintFill = () => {
    const pct = reduceMotion ? 0 : Math.min(100, (elapsed / HERO_INTERVAL) * 100)
    dots.forEach((dot, i) => {
      const fill = dot.querySelector('.hero-dot-fill')
      if (fill) fill.style.width = (i === current ? pct : 0) + '%'
    })
  }

  const show = (index) => {
    const next = ((index % metas.length) + metas.length) % metas.length
    current = next
    elapsed = 0
    slides.forEach((slide, i) => {
      const on = i === current
      slide.classList.toggle('active', on)
      slide.setAttribute('aria-hidden', String(!on))
    })
    dots.forEach((dot, i) => {
      const on = i === current
      dot.classList.toggle('active', on)
      dot.setAttribute('aria-selected', String(on))
    })
    if (counter) counter.textContent = pad2(current + 1)
    paintFill()
  }

  heroEl.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null
    if (!target) return
    const play = target.closest('[data-hero-play]')
    if (play) {
      const slide = play.closest('[data-hero-slide]')
      const meta = metas[Number(slide?.dataset.heroSlide)] || metas[0]
      if (!meta) return
      openStreamPicker({
        media: {
          type: 'movie',
          id: meta.id,
          name: meta.name,
          poster: meta.poster || '',
          background: meta.background || '',
          meta
        }
      })
      return
    }
    const go = target.closest('[data-hero-go]')
    if (go) { show(Number(go.dataset.heroGo)); return }
    if (target.closest('[data-hero-prev]')) show(current - 1)
    else if (target.closest('[data-hero-next]')) show(current + 1)
  })

  let timer = 0
  if (metas.length > 1) {
    if (!reduceMotion) {
      timer = setInterval(() => {
        if (paused || document.hidden || isPickerOpen() || isPlayerOpen()) return
        elapsed += 100
        if (elapsed >= HERO_INTERVAL) show(current + 1)
        else paintFill()
      }, 100)
    }
    heroEl.addEventListener('mouseenter', () => { paused = true })
    heroEl.addEventListener('mouseleave', () => { paused = false })
    heroEl.addEventListener('focusin', () => { paused = true })
    heroEl.addEventListener('focusout', (event) => {
      if (!(event.relatedTarget instanceof Node) || !heroEl.contains(event.relatedTarget)) paused = false
    })
  }
  heroState = { timer }
  paintFill()

  // Tradução das sinopses em segundo plano, sem atrasar o destaque.
  const descs = metas.map((m) => m.description || '')
  if (descs.some((d) => d.trim())) {
    translateTexts(descs).then((translated) => {
      if (token !== renderToken) return
      slides.forEach((slide, i) => {
        const el = slide.querySelector('.hero-desc')
        const val = translated[i]
        if (el && val && val !== descs[i]) el.textContent = val
      })
    }).catch(() => { /* mantém o original */ })
  }
}

function fallbackHeroHtml (message) {
  return `<div class="hero-slides"><div class="hero-slide hero-slide-static active">
    <div class="hero-vignette" aria-hidden="true"></div>
    <div class="hero-content">
      <div class="hero-meta"><span class="hero-chip">EmmanFlix</span></div>
      <h1 class="hero-title">Filmes e séries,<br>sem interrupções.</h1>
      <p class="hero-desc">${esc(message || 'Escolha um título no catálogo abaixo para começar.')}</p>
      <div class="hero-actions">
        <a class="btn btn-primary btn-lg" href="#/movies">${icons.film} Explorar filmes</a>
        <a class="btn btn-glass btn-lg" href="#/series">Explorar séries</a>
      </div>
    </div>
  </div></div>`
}

async function renderHome (token) {
  document.title = 'EmmanFlix — filmes e séries em streaming'
  stopHeroCarousel()
  viewEl.innerHTML = `
    <section class="hero hero-loading" id="hero">${skeletonHeroHtml()}</section>
    <div class="sections" id="sections"></div>`
  const heroEl = $('#hero', viewEl)
  const sections = $('#sections', viewEl)

  const topInfo = catalogFor('movie', 'top')
  let heroMeta = null
  let heroMetas = []
  if (topInfo) {
    try {
      const data = await withTimeout(api.getCatalog(topInfo.addon, 'movie', topInfo.catalog.id, { skip: 0 }), 9000, null)
      if (token !== renderToken) return
      const metas = (data?.metas || []).filter((m) => m && m.id)
      const candidate = metas.find((m) => m.background && m.description) || metas.find((m) => m.background) || metas[0]
      if (candidate) {
        const full = await withTimeout(api.getMeta('movie', candidate.id).catch(() => null), 4000, null)
        if (token !== renderToken) return
        heroMeta = { ...candidate, ...(full?.meta || {}), type: 'movie' }
        // Destaques extras do carrossel: usa os metadados do catálogo (já ricos)
        // para não atrasar a arte inicial com novas chamadas de meta.
        const extras = metas
          .filter((m) => m.id !== candidate.id && m.background && m.description)
          .slice(0, HERO_MAX_SLIDES - 1)
          .map((m) => ({ ...m, type: 'movie' }))
        heroMetas = [heroMeta, ...extras]
      }
    } catch { /* hero cai no fallback abaixo */ }
  }

  if (heroMeta) {
    heroEl.classList.remove('hero-loading')
    heroEl.classList.add('hero-ready')
    heroEl.innerHTML = heroHtml(heroMetas)
    initHeroCarousel(heroEl, heroMetas, token)
  } else {
    heroEl.classList.remove('hero-loading')
    heroEl.classList.add('hero-ready')
    heroEl.innerHTML = fallbackHeroHtml('Não foi possível carregar o destaque agora, mas o catálogo continua disponível abaixo.')
  }

  const rows = buildHomeRows(heroMeta, null)
  const continueList = store.continueWatching()
  const html = []
  // "Continuar assistindo" sempre em primeiro, antes de todas as fileiras.
  if (continueList.length) html.push(continueSectionHtml(continueList))
  html.push(rows.map(rowShell).join(''))
  if (!rows.length) {
    html.push(`<div class="empty-state">
      <span class="empty-icon">${icons.film}</span>
      <h3>Nenhum catálogo disponível</h3>
      <p>Verifique os addons configurados em <code>config.json</code> e reinicie o servidor.</p>
    </div>`)
  }
  sections.innerHTML = html.join('')
  attachRowArrows(sections)
  observeRowSections(sections, rows, token)

  // Fileira "Recomendados": depende dos gostos salvos (ou do destaque atual).
  buildRecommendedRow(token, heroMeta).then((recRow) => {
    if (token !== renderToken || !recRow) return
    const holder = document.createElement('div')
    holder.innerHTML = rowShell(recRow)
    const section = holder.firstElementChild
    if (!section) return
    // "Continuar assistindo" fica sempre em primeiro; recomendados vão para o fim.
    sections.appendChild(section)
    attachRowArrows(sections)
    rowMap.set(recRow.key, recRow)
    if ('IntersectionObserver' in window) ensureRowObserver(token).observe(section)
    else {
      section.dataset.loaded = '1'
      loadRowInto(section, recRow, token)
    }
  }).catch(() => { /* sem recomendações agora */ })
}

// ---------------------------------------------------------------------------
// Catálogo (Filmes / Séries)
// ---------------------------------------------------------------------------

const SORT_DEFS = [
  { id: 'popular', label: 'Populares', catalogId: 'top', filterLabel: 'Gênero' },
  { id: 'release', label: 'Lançamentos', catalogId: 'year', filterLabel: 'Ano' },
  { id: 'rating', label: 'Mais bem avaliados', catalogId: 'imdbRating', filterLabel: 'Gênero' }
]

function emptyStateHtml ({ icon = '', title, text = '', action = '' }) {
  return `<div class="empty-state">
    ${icon ? `<span class="empty-icon">${icon}</span>` : ''}
    <h3>${esc(title)}</h3>
    ${text ? `<p>${text}</p>` : ''}
    ${action}
  </div>`
}

async function renderCatalog (token, route) {
  const type = route.type
  const isMovie = type === 'movie'
  const label = isMovie ? 'Filmes' : 'Séries'
  const baseHash = isMovie ? '#/movies' : '#/series'
  document.title = `${label} — EmmanFlix`

  const availableSorts = SORT_DEFS.filter((d) => catalogFor(type, d.catalogId))
  if (!availableSorts.length) {
    viewEl.innerHTML = `<div class="page">${emptyStateHtml({ icon: icons.film, title: 'Catálogo indisponível', text: `Nenhum addon de catálogo disponível para ${esc(label.toLowerCase())}.` })}</div>`
    return
  }
  const initialDef = availableSorts.find((d) => d.id === route.sort) || availableSorts[0]
  const initialFilters = filterOptionsFor(catalogFor(type, initialDef.catalogId))
  const state = {
    sort: initialDef.id,
    filter: initialFilters.includes(route.genre) ? route.genre : '',
    items: [],
    loading: false,
    done: false
  }

  // "Continuar assistindo" no topo de Filmes/Séries (só o que é do tipo da tela).
  const catalogContinue = store.continueWatching().filter((e) => e.type === type)
  const catalogContinueHtml = catalogContinue.length
    ? `<div class="catalog-continue">${continueSectionHtml(catalogContinue)}</div>`
    : ''

  viewEl.innerHTML = `<div class="page catalog-page">
    <header class="page-head">
      <span class="eyebrow">Catálogo EmmanFlix</span>
      <h1 class="page-title">${label}</h1>
      <p class="page-sub" id="catalogSub">Escolha uma ordenação e refine por filtro.</p>
    </header>
    ${catalogContinueHtml}
    <div class="catalog-toolbar">
      <div class="toolbar-row">
        <span class="toolbar-label">Ordenar por</span>
        <div class="tabs" id="sortTabs" role="tablist" aria-label="Ordenação"></div>
      </div>
      <div class="toolbar-row">
        <span class="toolbar-label" id="filterLabel">Gênero</span>
        <div class="tabs filter-tabs" id="genreTabs"></div>
      </div>
    </div>
    <div class="grid" id="catalogGrid">${skeletonCards(12)}</div>
    <div class="load-more" id="loadMoreWrap"></div>
  </div>`

  const subEl = $('#catalogSub', viewEl)
  const sortTabs = $('#sortTabs', viewEl)
  const filterLabel = $('#filterLabel', viewEl)
  const filterTabs = $('#genreTabs', viewEl)
  const gridEl = $('#catalogGrid', viewEl)
  const moreEl = $('#loadMoreWrap', viewEl)
  const contWrap = $('.catalog-continue', viewEl)
  if (contWrap) attachRowArrows(contWrap)

  function currentDef () { return SORT_DEFS.find((d) => d.id === state.sort) || SORT_DEFS[0] }

  function syncHash () {
    const params = new URLSearchParams()
    if (state.sort && state.sort !== 'popular') params.set('sort', state.sort)
    if (state.filter) params.set('genre', state.filter)
    const qs = params.toString()
    try { history.replaceState(null, '', qs ? `${baseHash}?${qs}` : baseHash) } catch { /* ignora */ }
  }

  function renderSortTabs () {
    sortTabs.innerHTML = availableSorts.map((d) => `<button class="tab ${state.sort === d.id ? 'active' : ''}" data-sort="${d.id}" role="tab" aria-selected="${state.sort === d.id}">${esc(d.label)}</button>`).join('')
    sortTabs.querySelectorAll('[data-sort]').forEach((btn) => btn.addEventListener('click', () => {
      if (state.sort === btn.dataset.sort) return
      state.sort = btn.dataset.sort
      state.filter = ''
      renderSortTabs()
      renderFilterTabs()
      syncHash()
      loadPage(true)
    }))
  }

  function renderFilterTabs () {
    const def = currentDef()
    const info = catalogFor(type, def.catalogId)
    const options = filterOptionsFor(info)
    if (state.filter && !options.includes(state.filter)) state.filter = ''
    filterLabel.textContent = def.filterLabel
    const chips = [{ value: '', label: 'Todos' }, ...options.map((o) => ({ value: o, label: def.id === 'release' ? o : genreLabel(o) }))]
    filterTabs.innerHTML = chips.map((c) => `<button class="tab tab-sm ${state.filter === c.value ? 'active' : ''}" data-filter="${esc(c.value)}">${esc(c.label)}</button>`).join('')
    filterTabs.querySelectorAll('[data-filter]').forEach((btn) => btn.addEventListener('click', () => {
      if (state.filter === btn.dataset.filter) return
      state.filter = btn.dataset.filter
      renderFilterTabs()
      syncHash()
      loadPage(true)
    }))
  }

  function updateSub () {
    const def = currentDef()
    const filterText = state.filter ? ` · ${def.filterLabel.toLowerCase()}: ${def.id === 'release' ? state.filter : genreLabel(state.filter)}` : ''
    if (!state.items.length) subEl.textContent = `${label} · ${def.label}${filterText}`
    else subEl.textContent = `${state.items.length} ${state.items.length === 1 ? 'título' : 'títulos'} · ${def.label}${filterText}`
  }

  function renderMore () {
    if (!state.items.length) { moreEl.innerHTML = ''; return }
    if (state.done) {
      moreEl.innerHTML = `<span class="end-note">Você chegou ao fim · ${state.items.length} ${state.items.length === 1 ? 'título' : 'títulos'}</span>`
      return
    }
    moreEl.innerHTML = `<button class="btn btn-glass" id="loadMoreBtn">${state.loading ? '<span class="spinner sm"></span> Carregando…' : 'Carregar mais'}</button>`
    const btn = $('#loadMoreBtn', moreEl)
    if (btn) {
      btn.disabled = state.loading
      btn.addEventListener('click', () => loadPage(false))
    }
  }

  function renderGrid (append = false) {
    if (!state.items.length) {
      gridEl.innerHTML = `<div style="grid-column:1/-1">${emptyStateHtml({
        icon: icons.film,
        title: 'Nenhum título encontrado',
        text: 'Não há resultados para essa combinação de filtro e ordenação. Tente outro filtro.',
        action: '<button class="btn btn-glass btn-sm" id="clearFilterBtn">Limpar filtros</button>'
      })}</div>`
      const clearBtn = $('#clearFilterBtn', gridEl)
      if (clearBtn) {
        clearBtn.addEventListener('click', () => {
          state.filter = ''
          renderFilterTabs()
          syncHash()
          loadPage(true)
        })
      }
      return
    }
    const html = state.items.map((m) => cardHtml(m, m.type === 'series' ? 'series' : 'movie')).join('')
    if (append) gridEl.insertAdjacentHTML('beforeend', html)
    else gridEl.innerHTML = html
  }

  async function loadPage (reset) {
    if (state.loading) return
    const def = currentDef()
    const info = catalogFor(type, def.catalogId)
    if (!info) {
      gridEl.innerHTML = `<div style="grid-column:1/-1">${emptyStateHtml({ title: 'Catálogo indisponível', text: 'Este addon não oferece essa ordenação.' })}</div>`
      return
    }
    state.loading = true
    if (reset) {
      state.items = []
      state.done = false
      gridEl.innerHTML = skeletonCards(12)
    }
    updateSub()
    renderMore()
    try {
      const extra = { ...(state.filter ? { genre: state.filter } : {}), skip: reset ? 0 : state.items.length }
      const data = await api.getCatalog(info.addon, type, info.catalog.id, extra)
      if (token !== renderToken) return
      const metas = (data.metas || []).filter((m) => m && m.id)
      const seen = new Set(state.items.map((m) => m.id))
      const fresh = metas.filter((m) => !seen.has(m.id))
      state.items.push(...fresh)
      if (!metas.length || fresh.length === 0) state.done = true
      if (metas.length < 40) state.done = true
      state.loading = false
      renderGrid(!reset)
      updateSub()
    } catch (err) {
      if (token !== renderToken) return
      state.loading = false
      if (reset) {
        gridEl.innerHTML = `<div style="grid-column:1/-1">${emptyStateHtml({
          title: 'Erro ao carregar o catálogo',
          text: esc(err.message || 'Tente novamente em instantes.'),
          action: '<button class="btn btn-primary btn-sm" id="catalogRetryBtn">Tentar novamente</button>'
        })}</div>`
        const retry = $('#catalogRetryBtn', gridEl)
        if (retry) retry.addEventListener('click', () => loadPage(true))
        state.done = true
      } else {
        state.done = true
      }
      updateSub()
    }
    if (token === renderToken) renderMore()
  }

  syncHash()
  renderSortTabs()
  renderFilterTabs()
  await loadPage(true)
}

// ---------------------------------------------------------------------------
// Lançamentos (filmes e séries, ordenados pela data de estreia)
// ---------------------------------------------------------------------------

async function renderReleases (token, route = {}) {
  document.title = 'Lançamentos — EmmanFlix'
  const movieInfo = catalogFor('movie', 'year')
  const seriesInfo = catalogFor('series', 'year')
  const years = []
  for (const info of [movieInfo, seriesInfo]) {
    for (const y of filterOptionsFor(info)) {
      const s = String(y)
      if (/^(19|20)\d{2}$/.test(s) && !years.includes(s)) years.push(s)
    }
  }
  years.sort((a, b) => Number(b) - Number(a))
  const recentYears = years.slice(0, 8)
  if (!recentYears.length || (!movieInfo && !seriesInfo)) {
    viewEl.innerHTML = `<div class="page">${emptyStateHtml({
      icon: icons.film,
      title: 'Lançamentos indisponíveis',
      text: 'Nenhum catálogo de lançamentos está disponível nos addons configurados agora.'
    })}</div>`
    return
  }
  const initialYear = recentYears.includes(String(route.year || '')) ? String(route.year) : recentYears[0]
  const initialType = ['movie', 'series'].includes(route.type) ? route.type : 'all'
  const state = { year: initialYear, type: initialType, items: [], loading: false, loaded: false }
  let loadSeq = 0

  viewEl.innerHTML = `<div class="page releases-page">
    <header class="page-head">
      <span class="eyebrow">Novidades no cinema e no streaming</span>
      <h1 class="page-title">Lançamentos</h1>
      <p class="page-sub" id="releasesSub">Os títulos mais recentes, ordenados pela data de lançamento.</p>
    </header>
    <div class="catalog-toolbar">
      <div class="toolbar-row">
        <span class="toolbar-label">Tipo</span>
        <div class="tabs" id="releaseTypeTabs" role="tablist" aria-label="Tipo"></div>
      </div>
      <div class="toolbar-row">
        <span class="toolbar-label">Ano</span>
        <div class="tabs filter-tabs" id="releaseYearTabs" role="tablist" aria-label="Ano"></div>
      </div>
    </div>
    <div class="grid" id="releasesGrid">${skeletonCards(12)}</div>
  </div>`

  const subEl = $('#releasesSub', viewEl)
  const typeTabs = $('#releaseTypeTabs', viewEl)
  const yearTabs = $('#releaseYearTabs', viewEl)
  const gridEl = $('#releasesGrid', viewEl)

  function syncHash () {
    const params = new URLSearchParams()
    if (state.type !== 'all') params.set('type', state.type)
    if (state.year) params.set('year', state.year)
    const qs = params.toString()
    try { history.replaceState(null, '', qs ? `#/releases?${qs}` : '#/releases') } catch { /* ignora */ }
  }

  function currentItems () {
    return state.type === 'all' ? state.items : state.items.filter((m) => m.type === state.type)
  }

  function updateSub () {
    const shown = currentItems().length
    subEl.textContent = state.loading
      ? `Carregando lançamentos de ${state.year}…`
      : `${shown} ${shown === 1 ? 'título' : 'títulos'} · ${state.year} · ordenados por data de estreia`
  }

  function renderTypeTabs () {
    const defs = [['all', 'Todos'], ['movie', 'Filmes'], ['series', 'Séries']]
    typeTabs.innerHTML = defs.map(([val, label]) => `<button class="tab ${state.type === val ? 'active' : ''}" data-release-type="${val}" role="tab" aria-selected="${state.type === val}">${label}</button>`).join('')
    typeTabs.querySelectorAll('[data-release-type]').forEach((btn) => btn.addEventListener('click', () => {
      if (state.type === btn.dataset.releaseType) return
      state.type = btn.dataset.releaseType
      renderTypeTabs()
      renderGrid()
      syncHash()
    }))
  }

  function renderYearTabs () {
    yearTabs.innerHTML = recentYears.map((y) => `<button class="tab tab-sm ${state.year === y ? 'active' : ''}" data-release-year="${y}" role="tab" aria-selected="${state.year === y}">${y}</button>`).join('')
    yearTabs.querySelectorAll('[data-release-year]').forEach((btn) => btn.addEventListener('click', () => {
      if (state.year === btn.dataset.releaseYear) return
      state.year = btn.dataset.releaseYear
      renderYearTabs()
      syncHash()
      loadYear()
    }))
  }

  function renderGrid () {
    const shown = currentItems()
    if (!state.loaded) return
    if (!shown.length) {
      const kind = state.type === 'series' ? 'séries' : state.type === 'movie' ? 'filmes' : 'títulos'
      gridEl.innerHTML = `<div style="grid-column:1/-1">${emptyStateHtml({
        icon: icons.film,
        title: 'Nenhum lançamento neste filtro',
        text: `Não há ${kind} de ${esc(state.year)} nos catálogos agora. Tente outro ano ou tipo.`
      })}</div>`
      updateSub()
      return
    }
    gridEl.innerHTML = shown.map((m) => {
      const kind = m.type === 'series' ? 'Série' : 'Filme'
      return cardHtml(m, m.type, { sub: `${kind} · ${m._releaseLabel || state.year}` })
    }).join('')
    updateSub()
  }

  async function loadYear () {
    const seq = ++loadSeq
    state.loading = true
    state.loaded = false
    state.items = []
    gridEl.innerHTML = skeletonCards(12)
    updateSub()
    const sources = []
    for (const [type, info] of [['movie', movieInfo], ['series', seriesInfo]]) {
      if (!info) continue
      for (const skip of [0, 50]) {
        sources.push(
          api.getCatalog(info.addon, type, info.catalog.id, { genre: state.year, skip })
            .then((data) => (data.metas || [])
              .filter((m) => m && m.id)
              .map((m) => ({ ...m, type: m.type === 'movie' || m.type === 'series' ? m.type : type })))
            .catch(() => [])
        )
      }
    }
    const groups = await Promise.all(sources)
    if (token !== renderToken || seq !== loadSeq) return
    const cutoff = Date.now() + 24 * 60 * 60 * 1000
    const seen = new Set()
    const items = []
    for (const meta of groups.flat()) {
      // O catálogo de um ano do Cinemeta pode trazer itens de outro ano
      // (ex.: filme de 1993 ou série de 2027); mantém apenas os do ano da aba.
      const startYear = startYearOf(meta)
      if (startYear && startYear !== state.year) continue
      const released = releaseDate(meta)
      const releasedInYear = !!released && released.getUTCFullYear() === Number(state.year)
      // Deixa de fora estreias anunciadas para o futuro dentro do ano selecionado.
      if (releasedInYear && released.getTime() > cutoff) continue
      const key = `${meta.type}:${meta.id}`
      if (seen.has(key)) continue
      seen.add(key)
      items.push({
        ...meta,
        // Ordena/exibe a data apenas quando ela pertence ao ano da aba; séries
        // antigas com episódios recentes entram sem data (só o ano).
        _releaseAt: releasedInYear ? released.getTime() : 0,
        _releaseLabel: releasedInYear ? fmtReleaseDay(released) : state.year
      })
    }
    items.sort((a, b) => (b._releaseAt - a._releaseAt) || ((Number(b.imdbRating) || 0) - (Number(a.imdbRating) || 0)) || String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR'))
    state.items = items
    state.loading = false
    state.loaded = true
    renderGrid()
  }

  syncHash()
  renderTypeTabs()
  renderYearTabs()
  await loadYear()
}

// ---------------------------------------------------------------------------
// Coleções (sagas e universos em ordem)
// ---------------------------------------------------------------------------

async function renderCollections (token) {
  document.title = 'Coleções — EmmanFlix'
  viewEl.innerHTML = `<div class="page collections-page">
    <header class="page-head">
      <span class="eyebrow">Sagas e universos</span>
      <h1 class="page-title">Coleções</h1>
      <p class="page-sub" id="collectionsSub">Maratonas organizadas na ordem certa, de universos gigantes a grandes filmografias.</p>
    </header>
    <div class="collections-grid" id="collectionsGrid">${Array.from({ length: 6 }, () => '<div class="sk-collection sk-block"></div>').join('')}</div>
  </div>`

  let data
  try {
    data = await api.getCollections()
  } catch (err) {
    if (token !== renderToken) return
    $('#collectionsGrid', viewEl).outerHTML = emptyStateHtml({
      icon: icons.compass,
      title: 'Não foi possível carregar as coleções',
      text: esc(err.message || 'Tente novamente em instantes.'),
      action: '<button class="btn btn-primary btn-sm" id="collectionsRetry">Tentar novamente</button>'
    })
    $('#collectionsRetry', viewEl)?.addEventListener('click', () => renderRoute())
    return
  }
  if (token !== renderToken) return
  const collections = Array.isArray(data?.collections) ? data.collections : []
  const grid = $('#collectionsGrid', viewEl)
  if (!collections.length) {
    grid.outerHTML = emptyStateHtml({
      icon: icons.compass,
      title: 'Nenhuma coleção disponível',
      text: 'As coleções temáticas ainda não foram configuradas.'
    })
    return
  }
  $('#collectionsSub', viewEl).textContent = `${collections.length} coleções para maratonar em ordem — universos, sagas e grandes filmografias.`
  grid.innerHTML = collections.map((c) => {
    const bgSrc = c.cover?.background ? backdropUrl(c.cover.background, 'large') : (c.cover?.poster ? posterUrl(c.cover.poster, 'large') : '')
    const counts = []
    if (c.movieCount) counts.push(`${c.movieCount} ${c.movieCount === 1 ? 'filme' : 'filmes'}`)
    if (c.seriesCount) counts.push(`${c.seriesCount} ${c.seriesCount === 1 ? 'série' : 'séries'}`)
    const countText = `${c.count} ${c.count === 1 ? 'título' : 'títulos'}${counts.length ? ` · ${counts.join(' + ')}` : ''}`
    return `<a class="collection-card" href="#/collections/${encodeURIComponent(c.id)}" aria-label="${esc(c.name)} — ${esc(c.tagline || 'coleção')}">
      <div class="collection-art">
        ${bgSrc ? `<img loading="lazy" decoding="async" src="${esc(bgSrc)}" alt="" onload="this.classList.add('loaded')" onerror="this.remove()">` : ''}
        <div class="collection-fallback">${esc(c.name)}</div>
        <div class="collection-shade" aria-hidden="true"></div>
        <span class="collection-count">${esc(countText)}</span>
        <div class="collection-copy">
          <span class="collection-tag">${esc(c.tagline || 'Coleção')}</span>
          <h2>${esc(c.name)}</h2>
          <p>${esc(c.description || '')}</p>
          <span class="collection-cta">Ver coleção ${icons.right}</span>
        </div>
      </div>
    </a>`
  }).join('')
}

async function renderCollection (token, route) {
  viewEl.innerHTML = '<div class="collection-page"><div class="collection-loading"><span class="spinner"></span><span>Montando a coleção…</span></div></div>'
  let data
  try {
    data = await api.getCollection(route.id)
  } catch (err) {
    if (token !== renderToken) return
    const notFound = err?.status === 404
    document.title = `${notFound ? 'Coleção não encontrada' : 'Erro'} — EmmanFlix`
    viewEl.innerHTML = `<div class="page">${emptyStateHtml({
      icon: icons.compass,
      title: notFound ? 'Coleção não encontrada' : 'Não foi possível carregar a coleção',
      text: notFound ? 'Essa coleção não existe ou foi removida.' : esc(err.message || 'Tente novamente em instantes.'),
      action: `<div class="empty-actions">${notFound ? '' : '<button class="btn btn-primary btn-sm" id="collectionRetry">Tentar novamente</button>'}<a class="btn btn-glass btn-sm" href="#/collections">Ver todas as coleções</a></div>`
    })}</div>`
    $('#collectionRetry', viewEl)?.addEventListener('click', () => renderRoute({ keepScroll: true }))
    return
  }
  if (token !== renderToken) return

  const items = Array.isArray(data?.items) ? data.items.filter((m) => m && m.id) : []
  const name = data?.name || 'Coleção'
  document.title = `${name} — Coleções — EmmanFlix`
  const first = items[0]
  const coverMeta = items.find((m) => m.id === data.cover?.id && m.type === data.cover?.type) || first
  const withBg = items.find((m) => m.background) || coverMeta
  let bg = ''
  if (withBg?.background) bg = backdropUrl(withBg.background, 'large')
  else if (coverMeta?.poster) bg = posterUrl(coverMeta.poster, 'large')

  const metaBits = [`${items.length} ${items.length === 1 ? 'título' : 'títulos'}`]
  if (data.movieCount) metaBits.push(`${data.movieCount} ${data.movieCount === 1 ? 'filme' : 'filmes'}`)
  if (data.seriesCount) metaBits.push(`${data.seriesCount} ${data.seriesCount === 1 ? 'série' : 'séries'}`)
  metaBits.push('Em ordem')

  viewEl.innerHTML = `<div class="collection-page">
    <section class="collection-hero">
      ${bg ? `<div class="collection-hero-bg" style="background-image:url('${esc(bg)}')"></div>` : ''}
      <div class="collection-hero-shade" aria-hidden="true"></div>
      <div class="collection-hero-inner">
        <a class="back-link" href="#/collections">${icons.back} Todas as coleções</a>
        <span class="detail-eyebrow">${esc(data.tagline || 'Coleção')}</span>
        <h1 class="collection-title">${esc(name)}</h1>
        <p class="collection-desc">${esc(data.description || '')}</p>
        <div class="collection-meta">${metaBits.map((b) => `<span>${esc(b)}</span>`).join('')}</div>
        ${first ? `<div class="collection-actions"><a class="btn btn-primary btn-lg" href="#/title/${first.type}/${encodeURIComponent(first.id)}">${icons.play} Começar pelo 1º</a></div>` : ''}
      </div>
    </section>
    <div class="collection-body">
      ${items.length ? `
        <div class="section-head section-head-inline">
          <div class="section-heading">
            <span class="section-eyebrow">Ordem da coleção</span>
            <div class="section-title-row">
              <h2>Assista nesta ordem</h2>
              <span class="hint">${items.length} ${items.length === 1 ? 'título' : 'títulos'}</span>
            </div>
          </div>
        </div>
        <div class="grid">${items.map((m, i) => cardHtml(m, m.type, {
          sub: [`${i + 1}º`, m.type === 'series' ? 'Série' : 'Filme', yearOf(m)].filter(Boolean).join(' · ')
        })).join('')}</div>
      ` : emptyStateHtml({
        icon: icons.film,
        title: 'Coleção vazia',
        text: 'Não foi possível carregar os títulos desta coleção agora. Tente novamente em instantes.',
        action: '<button class="btn btn-primary btn-sm" id="collectionRetry">Tentar novamente</button>'
      })}
      ${data.missing?.length ? `<p class="collection-note">${data.missing.length} ${data.missing.length === 1 ? 'título não foi encontrado' : 'títulos não foram encontrados'} no catálogo agora e ${data.missing.length === 1 ? 'ficou' : 'ficaram'} de fora desta lista.</p>` : ''}
    </div>
  </div>`
  $('#collectionRetry', viewEl)?.addEventListener('click', () => renderRoute({ keepScroll: true }))
}

// ---------------------------------------------------------------------------
// Busca
// ---------------------------------------------------------------------------

async function renderSearch (token, q) {
  document.title = q ? `“${q}” — EmmanFlix` : 'Pesquisa — EmmanFlix'
  viewEl.innerHTML = `<div class="page search-page">
    <header class="page-head">
      <span class="eyebrow">Pesquisa</span>
      <h1 class="page-title">${q ? `Resultados para “${esc(q)}”` : 'O que você quer assistir?'}</h1>
      <p class="page-sub" id="searchSub">${q ? 'Buscando em filmes e séries…' : 'Digite o nome de um filme ou série para começar.'}</p>
      <form class="search-big" id="searchPageForm" role="search" autocomplete="off">
        ${icons.search}
        <input id="searchPageInput" type="search" placeholder="Buscar filmes e séries…" value="${esc(q)}" maxlength="100" aria-label="Pesquisar filmes e séries">
        <button class="btn btn-primary btn-sm" type="submit">Buscar</button>
      </form>
    </header>
    <div class="tabs" id="searchTabs"></div>
    <div class="grid" id="searchGrid">${q ? skeletonCards(12) : ''}</div>
  </div>`

  const pageForm = $('#searchPageForm', viewEl)
  const pageInput = $('#searchPageInput', viewEl)
  pageForm?.addEventListener('submit', (event) => {
    event.preventDefault()
    const value = pageInput.value.trim()
    if (!value) { pageInput.focus(); return }
    const target = `#/search?q=${encodeURIComponent(value)}`
    if (location.hash === target) renderRoute()
    else location.hash = target
  })

  if (!q) {
    $('#searchGrid', viewEl).innerHTML = `<div style="grid-column:1/-1">${emptyStateHtml({
      icon: icons.search,
      title: 'Comece sua busca',
      text: 'Use a barra acima ou a pesquisa do topo para encontrar filmes e séries pelo nome.',
      action: '<div class="empty-actions"><a class="btn btn-glass btn-sm" href="#/movies">Explorar filmes</a><a class="btn btn-glass btn-sm" href="#/series">Explorar séries</a></div>'
    })}</div>`
    return
  }

  const subEl = $('#searchSub', viewEl)
  const tabsEl = $('#searchTabs', viewEl)
  const gridEl = $('#searchGrid', viewEl)
  let results = []
  let activeTab = 'all'

  function renderResults () {
    const counts = {
      all: results.length,
      movie: results.filter((m) => m.type === 'movie').length,
      series: results.filter((m) => m.type === 'series').length
    }
    tabsEl.innerHTML = [['all', 'Todos'], ['movie', 'Filmes'], ['series', 'Séries']]
      .map(([key, label]) => `<button class="tab ${activeTab === key ? 'active' : ''}" data-tab="${key}">${label} <span class="tab-count">${counts[key]}</span></button>`).join('')
    tabsEl.querySelectorAll('.tab').forEach((btn) => btn.addEventListener('click', () => {
      activeTab = btn.dataset.tab
      renderResults()
    }))
    const shown = results.filter((m) => activeTab === 'all' || m.type === activeTab)
    if (!shown.length) {
      gridEl.innerHTML = `<div style="grid-column:1/-1">${emptyStateHtml({
        icon: icons.search,
        title: 'Nada encontrado por aqui',
        text: `Nenhum resultado para “${esc(q)}” neste filtro. Tente outro título, sem acentos ou em inglês.`,
        action: '<a class="btn btn-glass btn-sm" href="#/movies">Explorar filmes</a>'
      })}</div>`
      return
    }
    gridEl.innerHTML = shown.map((m) => cardHtml(m, m.type === 'series' ? 'series' : 'movie')).join('')
  }

  try {
    const data = await api.search(q)
    if (token !== renderToken) return
    results = (data.results || []).filter((m) => m && m.id && (m.type === 'movie' || m.type === 'series'))
    subEl.innerHTML = results.length
      ? `<b>${results.length}</b> ${results.length === 1 ? 'título encontrado' : 'títulos encontrados'} para <b>“${esc(q)}”</b>.`
      : `Nenhum resultado para <b>“${esc(q)}”</b>.`
    if (!results.length) {
      tabsEl.innerHTML = ''
      gridEl.innerHTML = `<div style="grid-column:1/-1">${emptyStateHtml({
        icon: icons.search,
        title: 'Nada encontrado por aqui',
        text: `Não encontramos “${esc(q)}”. Verifique a grafia ou tente o nome original em inglês.`,
        action: '<div class="empty-actions"><a class="btn btn-glass btn-sm" href="#/movies">Explorar filmes</a><a class="btn btn-glass btn-sm" href="#/series">Explorar séries</a></div>'
      })}</div>`
      return
    }
    renderResults()
  } catch (err) {
    if (token !== renderToken) return
    subEl.textContent = 'A busca falhou.'
    tabsEl.innerHTML = ''
    gridEl.innerHTML = `<div style="grid-column:1/-1">${emptyStateHtml({
      title: 'Não foi possível buscar agora',
      text: esc(err.message || 'Erro na busca'),
      action: '<button class="btn btn-primary btn-sm" id="searchRetryBtn">Tentar novamente</button>'
    })}</div>`
    const retry = $('#searchRetryBtn', gridEl)
    if (retry) retry.addEventListener('click', () => renderRoute())
  }
}

// ---------------------------------------------------------------------------
// Biblioteca (Minha Lista + Continuar assistindo)
// ---------------------------------------------------------------------------

function openContinueFromEntry (entry) {
  const media = { type: entry.type, id: entry.id, name: entry.name, poster: entry.poster || '', background: entry.background || '' }
  const episode = entry.type === 'series' && entry.season !== null && entry.season !== undefined && entry.episodeId
    ? { id: entry.episodeId, season: Number(entry.season), episode: Number(entry.episode), title: entry.episodeTitle || '' }
    : null
  openStreamPicker({ media, episode, season: episode ? episode.season : null })
}

async function renderLibrary (token) {
  document.title = 'Minha Lista — EmmanFlix'
  const cont = store.continueWatching()
  const list = store.getList()
  const notices = []
  if (!boot?.ffmpeg?.available) {
    notices.push('<div class="notice"><b>ffmpeg não encontrado.</b> Apenas arquivos MP4/WebM tocam diretamente. Rode <code>npm install</code> para baixar o ffmpeg embutido ou instale o ffmpeg no sistema e reinicie o servidor.</div>')
  }
  const contHtml = cont.length ? `<div class="lib-list">${cont.map((e, i) => {
    const pct = Math.max(2, Math.min(98, Math.round((e.currentTime / e.duration) * 100)))
    const epCode = e.type === 'series' && e.season !== null && e.season !== undefined ? `T${pad2(e.season)} E${pad2(e.episode)}` : ''
    const epTitle = e.type === 'series' && e.episodeTitle ? e.episodeTitle : ''
    const poster = posterUrl(e.poster, 'medium')
    const metaLine = [epCode, epTitle].filter(Boolean).join(' · ')
    return `<div class="lib-item">
      <div class="lib-thumb" data-lib-open="${i}" role="button" tabindex="0" aria-label="Continuar ${esc(e.name)}">
        ${poster ? `<img loading="lazy" src="${esc(poster)}" alt="" onerror="this.style.display='none'">` : ''}
        <span class="lib-play">${icons.play}</span>
      </div>
      <div class="lib-info" data-lib-open="${i}" role="button" tabindex="0">
        <span class="lib-eyebrow">${e.type === 'series' ? 'Série' : 'Filme'}${metaLine ? ` · ${esc(metaLine)}` : ''}</span>
        <h4>${esc(e.name)}</h4>
        <p>${esc(fmtTime(e.currentTime))} de ${esc(fmtTime(e.duration))} · ${pct}% assistido</p>
        <div class="lib-bar"><span style="width:${pct}%"></span></div>
      </div>
      <div class="lib-actions">
        <button class="btn btn-sm btn-primary" data-lib-open="${i}">${icons.play} Assistir</button>
        <button class="btn btn-sm btn-quiet" data-lib-remove="${esc(e.key)}" title="Remover do histórico" aria-label="Remover ${esc(e.name)} do histórico">${icons.trash}<span>Remover</span></button>
      </div>
    </div>`
  }).join('')}</div>` : emptyStateHtml({
    icon: icons.clock,
    title: 'Nada em andamento',
    text: 'Quando você começar a assistir a um filme ou episódio, ele aparece aqui para continuar de onde parou.'
  })

  const listHtml = list.length
    ? `<div class="grid">${list.map((item) => cardHtml(item, item.type)).join('')}</div>`
    : emptyStateHtml({
      icon: icons.star,
      title: 'Sua lista está vazia',
      text: 'Toque no + de qualquer título para salvá-lo aqui. Seus favoritos ficam guardados neste navegador.',
      action: '<div class="empty-actions"><a class="btn btn-primary btn-sm" href="#/movies">Explorar filmes</a><a class="btn btn-glass btn-sm" href="#/series">Explorar séries</a></div>'
    })

  viewEl.innerHTML = `<div class="page library-page">
    <header class="page-head">
      <span class="eyebrow">Sua coleção</span>
      <h1 class="page-title">Minha Lista</h1>
      <p class="page-sub">${list.length} ${list.length === 1 ? 'título salvo' : 'títulos salvos'} · ${cont.length} em andamento · tudo guardado apenas neste navegador.</p>
    </header>
    ${notices.join('')}
    <section class="lib-section">
      <div class="section-head section-head-inline">
        <div class="section-title-wrap"><h2>Continuar assistindo</h2><span class="hint">${cont.length} ${cont.length === 1 ? 'título' : 'títulos'}</span></div>
      </div>
      ${contHtml}
    </section>
    <section class="lib-section">
      <div class="section-head section-head-inline">
        <div class="section-title-wrap"><h2>Salvos</h2><span class="hint">${list.length} ${list.length === 1 ? 'título' : 'títulos'}</span></div>
      </div>
      ${listHtml}
    </section>
  </div>`

  viewEl.querySelectorAll('[data-lib-open]').forEach((el) => {
    el.addEventListener('click', () => {
      const entry = cont[Number(el.dataset.libOpen)]
      if (entry) openContinueFromEntry(entry)
    })
    el.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        el.click()
      }
    })
  })
  viewEl.querySelectorAll('[data-lib-remove]').forEach((el) => el.addEventListener('click', () => {
    store.removeProgress(el.dataset.libRemove)
    if (token !== renderToken) return
    renderRoute({ keepScroll: true })
  }))
}

function renderNotFound () {
  document.title = 'Página não encontrada — EmmanFlix'
  viewEl.innerHTML = `<div class="page">${emptyStateHtml({
    icon: icons.compass,
    title: 'Página não encontrada',
    text: 'O endereço que você tentou abrir não existe no EmmanFlix.',
    action: '<a class="btn btn-primary" href="#/">Voltar ao início</a>'
  })}</div>`
}

function renderError (err) {
  viewEl.innerHTML = `<div class="page"><div class="error-box"><h3>Algo deu errado</h3><p>${esc(err?.message || 'Erro inesperado')}</p><div style="margin-top:16px"><button class="btn btn-primary" onclick="location.reload()">Recarregar</button></div></div></div>`
}

// ---------------------------------------------------------------------------
// Eventos globais
// ---------------------------------------------------------------------------

function onDocumentClick (event) {
  const fav = event.target.closest('[data-fav]')
  if (fav) {
    event.preventDefault()
    event.stopPropagation()
    const item = {
      type: fav.dataset.type,
      id: fav.dataset.id,
      name: fav.dataset.name,
      poster: fav.dataset.poster || '',
      background: fav.dataset.background || ''
    }
    const added = store.toggleList(item)
    $$('[data-fav]').forEach((btn) => {
      if (btn.dataset.type !== item.type || btn.dataset.id !== item.id) return
      btn.classList.toggle('on', added)
      btn.setAttribute('aria-pressed', String(added))
      btn.title = added ? 'Remover da Minha Lista' : 'Minha Lista'
      if (btn.dataset.favIcon) btn.setAttribute('aria-label', added ? 'Remover da Minha Lista' : 'Adicionar à Minha Lista')
      if (btn.classList.contains('card-fav') || btn.dataset.favIcon) btn.innerHTML = added ? icons.check : icons.plus
      if (btn.dataset.favLabel && !btn.dataset.favIcon) {
        const span = btn.querySelector('span')
        if (span) span.textContent = added ? (btn.dataset.favOn || 'Na lista') : btn.dataset.favLabel
      }
    })
    toast(added ? `“${item.name}” adicionado à Minha Lista` : `“${item.name}” removido da Minha Lista`, added ? 'ok' : '')
    if (currentRoute.name === 'library') renderRoute({ keepScroll: true })
    return
  }

  const cont = event.target.closest('.card[data-continue]')
  if (cont) {
    event.preventDefault()
    openContinueFromEntry({
      type: cont.dataset.type,
      id: cont.dataset.id,
      name: cont.dataset.name,
      poster: cont.dataset.poster,
      background: cont.dataset.background,
      season: cont.dataset.season === '' ? null : Number(cont.dataset.season),
      episode: cont.dataset.episode === '' ? null : Number(cont.dataset.episode),
      episodeId: cont.dataset.episodeId,
      episodeTitle: cont.dataset.episodeTitle
    })
    return
  }

  const card = event.target.closest('.card[data-href]')
  if (card) {
    location.hash = card.dataset.href
  }
}

function onDocumentKeyDown (event) {
  if (event.key !== 'Enter' && event.key !== ' ') return
  const active = document.activeElement
  if (!active || !active.classList) return
  if (active.classList.contains('card') && (active.dataset.href || active.dataset.continue)) {
    event.preventDefault()
    active.click()
  }
}

function updateScrollUi () {
  const y = window.scrollY || 0
  headerEl.classList.toggle('scrolled', y > 24)
  if (!scrollProgress) return
  const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
  const ratio = max > 0 ? Math.min(1, Math.max(0, y / max)) : 0
  scrollProgress.style.transform = `scaleX(${ratio.toFixed(4)})`
}

function syncSearchPlaceholder () {
  // Em telas muito estreitas o texto completo não cabe na pílula de busca.
  searchInput.placeholder = window.innerWidth <= 380 ? 'Buscar títulos…' : 'Buscar filmes e séries…'
}

function bindGlobalEvents () {
  syncSearchPlaceholder()
  document.addEventListener('click', onDocumentClick)
  document.addEventListener('keydown', onDocumentKeyDown)

  // Atalho de teclado: "/" foca a busca do topo; Esc devolve o foco à página.
  document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return
    const active = document.activeElement
    const typing = Boolean(active && (/^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName) || active.isContentEditable))
    if (event.key === '/' && !typing) {
      if (isPickerOpen() || isPlayerOpen() || document.querySelector('.overlay')) return
      event.preventDefault()
      searchInput.focus()
      searchInput.select()
    } else if (event.key === 'Escape' && active === searchInput) {
      searchInput.blur()
    }
  })

  searchForm.addEventListener('submit', (event) => {
    event.preventDefault()
    const q = searchInput.value.trim()
    if (!q) return
    const target = `#/search?q=${encodeURIComponent(q)}`
    if (location.hash === target) renderRoute()
    else location.hash = target
  })

  // Busca instantânea: atualiza após o usuário parar de digitar.
  const liveSearch = debounce(() => {
    const q = searchInput.value.trim()
    if (q.length < 3) return
    if (!location.hash.startsWith('#/search')) return
    const target = `#/search?q=${encodeURIComponent(q)}`
    if (location.hash !== target) location.hash = target
  }, 450)
  searchInput.addEventListener('input', liveSearch)

  window.addEventListener('hashchange', () => renderRoute())
  window.addEventListener('scroll', updateScrollUi, { passive: true })
  window.addEventListener('resize', updateScrollUi, { passive: true })
  window.addEventListener('resize', syncSearchPlaceholder, { passive: true })
  updateScrollUi()

  window.addEventListener('cl:player-closed', () => {
    if (!boot || routeRendering) return
    updateScrollUi()
    if (currentRoute.name === 'home' || currentRoute.name === 'library' || currentRoute.name === 'detail') {
      renderRoute({ keepScroll: true })
    }
  })
}

// ---------------------------------------------------------------------------
// Inicialização
// ---------------------------------------------------------------------------

// Nomes salvos antes da localização (Minha Lista / progresso) são atualizados
// para o título em pt-BR assim que o servidor conhece a tradução.
async function syncSavedTitles () {
  const names = new Set()
  for (const item of store.getList()) if (item?.name) names.add(String(item.name))
  for (const entry of Object.values(store.getProgress())) if (entry?.name) names.add(String(entry.name))
  const list = [...names]
  if (!list.length) return false
  try {
    const res = await api.localizeTitles(list)
    const trs = Array.isArray(res?.translations) ? res.translations : []
    const map = {}
    list.forEach((n, i) => {
      const pt = String(trs[i] ?? '').trim()
      if (pt && pt !== n) map[n] = pt
    })
    if (!Object.keys(map).length) return false
    store.renameItems(map)
    return true
  } catch { return false }
}

async function init () {
  bindGlobalEvents()
  try {
    boot = await api.getManifests()
  } catch (err) {
    viewEl.innerHTML = `<div class="page"><div class="error-box"><h3>Servidor indisponível</h3><p>Não foi possível falar com o servidor do EmmanFlix (${esc(err.message)}). Verifique se <code>npm start</code> está rodando e recarregue a página.</p><div style="margin-top:16px"><button class="btn btn-primary" onclick="location.reload()">Tentar novamente</button></div></div></div>`
    return
  }
  document.documentElement.dataset.ffmpeg = boot?.ffmpeg?.available ? '1' : '0'
  metaAddons = boot.addons.filter((a) => supports(a.manifest, 'catalog') || supports(a.manifest, 'meta'))
  await renderRoute()
  syncSavedTitles().then((changed) => {
    if (!changed) return
    if (currentRoute.name === 'library' || currentRoute.name === 'home') renderRoute({ keepScroll: true })
  })
}

init()
