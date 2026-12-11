/**
 * Production Batches page (ops-batches.html).
 *
 * - Table state (search, filters, sort, page) lives in `state.query` and is
 *   mirrored to the URL, so a filtered view can be bookmarked or shared.
 * - Filtering/sorting/paging is done by the pure `queryBatches()` function.
 * - Create / update / delete go through `api.*`, then the list is re-fetched.
 */
import { api, apiMode } from '../api.js'
import {
    DEFAULT_QUERY,
    BATCH_STATUSES,
    queryBatches,
    distinct,
    validateBatch,
    nextBatchId,
    toCsv,
} from '../logic.js'
import {
    $,
    $$,
    escapeHtml,
    formatNumber,
    formatDate,
    statusBadge,
    statusLabel,
    debounce,
    renderError,
    toast,
    confirmDialog,
} from '../ui.js'

const state = {
    batches: [],
    query: readQueryFromUrl(),
    editingId: null, // null = creating a new batch
}

const filtersForm = $('#filters')
const modalEl = $('#batch-modal')
const modal = new window.bootstrap.Modal(modalEl)
const form = $('#batch-form')

/* ---------------------------------------------------------------- */
/* URL <-> state                                                     */
/* ---------------------------------------------------------------- */

function readQueryFromUrl() {
    const params = new URLSearchParams(window.location.search)
    const query = { ...DEFAULT_QUERY }
    for (const key of Object.keys(DEFAULT_QUERY)) {
        if (params.has(key)) query[key] = typeof DEFAULT_QUERY[key] === 'number' ? Number(params.get(key)) : params.get(key)
    }
    return query
}

function writeQueryToUrl() {
    const params = new URLSearchParams(window.location.search)
    for (const [key, value] of Object.entries(state.query)) {
        if (value === DEFAULT_QUERY[key] || value === '') params.delete(key)
        else params.set(key, value)
    }
    const qs = params.toString()
    history.replaceState(null, '', qs ? `?${qs}` : window.location.pathname)
}

function setQuery(changes) {
    state.query = { ...state.query, ...changes }
    writeQueryToUrl()
    renderTable()
}

/* ---------------------------------------------------------------- */
/* Data                                                              */
/* ---------------------------------------------------------------- */

async function load() {
    $('#table-error').innerHTML = ''
    try {
        state.batches = await api.getBatches()
        populateFilterOptions()
        renderTable()
    } catch (error) {
        console.error(error)
        $('#batch-rows').innerHTML = ''
        renderError($('#table-error'), error, load)
    }
}

/* ---------------------------------------------------------------- */
/* Rendering                                                         */
/* ---------------------------------------------------------------- */

function fillSelect(select, values, { includeAll = true, label = (v) => v } = {}) {
    const current = select.value
    select.innerHTML =
        (includeAll ? '<option value="">All</option>' : '') +
        values.map((v) => `<option value="${escapeHtml(v)}">${escapeHtml(label(v))}</option>`).join('')
    if (values.includes(current)) select.value = current
}

function populateFilterOptions() {
    const grades = distinct(state.batches, 'grade')
    const lines = distinct(state.batches, 'line')
    fillSelect($('#f-status'), BATCH_STATUSES, { label: statusLabel })
    fillSelect($('#f-grade'), grades)
    fillSelect($('#f-line'), lines)
    fillSelect($('#b-status'), BATCH_STATUSES, { includeAll: false, label: statusLabel })
    fillSelect($('#b-grade'), grades, { includeAll: false })
    fillSelect($('#b-line'), lines, { includeAll: false })
    $('#operator-list').innerHTML = distinct(state.batches, 'operator')
        .map((o) => `<option value="${escapeHtml(o)}">`)
        .join('')

    // Reflect the current query in the controls (e.g. after loading from URL).
    $('#f-q').value = state.query.q
    $('#f-status').value = state.query.status
    $('#f-grade').value = state.query.grade
    $('#f-line').value = state.query.line
    $('#page-size').value = String(state.query.size)
}

function yieldCell(value) {
    const color = value >= 95 ? 'success' : value >= 90 ? 'warning' : 'danger'
    return `<div class="d-flex align-items-center gap-2">
        <span>${value}%</span>
        <div class="progress yield-bar" role="presentation"><div class="progress-bar bg-${color}" style="width:${value}%"></div></div>
    </div>`
}

