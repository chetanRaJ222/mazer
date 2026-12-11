/**
 * Equipment page (ops-equipment.html): status filter pills, search, sort,
 * and one card per asset. `?status=fault` in the URL pre-selects a filter
 * (the dashboard's status tiles link here that way).
 */
import { api } from '../api.js'
import { equipmentSummary, daysSince, SERVICE_INTERVAL_DAYS } from '../logic.js'
import { $, escapeHtml, formatNumber, formatDate, statusBadge, statusColor, statusLabel, debounce, renderError } from '../ui.js'

const STATUSES = ['running', 'idle', 'maintenance', 'fault']
const STATUS_ORDER = { fault: 0, maintenance: 1, idle: 2, running: 3 }

const params = new URLSearchParams(window.location.search)
const state = {
    equipment: [],
    asOf: new Date(),
    status: STATUSES.includes(params.get('status')) ? params.get('status') : '',
    search: '',
    sort: 'status',
}

async function load() {
    $('#equipment-error').innerHTML = ''
    try {
        const [equipment, overview] = await Promise.all([api.getEquipment(), api.getOverview()])
        state.equipment = equipment
        state.asOf = new Date(overview.meta.generatedAt)
        render()
    } catch (error) {
        console.error(error)
        $('#equipment-grid').innerHTML = ''
        renderError($('#equipment-error'), error, load)
    }
}

const SORTERS = {
    status: (a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.name.localeCompare(b.name),
    utilisation: (a, b) => b.utilisation - a.utilisation,
    service: (a, b) => a.lastService.localeCompare(b.lastService), // oldest service first
    name: (a, b) => a.name.localeCompare(b.name),
}

function visibleEquipment() {
    const needle = state.search.trim().toLowerCase()
    return state.equipment
        .filter((e) => !state.status || e.status === state.status)
        .filter((e) => !needle || [e.name, e.id, e.line, e.type].some((v) => v.toLowerCase().includes(needle)))
        .sort(SORTERS[state.sort])
}

function renderPills() {
    const { counts, total } = equipmentSummary(state.equipment, state.asOf)
    const pill = (value, label, count, color = 'primary') => {
        const active = state.status === value
        return `<button type="button" class="btn btn-sm ${active ? `btn-${color}` : `btn-light-${color}`}"
            data-status="${value}" aria-pressed="${active}">${label} <span class="badge bg-white text-dark ms-1">${count}</span></button>`
    }
    $('#status-pills').innerHTML =
        pill('', 'All', total) + STATUSES.map((s) => pill(s, statusLabel(s), counts[s] || 0, statusColor(s))).join('')
}

function card(e) {
    const days = daysSince(e.lastService, state.asOf)
    const overdue = days > SERVICE_INTERVAL_DAYS
    const utilColor = e.utilisation >= 85 ? 'success' : e.utilisation >= 50 ? 'primary' : 'secondary'
    return `
    <div class="col-12 col-md-6 col-xl-4">
        <article class="card equipment-card is-${e.status}">
            <div class="card-body">
                <div class="d-flex justify-content-between align-items-start gap-2 mb-1">
                    <h5 class="mb-0">${escapeHtml(e.name)}</h5>
                    ${statusBadge(e.status)}
                </div>
                <p class="text-muted small mb-3">${escapeHtml(e.id)} · ${escapeHtml(e.type)} · ${escapeHtml(e.line)}</p>

                <div class="d-flex justify-content-between small mb-1">
                    <span class="text-muted">Utilisation</span><strong>${e.utilisation}%</strong>
                </div>
                <div class="progress mb-3" role="progressbar" aria-label="Utilisation" aria-valuenow="${e.utilisation}" aria-valuemin="0" aria-valuemax="100">
                    <div class="progress-bar bg-${utilColor}" style="width:${e.utilisation}%"></div>
                </div>

                <div class="row g-2 small">
                    <div class="col-4">
                        <div class="text-muted">Temp.</div>
                        <strong>${formatNumber(e.temperatureC)} °C</strong>
                    </div>
                    <div class="col-4">
                        <div class="text-muted">Run hours</div>
                        <strong>${formatNumber(e.runHours)}</strong>
                    </div>
                    <div class="col-4">
                        <div class="text-muted">Last service</div>
                        <strong class="${overdue ? 'text-danger' : ''}" title="${formatDate(e.lastService)}">${days} d ago</strong>
                    </div>
                </div>
                ${
                    overdue
                        ? `<div class="alert alert-light-warning small py-2 px-3 mt-3 mb-0">
                               <i class="bi bi-wrench-adjustable"></i> Service overdue by ${days - SERVICE_INTERVAL_DAYS} days</div>`
                        : ''
                }
            </div>
        </article>
    </div>`
}

function render() {
    renderPills()
    const list = visibleEquipment()
    $('#equipment-grid').innerHTML = list.length
        ? list.map(card).join('')
        : `<div class="col-12"><div class="card"><div class="card-body text-center text-muted py-5">
               <i class="bi bi-funnel fs-3 d-block mb-2"></i>No equipment matches this filter.</div></div></div>`
}

$('#status-pills').addEventListener('click', (e) => {
    const button = e.target.closest('[data-status]')
    if (!button) return
    state.status = button.dataset.status
    const url = new URL(window.location.href)
    state.status ? url.searchParams.set('status', state.status) : url.searchParams.delete('status')
    history.replaceState(null, '', url)
    render()
})

$('#eq-search').addEventListener(
    'input',
    debounce((e) => {
        state.search = e.target.value
        render()
    }, 200)
)

$('#eq-sort').addEventListener('change', (e) => {
    state.sort = e.target.value
    render()
})

load()
