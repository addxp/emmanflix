// EmmanFlix — "Preparar viagem": escolhe a melhor fonte de cada episódio de uma
// temporada (mesma pontuação do seletor de fontes), estima o espaço em relação
// ao armazenamento livre, deixa ajustar a fila (downloads simultâneos, só Wi-Fi,
// só carregando) e adiciona tudo de uma vez à fila do app Android.

import { api, esc, fmtBytes, icons, isNativeOffline, offlineKey, posterUrl, toast } from './api.js?v=132'
import { bestOfflineStream, buildOfflineBody } from './picker.js?v=132'

const RUNNING_STATUSES = new Set(['downloading', 'queued', 'finishing', 'waiting', 'waiting_wifi', 'waiting_charging'])

let state = null

function onKeyDown (event) {
  if (event.key === 'Escape' && state) {
    event.preventDefault()
    closeTravelPlanner()
  }
}

export function closeTravelPlanner () {
  if (!state) return
  document.removeEventListener('keydown', onKeyDown)
  try { state.overlay.remove() } catch { /* ignora */ }
  state = null
}

export function isTravelPlannerOpen () { return Boolean(state) }

function pad2 (n) { return String(n ?? 0).padStart(2, '0') }

function epLabel (ep) {
  return `T${pad2(ep?.season)} E${pad2(ep?.episode)}`
}

function queuedLabel (status) {
  if (status === 'downloading' || status === 'finishing') return 'Baixando agora'
  if (status === 'queued') return 'Preparando na fila'
  if (status === 'waiting_wifi') return 'Na fila · aguardando Wi-Fi'
  if (status === 'waiting_charging') return 'Na fila · aguardando carregador'
  return 'Na fila de downloads'
}

function existingStatusLabel (status) {
  if (status === 'completed') return 'Já baixado'
  if (RUNNING_STATUSES.has(status)) return queuedLabel(status)
  if (status === 'paused') return 'Download pausado — será retomado'
  if (status === 'error') return 'Falha anterior — será reiniciado'
  return status || ''
}

