/**
 * Pure functions: no DOM, no fetch. Everything the UI shows that is
 * *derived* from raw data is computed here, so it can be unit-tested
 * with `npm test` (see tests/logic.test.mjs).
 */

export const SERVICE_INTERVAL_DAYS = 90
const DAY_MS = 24 * 60 * 60 * 1000

const sum = (list, key) => list.reduce((total, item) => total + (Number(item[key]) || 0), 0)
const round = (value, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits

/** Percentage change from `previous` to `current`, or null if not comparable. */
export function percentChange(current, previous) {
    if (previous === null || previous === undefined || previous === 0) return null
    return round(((current - previous) / previous) * 100, 1)
}

function summarise(days) {
    const actual = sum(days, 'actual')
    const planned = sum(days, 'planned')
    const rejected = sum(days, 'rejectedTonnes')
    return {
        output: actual,
        attainment: planned ? round((actual / planned) * 100) : 0,
        quality: actual ? round((1 - rejected / actual) * 100) : 0,
        energy: days.length ? round(sum(days, 'energyKwhPerTonne') / days.length) : 0,
    }
}

/**
 * KPI cards for the last `rangeDays` days, each compared with the
 * equally long period before it (when the data goes back that far).
 */
export function computeKpis(production, rangeDays) {
    const sorted = [...production].sort((a, b) => a.date.localeCompare(b.date))
    const current = summarise(sorted.slice(-rangeDays))
    const previousDays = sorted.slice(-2 * rangeDays, -rangeDays)
    const previous = previousDays.length === rangeDays ? summarise(previousDays) : null

    const kpi = (id, label, unit, icon, color, goodWhen) => ({
        id,
        label,
        unit,
        icon,
        color,
        goodWhen,
        value: current[id],
        change: previous ? percentChange(current[id], previous[id]) : null,
    })

    return [
        kpi('output', 'Output', 't', 'bi-box-seam', 'blue', 'up'),
        kpi('attainment', 'Plan attainment', '%', 'bi-bullseye', 'green', 'up'),
        kpi('quality', 'First-pass quality', '%', 'bi-patch-check', 'purple', 'up'),
        kpi('energy', 'Energy intensity', 'kWh/t', 'bi-lightning-charge', 'red', 'down'),
    ]
}

/** Is a change in this direction good news? Used to colour the delta badge. */
export function isImprovement(change, goodWhen) {
    if (change === null || change === 0) return null
    return goodWhen === 'up' ? change > 0 : change < 0
}

/** Tonnes per steel grade, largest first. Rejected batches excluded. */
export function gradeMix(batches) {
    const totals = new Map()
    for (const batch of batches) {
        if (batch.status === 'rejected') continue
        totals.set(batch.grade, (totals.get(batch.grade) || 0) + Number(batch.tonnes))
    }
    return [...totals.entries()]
        .map(([grade, tonnes]) => ({ grade, tonnes: round(tonnes) }))
        .sort((a, b) => b.tonnes - a.tonnes)
}

export function daysSince(isoDate, today = new Date()) {
    return Math.floor((today - new Date(isoDate)) / DAY_MS)
}

/** Status counts plus the list of assets past their service interval. */
export function equipmentSummary(equipment, today = new Date()) {
    const counts = { running: 0, idle: 0, maintenance: 0, fault: 0 }
    for (const item of equipment) counts[item.status] = (counts[item.status] || 0) + 1
    const overdue = equipment.filter((e) => daysSince(e.lastService, today) > SERVICE_INTERVAL_DAYS)
    const running = equipment.filter((e) => e.status === 'running')
    const avgUtilisation = running.length ? round(sum(running, 'utilisation') / running.length) : 0
    return { total: equipment.length, counts, overdue, avgUtilisation }
}

/* ------------------------------------------------------------------ */
/* Table querying: search -> filter -> sort -> paginate                */
/* ------------------------------------------------------------------ */

export const DEFAULT_QUERY = Object.freeze({
    q: '',
    status: '',
    grade: '',
    line: '',
    sort: 'startedAt',
    dir: 'desc',
    page: 1,
    size: 10,
})

const SEARCH_FIELDS = ['id', 'heatNo', 'grade', 'operator', 'line']

export function queryBatches(batches, query = {}) {
    const q = { ...DEFAULT_QUERY, ...query }
    const needle = q.q.trim().toLowerCase()

    const filtered = batches.filter(
        (b) =>
            (!needle || SEARCH_FIELDS.some((f) => String(b[f]).toLowerCase().includes(needle))) &&
            (!q.status || b.status === q.status) &&
            (!q.grade || b.grade === q.grade) &&
            (!q.line || b.line === q.line)
    )

    const direction = q.dir === 'asc' ? 1 : -1
    const sorted = [...filtered].sort((a, b) => {
        const x = a[q.sort]
        const y = b[q.sort]
        if (typeof x === 'number' && typeof y === 'number') return (x - y) * direction
        return String(x).localeCompare(String(y), undefined, { numeric: true }) * direction
    })

    const size = Math.max(1, Number(q.size))
    const pages = Math.max(1, Math.ceil(sorted.length / size))
    const page = Math.min(Math.max(1, Number(q.page)), pages)
    const start = (page - 1) * size

    return {
        rows: sorted.slice(start, start + size),
        total: sorted.length,
        totalTonnes: round(sum(sorted, 'tonnes')),
        page,
        pages,
        from: sorted.length ? start + 1 : 0,
        to: Math.min(start + size, sorted.length),
    }
}

/** Distinct, sorted values of a field - used to build filter dropdowns. */
export function distinct(list, key) {
    return [...new Set(list.map((item) => item[key]))].sort()
}

/* ------------------------------------------------------------------ */
/* Validation for the batch form                                       */
/* ------------------------------------------------------------------ */

export const BATCH_STATUSES = ['in-progress', 'completed', 'on-hold', 'rejected']

/** Returns { field: message } for every invalid field; empty object = valid. */
export function validateBatch(batch, existingIds = []) {
    const errors = {}
    if (!/^B-\d{3,}$/.test(batch.id || '')) errors.id = 'Use the format B-1234.'
    else if (existingIds.includes(batch.id)) errors.id = 'A batch with this ID already exists.'
    if (!/^H\d{4,}$/.test(batch.heatNo || '')) errors.heatNo = 'Use the format H12345.'
    if (!batch.grade) errors.grade = 'Choose a grade.'
    if (!batch.line) errors.line = 'Choose a line.'
    const tonnes = Number(batch.tonnes)
    if (!Number.isFinite(tonnes) || tonnes <= 0 || tonnes > 400) errors.tonnes = 'Enter 0–400 tonnes.'
    const yieldPct = Number(batch.yieldPct)
    if (!Number.isFinite(yieldPct) || yieldPct < 0 || yieldPct > 100) errors.yieldPct = 'Enter 0–100%.'
    if (!BATCH_STATUSES.includes(batch.status)) errors.status = 'Choose a status.'
    if (!batch.operator || !batch.operator.trim()) errors.operator = 'Operator is required.'
    if (!batch.startedAt || Number.isNaN(new Date(batch.startedAt).getTime())) errors.startedAt = 'Pick a start time.'
    return errors
}

/** Next free batch ID, e.g. B-2659. */
export function nextBatchId(batches) {
    const max = batches.reduce((m, b) => Math.max(m, Number(String(b.id).replace(/\D/g, '')) || 0), 0)
    return `B-${max + 1}`
}

/** CSV text for a list of rows (RFC 4180 quoting). */
export function toCsv(rows, columns) {
    const escape = (value) => {
        const s = String(value ?? '')
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
    }
    const header = columns.map((c) => escape(c.label)).join(',')
    const body = rows.map((row) => columns.map((c) => escape(row[c.key])).join(','))
    return [header, ...body].join('\n')
}