function renderTable() {
    const result = queryBatches(state.batches, state.query)
    // queryBatches clamps the page (e.g. after deleting the last row on a page).
    if (result.page !== state.query.page) state.query.page = result.page

    $('#batch-rows').innerHTML = result.rows.length
        ? result.rows
              .map(
                  (b) => `
        <tr>
            <td class="fw-bold">${escapeHtml(b.id)}</td>
            <td class="d-none d-lg-table-cell mono">${escapeHtml(b.heatNo)}</td>
            <td>${escapeHtml(b.grade)}<div class="small text-muted d-md-none">${escapeHtml(b.line)}</div></td>
            <td class="d-none d-md-table-cell">${escapeHtml(b.line)}</td>
            <td class="text-end">${formatNumber(b.tonnes)}</td>
            <td class="d-none d-md-table-cell">${yieldCell(b.yieldPct)}</td>
            <td>${statusBadge(b.status)}</td>
            <td class="d-none d-xl-table-cell text-nowrap">${formatDate(b.startedAt, true)}
                <div class="small text-muted">${escapeHtml(b.operator)}</div></td>
            <td class="text-end text-nowrap">
                <button type="button" class="btn btn-sm btn-light-primary" data-action="edit" data-id="${escapeHtml(b.id)}" aria-label="Edit ${escapeHtml(b.id)}">
                    <i class="bi bi-pencil"></i></button>
                <button type="button" class="btn btn-sm btn-light-danger" data-action="delete" data-id="${escapeHtml(b.id)}" aria-label="Delete ${escapeHtml(b.id)}">
                    <i class="bi bi-trash"></i></button>
            </td>
        </tr>`
              )
              .join('')
        : `<tr><td colspan="9" class="text-center text-muted py-5">
                <i class="bi bi-search fs-3 d-block mb-2"></i>No batches match these filters.</td></tr>`

    $('#result-summary').textContent = result.total
        ? `Showing ${result.from}–${result.to} of ${result.total} batches · ${formatNumber(result.totalTonnes)} t`
        : '0 batches'

    renderSortIndicators()
    renderPagination(result)
}

function renderSortIndicators() {
    $$('th[data-sort]').forEach((th) => {
        const active = th.dataset.sort === state.query.sort
        th.setAttribute('aria-sort', active ? (state.query.dir === 'asc' ? 'ascending' : 'descending') : 'none')
    })
}

/** Page numbers with ellipses, e.g. 1 … 4 5 6 … 12 */
function pageWindow(page, pages) {
    const set = new Set([1, pages, page - 1, page, page + 1].filter((p) => p >= 1 && p <= pages))
    const list = [...set].sort((a, b) => a - b)
    return list.flatMap((p, i) => (i && p - list[i - 1] > 1 ? ['…', p] : [p]))
}

function renderPagination({ page, pages }) {
    const item = (label, target, { disabled = false, active = false, aria = '' } = {}) =>
        `<li class="page-item ${disabled ? 'disabled' : ''} ${active ? 'active' : ''}">
            <a class="page-link" href="#" data-page="${target}" ${aria ? `aria-label="${aria}"` : ''} ${active ? 'aria-current="page"' : ''}>${label}</a>
        </li>`

    $('#pagination').innerHTML = [
        item('<i class="bi bi-chevron-left"></i>', page - 1, { disabled: page === 1, aria: 'Previous page' }),
        ...pageWindow(page, pages).map((p) =>
            p === '…'
                ? '<li class="page-item disabled"><span class="page-link">…</span></li>'
                : item(p, p, { active: p === page })
        ),
        item('<i class="bi bi-chevron-right"></i>', page + 1, { disabled: page === pages, aria: 'Next page' }),
    ].join('')
}

/* ---------------------------------------------------------------- */
/* Add / edit form                                                   */
/* ---------------------------------------------------------------- */

function nowForInput() {
    const d = new Date()
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset())
    return d.toISOString().slice(0, 16)
}

function openForm(batch = null) {
    state.editingId = batch?.id ?? null
    form.reset()
    clearErrors()
    const values = batch ?? {
        id: nextBatchId(state.batches),
        heatNo: '',
        grade: $('#b-grade').options[0]?.value ?? '',
        line: $('#b-line').options[0]?.value ?? '',
        status: 'in-progress',
        tonnes: '',
        yieldPct: '',
        operator: '',
        startedAt: nowForInput(),
    }
    for (const [key, value] of Object.entries(values)) {
        if (form.elements[key]) form.elements[key].value = value
    }
    form.elements.id.readOnly = Boolean(batch)
    $('#batch-modal-title').textContent = batch ? `Edit ${batch.id}` : 'New batch'
    modal.show()
}

function readForm() {
    const data = Object.fromEntries(new FormData(form).entries())
    return {
        ...data,
        id: data.id.trim().toUpperCase(),
        heatNo: data.heatNo.trim().toUpperCase(),
        operator: data.operator.trim(),
        tonnes: data.tonnes === '' ? NaN : Number(data.tonnes),
        yieldPct: data.yieldPct === '' ? NaN : Number(data.yieldPct),
    }
}

function clearErrors() {
    $$('.is-invalid', form).forEach((el) => el.classList.remove('is-invalid'))
}

function showErrors(errors) {
    clearErrors()
    for (const [field, message] of Object.entries(errors)) {
        const input = form.elements[field]
        if (!input) continue
        input.classList.add('is-invalid')
        const feedback = input.closest('[class*="col-"]').querySelector('.invalid-feedback')
        if (feedback) feedback.textContent = message
    }
    form.querySelector('.is-invalid')?.focus()
}

