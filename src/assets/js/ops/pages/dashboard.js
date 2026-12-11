/**
 * Dashboard page (index.html).
 *
 * Flow: load() fetches everything in parallel -> state -> render*() functions
 * write the DOM. Changing the date range only re-renders from state; it does
 * not hit the API again.
 */
import { api, apiMode } from '../api.js'
import { computeKpis, gradeMix, equipmentSummary, isImprovement } from '../logic.js'
import {
    $,
    $$,
    escapeHtml,
    formatNumber,
    formatDate,
    timeAgo,
    statusBadge,
    statusColor,
    statusLabel,
    renderError,
    chartTheme,
    onThemeChange,
} from '../ui.js'

const state = {
    range: 7,
    overview: null,
    production: [],
    batches: [],
    equipment: [],
    alerts: [],
}

const charts = { production: null, grades: null }

/* ---------------------------------------------------------------- */
/* Data                                                              */
/* ---------------------------------------------------------------- */

async function load() {
    $('#dashboard-error').innerHTML = ''
    $('#refresh-btn').disabled = true
    try {
        const [overview, production, batches, equipment, alerts] = await Promise.all([
            api.getOverview(),
            api.getProduction(),
            api.getBatches(),
            api.getEquipment(),
            api.getAlerts(),
        ])
        Object.assign(state, { overview, production, batches, equipment, alerts })
        render()
    } catch (error) {
        console.error(error)
        renderError($('#dashboard-error'), error, load)
    } finally {
        $('#refresh-btn').disabled = false
    }
}

/* ---------------------------------------------------------------- */
/* Rendering                                                         */
/* ---------------------------------------------------------------- */

function render() {
    renderHeader()
    renderKpis()
    renderProductionChart()
    renderGradeChart()
    renderLatestBatches()
    renderAlerts()
    renderEquipment()
}

/** Reference "now" = when the data snapshot was generated. */
const asOf = () => new Date(state.overview?.meta?.generatedAt || Date.now())

function renderHeader() {
    const { meta } = state.overview
    $('[data-bind="plant"]').textContent = meta.plant
    $('[data-bind="asOf"]').textContent = `${meta.company} · data as of ${formatDate(meta.generatedAt, true)}`
    $('[data-bind="apiMode"]').textContent = apiMode === 'rest' ? 'Live API' : 'Mock API'
}

function renderKpis() {
    const kpis = computeKpis(state.production, state.range)
    const compareLabel = `vs previous ${state.range} days`

    $('#kpi-row').innerHTML = kpis
        .map((kpi) => {
            const good = isImprovement(kpi.change, kpi.goodWhen)
            const deltaClass = good === null ? 'text-muted' : good ? 'text-success' : 'text-danger'
            const arrow = kpi.change > 0 ? 'bi-arrow-up-right' : kpi.change < 0 ? 'bi-arrow-down-right' : 'bi-dash'
            const delta =
                kpi.change === null
                    ? `<span class="kpi-delta text-muted">No earlier period to compare</span>`
                    : `<span class="kpi-delta ${deltaClass}"><i class="bi ${arrow}"></i> ${Math.abs(kpi.change)}%</span>
                       <span class="text-muted small d-none d-sm-inline"> ${compareLabel}</span>`
            return `
            <div class="col-6 col-xl-3">
                <div class="card kpi-card kpi-${kpi.color}">
                    <div class="card-body">
                        <div class="d-flex justify-content-between align-items-start mb-3">
                            <h6 class="text-muted font-semibold mb-0">${escapeHtml(kpi.label)}</h6>
                            <span class="kpi-icon"><i class="bi ${kpi.icon}"></i></span>
                        </div>
                        <p class="kpi-value">${formatNumber(kpi.value)}<span class="kpi-unit">${kpi.unit}</span></p>
                        <div class="mt-1">${delta}</div>
                    </div>
                </div>
            </div>`
        })
        .join('')
}

function productionOptions() {
    const theme = chartTheme()
    const days = [...state.production].sort((a, b) => a.date.localeCompare(b.date)).slice(-state.range)
    return {
        chart: {
            type: 'line',
            height: 320,
            toolbar: { show: false },
            foreColor: theme.text,
            background: 'transparent',
            fontFamily: 'inherit',
        },
        theme: { mode: theme.mode },
        series: [
            { name: 'Actual', type: 'column', data: days.map((d) => d.actual) },
            { name: 'Plan', type: 'line', data: days.map((d) => d.planned) },
        ],
        colors: [theme.primary, theme.accent],
        stroke: { width: [0, 3], curve: 'stepline', dashArray: [0, 5] },
        plotOptions: { bar: { columnWidth: state.range > 14 ? '70%' : '45%', borderRadius: 3 } },
        dataLabels: { enabled: false },
        grid: { borderColor: theme.grid, strokeDashArray: 4 },
        xaxis: {
            categories: days.map((d) => formatDate(d.date).slice(0, 6)),
            labels: { rotate: -45, hideOverlappingLabels: true },
            tickAmount: state.range > 14 ? 10 : undefined,
        },
        yaxis: { min: 0, labels: { formatter: (v) => formatNumber(Math.round(v)) } },
        tooltip: { shared: true, intersect: false, y: { formatter: (v) => `${formatNumber(v)} t` } },
        legend: { position: 'top', horizontalAlign: 'right' },
    }
}

function renderProductionChart() {
    const el = $('#chart-production')
    if (charts.production) return charts.production.updateOptions(productionOptions())
    el.innerHTML = ''
    charts.production = new ApexCharts(el, productionOptions())
    charts.production.render()
}