export async function openTravelPlanner ({ media, episodes = [], season = null }) {
  if (!isNativeOffline()) {
    toast('Baixar temporada está disponível apenas no app Android do EmmanFlix.', 'err')
    return
  }
  const list = (Array.isArray(episodes) ? episodes : []).filter(Boolean)
  if (!media || !list.length) {
    toast('Não há episódios para baixar nesta temporada.', 'err')
    return
  }
  closeTravelPlanner()

  const poster = posterUrl(media.poster, 'medium')
  const overlay = document.createElement('div')
  overlay.className = 'overlay'
  overlay.setAttribute('role', 'dialog')
  overlay.setAttribute('aria-modal', 'true')
  overlay.setAttribute('aria-label', 'Preparar viagem')
  overlay.innerHTML = `
    <div class="modal travel-modal" role="document">
      <div class="modal-head">
        <div class="picker-media">
          <span class="picker-poster">${poster ? `<img src="${esc(poster)}" alt="" onerror="this.remove()">` : icons.film}</span>
          <div class="grow">
            <span class="eyebrow">Preparar viagem</span>
            <h3>${esc(media.name || 'Série')}</h3>
            <p>${season !== null && season !== undefined ? `Temporada ${esc(season)} · ` : ''}${list.length} ${list.length === 1 ? 'episódio' : 'episódios'}</p>
          </div>
        </div>
        <button class="icon-btn" data-travel="close" title="Fechar (Esc)" aria-label="Fechar">${icons.close}</button>
      </div>
      <div class="travel-body">
        <p class="travel-hint">Escolha os episódios: o app encontra a melhor fonte de cada um, estima o espaço e baixa tudo em segundo plano. Você pode continuar usando o celular — acompanhe na aba “Baixados”.</p>
        <div class="travel-tools">
          <button type="button" class="travel-mini" data-travel="all">Selecionar todos</button>
          <button type="button" class="travel-mini" data-travel="none">Limpar seleção</button>
          <span class="travel-count" id="travelCount">Buscando fontes…</span>
        </div>
        <div class="travel-list" id="travelList" aria-live="polite"></div>
        <div class="travel-settings" id="travelSettings"></div>
        <div class="travel-summary" id="travelSummary"></div>
      </div>
      <div class="travel-foot">
        <button type="button" class="btn btn-glass" data-travel="close">Cancelar</button>
        <button type="button" class="btn btn-primary" data-travel="download" id="travelDownload" disabled>${icons.download}<span>Baixar selecionados</span></button>
      </div>
    </div>
  `
  document.getElementById('modal-root').appendChild(overlay)
  document.addEventListener('keydown', onKeyDown)

  const current = {
    overlay,
    media,
    season,
    episodes: list.map((ep) => ({
      ep,
      status: 'loading',
      best: null,
      size: null,
      checked: false,
      existing: null,
      error: ''
    })),
    offlineMap: new Map(),
    freeBytes: 0,
    settings: { wifiOnly: false, chargingOnly: false, maxActive: 2, blocked: '', network: '', charging: false },
    adding: false,
    errors: []
  }
  state = current

  const listEl = overlay.querySelector('#travelList')
  const countEl = overlay.querySelector('#travelCount')
  const settingsEl = overlay.querySelector('#travelSettings')
  const summaryEl = overlay.querySelector('#travelSummary')
  const downloadBtn = overlay.querySelector('#travelDownload')
  const downloadLabel = downloadBtn.querySelector('span')

  overlay.addEventListener('mousedown', (event) => {
    if (event.target === overlay) closeTravelPlanner()
  })
  overlay.querySelectorAll('[data-travel="close"]').forEach((btn) => btn.addEventListener('click', closeTravelPlanner))
  overlay.querySelector('[data-travel="all"]').addEventListener('click', () => {
    if (state !== current || current.adding) return
    for (const item of current.episodes) {
      if (item.status === 'ready') item.checked = true
    }
    updateUi()
  })
  overlay.querySelector('[data-travel="none"]').addEventListener('click', () => {
    if (state !== current || current.adding) return
    for (const item of current.episodes) item.checked = false
    updateUi()
  })
  downloadBtn.addEventListener('click', () => { startBatch(current) })
  settingsEl.addEventListener('click', async (event) => {
    if (state !== current) return
    const btn = event.target.closest('[data-set]')
    if (!btn) return
    const kind = btn.dataset.set
    const patch = {}
    if (kind === 'queue') patch.maxActive = Number(btn.dataset.value) || 2
    else if (kind === 'wifi') patch.wifiOnly = !current.settings.wifiOnly
    else if (kind === 'charging') patch.chargingOnly = !current.settings.chargingOnly
    else return
    try {
      const res = await api.offlineConfigure(patch)
      if (state !== current) return
      if (!res || !res.ok) throw new Error(res?.error || 'Não foi possível salvar a configuração.')
      current.settings = { ...current.settings, ...res }
      renderSettings()
      updateUi()
      if (patch.wifiOnly === true) toast('Download só no Wi-Fi ativado.')
      else if (patch.wifiOnly === false) toast('Download no Wi-Fi e nos dados móveis.')
      else if (patch.chargingOnly === true) toast('Download só com o aparelho carregando.')
      else if (patch.chargingOnly === false) toast('Download liberado em qualquer carga de bateria.')
      else if (patch.maxActive) toast(`${patch.maxActive} ${patch.maxActive === 1 ? 'download por vez' : 'downloads simultâneos'}.`)
    } catch (err) {
      toast(err?.message || 'Não foi possível salvar a configuração.', 'err')
    }
  })

  renderRows()
  renderSettings()
  updateUi()

  // Lista de downloads atual + configurações da fila (para marcar o que já está
  // baixado/na fila e mostrar o espaço livre real do celular).
  try {
    const [offlineData, settings] = await Promise.all([api.offlineList(), api.offlineSettings()])
    if (state !== current) return
    const items = Array.isArray(offlineData?.items) ? offlineData.items : []
    current.freeBytes = Number(offlineData?.freeBytes) || 0
    for (const it of items) {
      if (!it || !it.infoHash) continue
      current.offlineMap.set(offlineKey(it.infoHash, Number.isInteger(it.fileIdx) ? it.fileIdx : -1), it)
    }
    if (settings && settings.ok) current.settings = { ...current.settings, ...settings }
    else if (offlineData?.settings) current.settings = { ...current.settings, ...offlineData.settings }
    renderSettings()
    updateUi()
  } catch { /* segue sem espaço livre conhecido */ }

  // Busca as fontes de cada episódio (3 por vez para não sobrecarregar os addons).
  let cursor = 0
  async function worker () {
    while (true) {
      if (state !== current) return
      const idx = cursor++
      if (idx >= current.episodes.length) return
      const item = current.episodes[idx]
      try {
        const data = await api.getStreams(media.type, item.ep.id)
        if (state !== current) return
        const best = bestOfflineStream(data?.streams)
        if (!best) {
          item.status = 'empty'
          item.error = 'Nenhuma fonte torrent encontrada'
        } else {
          item.best = best
          item.size = Number.isFinite(best._sizeBytes) && best._sizeBytes > 0 ? best._sizeBytes : null
          const key = offlineKey(best.infoHash, Number.isInteger(best.fileIdx) ? best.fileIdx : -1)
          const dl = current.offlineMap.get(key)
          if (dl && (dl.status === 'completed' || RUNNING_STATUSES.has(dl.status))) {
            item.existing = dl
            item.status = dl.status === 'completed' ? 'done' : 'queued'
            item.checked = false
          } else {
            if (dl) item.existing = dl
            item.status = 'ready'
            item.checked = true
          }
        }
      } catch (err) {
        if (state !== current) return
        item.status = 'error'
        item.error = err?.message || 'Falha ao buscar fontes'
      }
      if (state === current) updateUi()
    }
  }
  await Promise.all([worker(), worker(), worker()])
  if (state === current) updateUi()

  // -------------------------------------------------------------------------
  // Renderização
  // -------------------------------------------------------------------------

  function renderRows () {
    listEl.innerHTML = current.episodes.map((item, i) => {
      const ep = item.ep
      const title = `${epLabel(ep)}${ep.title ? ' · ' + ep.title : ''}`
      let cls = 'travel-row'
      let detail = ''
      let check = ''
      let disabled = false
      if (item.status === 'loading') {
        cls += ' is-loading'
        detail = '<span class="travel-src"><span class="travel-dot"></span>Buscando fontes…</span>'
        disabled = true
      } else if (item.status === 'done') {
        cls += ' is-done'
        detail = `<span class="travel-src">${icons.check} Já baixado${item.size ? ' · ' + esc(fmtBytes(item.size)) : ''}</span>`
        disabled = true
      } else if (item.status === 'queued') {
        cls += ' is-queued'
        detail = `<span class="travel-src">${esc(existingStatusLabel(item.existing?.status || 'waiting'))}${item.size ? ' · ' + esc(fmtBytes(item.size)) : ''}</span>`
        disabled = true
      } else if (item.status === 'empty') {
        cls += ' is-missing'
        detail = '<span class="travel-src">Sem fonte torrent disponível</span>'
        disabled = true
      } else if (item.status === 'error') {
        cls += ' is-missing'
        detail = `<span class="travel-src">${esc(item.error || 'Falha ao buscar fontes')}</span>`
        disabled = true
      } else {
        if (item.checked) cls += ' is-checked'
        check = item.checked ? icons.check : ''
        const size = item.size ? fmtBytes(item.size) : 'tamanho desconhecido'
        const pt = item.best._ptAudio ? ' · Dublado/PT' : ''
        const resumeNote = item.existing ? ` · ${existingStatusLabel(item.existing.status)}` : ''
        detail = `<span class="travel-src">${esc(item.best.label || 'Fonte')}${esc(pt)}${esc(resumeNote)}</span><span class="travel-size">${esc(size)}</span>`
      }
      return `<button type="button" class="${cls}" data-ep-index="${i}" aria-pressed="${item.checked}" ${disabled ? 'disabled' : ''}>
        <span class="travel-check" aria-hidden="true">${item.status === 'ready' ? check : ''}</span>
        <span class="travel-info">
          <span class="travel-name">${esc(title)}</span>
          <span class="travel-detail">${detail}</span>
        </span>
      </button>`
    }).join('')
    listEl.querySelectorAll('.travel-row[data-ep-index]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (state !== current || current.adding) return
        const idx = Number(btn.dataset.epIndex)
        const item = current.episodes[idx]
        if (!item || item.status !== 'ready') return
        item.checked = !item.checked
        updateUi()
      })
    })
  }

  function renderSettings () {
    const s = current.settings || {}
    const queueBtns = [1, 2, 3, 4].map((n) => `<button type="button" class="fchip ${Number(s.maxActive) === n ? 'active' : ''}" data-set="queue" data-value="${n}" title="Máximo de downloads simultâneos">${n}${n === 1 ? ' por vez' : ''}</button>`).join('')
    let note = ''
    if (s.blocked === 'wifi') note = '<span class="travel-set-note">A fila está aguardando Wi-Fi</span>'
    else if (s.blocked === 'charging') note = '<span class="travel-set-note">A fila está aguardando o carregador</span>'
    settingsEl.innerHTML = `<span class="travel-set-title">Fila</span>${queueBtns}
      <button type="button" class="fchip ${s.wifiOnly ? 'active' : ''}" data-set="wifi" aria-pressed="${Boolean(s.wifiOnly)}">Só no Wi-Fi</button>
      <button type="button" class="fchip ${s.chargingOnly ? 'active' : ''}" data-set="charging" aria-pressed="${Boolean(s.chargingOnly)}">Só carregando</button>${note}`
  }

  function selectedReady () {
    return current.episodes.filter((it) => it.status === 'ready' && it.checked && it.best)
  }

  function updateUi () {
    if (state !== current) return
    renderRows()
    const total = current.episodes.length
    const loading = current.episodes.filter((it) => it.status === 'loading').length
    const ready = current.episodes.filter((it) => it.status === 'ready')
    const selected = selectedReady()
    if (loading > 0) countEl.textContent = `Buscando fontes… ${total - loading}/${total}`
    else countEl.textContent = `${ready.length} de ${total} com fonte · ${selected.length} ${selected.length === 1 ? 'selecionado' : 'selecionados'}`

    let estimate = 0
    let unknown = 0
    const hashes = new Set()
    for (const it of selected) {
      if (it.size) estimate += it.size
      else unknown++
      hashes.add(String(it.best.infoHash || '').toLowerCase())
    }
    let summary = ''
    if (selected.length) {
      summary += `<div class="travel-sum-line"><b>Estimativa: ~${esc(fmtBytes(estimate))}</b>${unknown ? ` <span class="travel-muted">(${unknown} sem tamanho informado)</span>` : ''}`
      if (current.freeBytes > 0) summary += ` <span class="travel-muted">· ${esc(fmtBytes(current.freeBytes))} livres no celular</span>`
      summary += '</div>'
      if (current.freeBytes > 0 && estimate > current.freeBytes) {
        summary += `<div class="travel-warn">Faltam cerca de ${esc(fmtBytes(estimate - current.freeBytes))} para caber no armazenamento. Libere espaço na aba “Baixados” ou desmarque episódios.</div>`
      }
      if (selected.length > 1 && hashes.size < selected.length) {
        summary += '<div class="travel-muted">Episódios do mesmo torrent baixam em sequência (um por vez).</div>'
      }
    } else if (loading < total) {
      summary += '<div class="travel-muted">Marque ao menos um episódio com fonte disponível para baixar.</div>'
    }
    if (current.errors.length) {
      summary += `<div class="travel-warn">${current.errors.map((e) => esc(e)).join('<br>')}</div>`
    }
    summaryEl.innerHTML = summary
    downloadLabel.textContent = current.adding
      ? 'Adicionando à fila…'
      : `Baixar ${selected.length} ${selected.length === 1 ? 'episódio' : 'episódios'}`
    downloadBtn.disabled = current.adding || selected.length === 0
  }

  async function startBatch () {
    if (current.adding) return
    const picked = selectedReady()
    if (!picked.length) return
    current.adding = true
    current.errors = []
    updateUi()
    const items = picked.map((it) => buildOfflineBody({
      media: current.media,
      episode: it.ep,
      season: it.ep.season ?? current.season,
      picked: it.best,
      batch: current.season !== null && current.season !== undefined ? `season-${current.season}` : 'travel'
    }))
    try {
      const res = await api.offlineAddBatch(items)
      if (state !== current) return
      if (!res || !res.ok) throw new Error(res?.error || 'Não foi possível adicionar os downloads.')
      const added = Number(res.added) || 0
      const already = Number(res.already) || 0
      const failed = Array.isArray(res.failed) ? res.failed : []
      if (failed.length) {
        current.errors = failed.slice(0, 6).map((f) => `${f.title || 'Episódio'}${f.subtitle ? ' (' + f.subtitle + ')' : ''}: ${f.error || 'falhou'}`)
      }
      if (added + already > 0) {
        const parts = []
        if (added) parts.push(`${added} ${added === 1 ? 'episódio adicionado' : 'episódios adicionados'} à fila`)
        if (already) parts.push(`${already} já ${already === 1 ? 'estava' : 'estavam'} na fila`)
        if (failed.length) parts.push(`${failed.length} ${failed.length === 1 ? 'falhou' : 'falharam'}`)
        toast(`${parts.join(' · ')} — os downloads continuam em segundo plano na aba “Baixados”.`, failed.length ? '' : 'ok')
        if (!failed.length) {
          closeTravelPlanner()
          return
        }
      }
      current.adding = false
      if (state === current) updateUi()
    } catch (err) {
      if (state !== current) return
      current.adding = false
      const msg = err?.message || 'Não foi possível adicionar os downloads.'
      current.errors = [msg]
      updateUi()
      toast(msg, 'err')
    }
  }
}