async function submitForm(event) {
    event.preventDefault()
    const batch = readForm()
    const otherIds = state.batches.map((b) => b.id).filter((id) => id !== state.editingId)
    const errors = validateBatch(batch, otherIds)
    if (Object.keys(errors).length) return showErrors(errors)

    const saveBtn = $('#batch-save')
    saveBtn.disabled = true
    $('.spinner-border', saveBtn).hidden = false
    try {
        if (state.editingId) {
            const { id, ...changes } = batch
            await api.updateBatch(state.editingId, changes)
            toast(`Batch ${state.editingId} updated`)
        } else {
            await api.createBatch(batch)
            toast(`Batch ${batch.id} created`)
        }
        modal.hide()
        await load()
    } catch (error) {
        toast(error.message, 'danger')
    } finally {
        saveBtn.disabled = false
        $('.spinner-border', saveBtn).hidden = true
    }
}

async function deleteBatch(id) {
    const ok = await confirmDialog({
        title: `Delete ${id}?`,
        body: 'This removes the batch from the list. This cannot be undone.',
        confirmText: 'Delete',
    })
    if (!ok) return
    try {
        await api.deleteBatch(id)
        toast(`Batch ${id} deleted`)
        await load()
    } catch (error) {
        toast(error.message, 'danger')
    }
}

/* ---------------------------------------------------------------- */
/* Export                                                            */
/* ---------------------------------------------------------------- */

const CSV_COLUMNS = [
    { key: 'id', label: 'Batch' },
    { key: 'heatNo', label: 'Heat no.' },
    { key: 'grade', label: 'Grade' },
    { key: 'line', label: 'Line' },
    { key: 'tonnes', label: 'Tonnes' },
    { key: 'yieldPct', label: 'Yield %' },
    { key: 'status', label: 'Status' },
    { key: 'operator', label: 'Operator' },
    { key: 'startedAt', label: 'Started at' },
]

function exportCsv() {
    // Export everything that matches the current filters, not just this page.
    const { rows } = queryBatches(state.batches, { ...state.query, page: 1, size: Number.MAX_SAFE_INTEGER })
    const blob = new Blob([toCsv(rows, CSV_COLUMNS)], { type: 'text/csv;charset=utf-8' })
    const link = Object.assign(document.createElement('a'), {
        href: URL.createObjectURL(blob),
        download: `batches-${new Date().toISOString().slice(0, 10)}.csv`,
    })
    link.click()
    URL.revokeObjectURL(link.href)
    toast(`Exported ${rows.length} batches`)
}

/* ---------------------------------------------------------------- */
/* Events                                                            */
/* ---------------------------------------------------------------- */

const onSearch = debounce((value) => setQuery({ q: value, page: 1 }), 250)
$('#f-q').addEventListener('input', (e) => onSearch(e.target.value))

;['status', 'grade', 'line'].forEach((key) =>
    $(`#f-${key}`).addEventListener('change', (e) => setQuery({ [key]: e.target.value, page: 1 }))
)

filtersForm.addEventListener('reset', () =>
    // Let the browser clear the inputs first, then reset the query.
    setTimeout(() => setQuery({ q: '', status: '', grade: '', line: '', page: 1 }))
)

$('#page-size').addEventListener('change', (e) => setQuery({ size: Number(e.target.value), page: 1 }))

$$('th[data-sort]').forEach((th) => {
    th.tabIndex = 0
    const sort = () => {
        const key = th.dataset.sort
        const dir = state.query.sort === key && state.query.dir === 'asc' ? 'desc' : 'asc'
        setQuery({ sort: key, dir, page: 1 })
    }
    th.addEventListener('click', sort)
    th.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            sort()
        }
    })
})

$('#pagination').addEventListener('click', (e) => {
    const link = e.target.closest('[data-page]')
    if (!link) return
    e.preventDefault()
    if (link.parentElement.classList.contains('disabled')) return
    setQuery({ page: Number(link.dataset.page) })
})

$('#batch-rows').addEventListener('click', (e) => {
    const button = e.target.closest('[data-action]')
    if (!button) return
    const batch = state.batches.find((b) => b.id === button.dataset.id)
    if (button.dataset.action === 'edit') openForm(batch)
    if (button.dataset.action === 'delete') deleteBatch(batch.id)
})

$('#new-batch-btn').addEventListener('click', () => openForm())
$('#export-btn').addEventListener('click', exportCsv)
form.addEventListener('submit', submitForm)
modalEl.addEventListener('shown.bs.modal', () => form.querySelector('input:not([readonly])')?.focus())

if (apiMode === 'mock') {
    $('#mock-note').hidden = false
    $('#reset-data').addEventListener('click', async (e) => {
        e.preventDefault()
        await api.resetBatches()
        toast('Restored the original sample data', 'info')
        await load()
    })
}

load()