function gradeOptions() {
    const theme = chartTheme()
    const mix = gradeMix(state.batches)
    return {
        chart: { type: 'donut', height: 320, foreColor: theme.text, background: 'transparent', fontFamily: 'inherit' },
        theme: { mode: theme.mode },
        series: mix.map((m) => m.tonnes),
        labels: mix.map((m) => m.grade),
        colors: [theme.primary, theme.accent, '#1f9d6b', '#7c5cd6', '#e0604f', '#64748b', '#0ea5e9', '#a16207'],
        stroke: { colors: [theme.mode === 'dark' ? '#1e1e2d' : '#fff'] },
        legend: { position: 'bottom' },
        dataLabels: { enabled: false },
        tooltip: { y: { formatter: (v) => `${formatNumber(v)} t` } },
        plotOptions: {
            pie: {
                donut: {
                    size: '68%',
                    labels: {
                        show: true,
                        total: { show: true, label: 'Total', formatter: (w) => `${formatNumber(w.globals.seriesTotals.reduce((a, b) => a + b, 0))} t` },
                    },
                },
            },
        },
    }
}

function renderGradeChart() {
    const el = $('#chart-grades')
    if (charts.grades) return charts.grades.updateOptions(gradeOptions())
    el.innerHTML = ''
    charts.grades = new ApexCharts(el, gradeOptions())
    charts.grades.render()
}

function renderLatestBatches() {
    const latest = [...state.batches].sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, 6)
    $('#latest-batches').innerHTML = latest.length
        ? latest
              .map(
                  (b) => `
            <tr>
                <td><span class="fw-bold">${escapeHtml(b.id)}</span>
                    <div class="text-muted small">${formatDate(b.startedAt, true)}</div></td>
                <td>${escapeHtml(b.grade)}</td>
                <td class="d-none d-md-table-cell">${escapeHtml(b.line)}</td>
                <td class="text-end">${formatNumber(b.tonnes)}</td>
                <td>${statusBadge(b.status)}</td>
            </tr>`
              )
              .join('')
        : `<tr><td colspan="5" class="text-center text-muted py-4">No batches yet.</td></tr>`
}

const ALERT_ICONS = { danger: 'bi-x-octagon', warning: 'bi-exclamation-triangle', info: 'bi-info-circle' }

function renderAlerts() {
    const feed = $('#alert-feed')
    const count = $('#alert-count')
    count.hidden = state.alerts.length === 0
    count.textContent = state.alerts.length

    if (!state.alerts.length) {
        feed.innerHTML = `<p class="text-muted text-center py-4 mb-0"><i class="bi bi-check2-circle fs-3 d-block mb-2"></i>All clear.</p>`
        return
    }
    feed.innerHTML = state.alerts
        .map(
            (a) => `
        <div class="alert-item" data-alert-id="${escapeHtml(a.id)}">
            <span class="alert-icon bg-${a.level}-subtle text-${a.level}-emphasis"><i class="bi ${ALERT_ICONS[a.level] || 'bi-bell'}"></i></span>
            <div class="flex-grow-1 min-w-0">
                <div class="d-flex justify-content-between gap-2">
                    <h6 class="mb-1">${escapeHtml(a.title)}</h6>
                    <small class="text-muted text-nowrap">${timeAgo(a.time, asOf())}</small>
                </div>
                <p class="small text-muted mb-0">${escapeHtml(a.message)}</p>
            </div>
            <button type="button" class="btn-close btn-sm ms-1" aria-label="Dismiss alert" data-dismiss-alert></button>
        </div>`
        )
        .join('')
}

function renderEquipment() {
    const summary = equipmentSummary(state.equipment, asOf())
    const tiles = ['running', 'idle', 'maintenance', 'fault']
        .map(
            (status) => `
        <div class="col-6 col-md-3">
            <a class="summary-tile d-block text-reset text-decoration-none" href="ops-equipment.html?status=${status}">
                <div class="d-flex align-items-center gap-2 mb-2">
                    <span class="status-dot bg-${statusColor(status)}"></span>
                    <span class="text-muted small fw-semibold">${statusLabel(status)}</span>
                </div>
                <div class="count">${summary.counts[status] || 0}<span class="text-muted fs-6 fw-normal"> / ${summary.total}</span></div>
            </a>
        </div>`
        )
        .join('')

    const overdue = summary.overdue.length
        ? `<div class="alert alert-light-warning d-flex align-items-center gap-2 mt-3 mb-0 py-2">
               <i class="bi bi-wrench-adjustable"></i>
               <span><strong>${summary.overdue.length} overdue for service:</strong>
               ${summary.overdue.map((e) => escapeHtml(e.name)).join(', ')}</span></div>`
        : ''

    $('#equipment-summary').innerHTML = `
        <div class="row g-3 equipment-summary">${tiles}</div>
        <p class="text-muted small mt-3 mb-0">Average utilisation of running assets: <strong>${summary.avgUtilisation}%</strong></p>
        ${overdue}`
}

/* ---------------------------------------------------------------- */
/* Events                                                            */
/* ---------------------------------------------------------------- */

$$('#range-picker input').forEach((input) =>
    input.addEventListener('change', (e) => {
        state.range = Number(e.target.value)
        if (!state.overview) return
        renderKpis()
        renderProductionChart()
    })
)

$('#refresh-btn').addEventListener('click', load)

// Event delegation: one listener handles every "dismiss" button.
$('#alert-feed').addEventListener('click', (e) => {
    const button = e.target.closest('[data-dismiss-alert]')
    if (!button) return
    const id = button.closest('[data-alert-id]').dataset.alertId
    state.alerts = state.alerts.filter((a) => a.id !== id)
    renderAlerts()
})

// Charts don't read CSS, so re-theme them when dark mode is toggled.
onThemeChange(() => {
    if (!state.overview) return
    renderProductionChart()
    renderGradeChart()
})

load()
