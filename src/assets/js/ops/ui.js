/**
 * Small DOM / formatting helpers shared by the pages.
 */

export const $ = (selector, root = document) => root.querySelector(selector)
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)]

/** Escape text before putting it into an HTML string (data may come from a server). */
export function escapeHtml(value) {
    return String(value ?? '').replace(
        /[&<>"']/g,
        (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]
    )
}

const numberFormat = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 1 })
export const formatNumber = (n) => numberFormat.format(Number(n) || 0)

export function formatDate(iso, withTime = false) {
    const date = new Date(iso)
    if (Number.isNaN(date.getTime())) return '—'
    return date.toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        ...(withTime ? { hour: '2-digit', minute: '2-digit', hour12: false } : { year: 'numeric' }),
    })
}

/** "5 min ago", "3 h ago", "2 d ago" relative to `now`. */
export function timeAgo(iso, now = new Date()) {
    const minutes = Math.round((now - new Date(iso)) / 60000)
    if (minutes < 1) return 'just now'
    if (minutes < 60) return `${minutes} min ago`
    const hours = Math.round(minutes / 60)
    if (hours < 24) return `${hours} h ago`
    return `${Math.round(hours / 24)} d ago`
}

export function debounce(fn, wait = 250) {
    let timer
    return (...args) => {
        clearTimeout(timer)
        timer = setTimeout(() => fn(...args), wait)
    }
}

/* Status -> Bootstrap colour + label. One place, used by every page. */
const STATUS_STYLES = {
    completed: ['success', 'Completed'],
    'in-progress': ['primary', 'In progress'],
    'on-hold': ['warning', 'On hold'],
    rejected: ['danger', 'Rejected'],
    running: ['success', 'Running'],
    idle: ['secondary', 'Idle'],
    maintenance: ['warning', 'Maintenance'],
    fault: ['danger', 'Fault'],
}

export const statusColor = (status) => (STATUS_STYLES[status] || ['secondary'])[0]
export const statusLabel = (status) => (STATUS_STYLES[status] || [null, status])[1]

export function statusBadge(status) {
    return `<span class="badge status-badge bg-${statusColor(status)}-subtle text-${statusColor(status)}-emphasis">
        <span class="status-dot bg-${statusColor(status)}"></span>${escapeHtml(statusLabel(status))}</span>`
}

/** Error card with a retry button, used when an API call fails. */
export function renderError(container, error, onRetry) {
    container.innerHTML = `
        <div class="alert alert-light-danger d-flex flex-column flex-sm-row align-items-sm-center gap-3 mb-0" role="alert">
            <i class="bi bi-exclamation-triangle-fill fs-4"></i>
            <div class="flex-grow-1">
                <strong>Couldn't load data.</strong>
                <div class="small">${escapeHtml(error.message)}</div>
            </div>
            <button type="button" class="btn btn-sm btn-danger" data-retry>
                <i class="bi bi-arrow-clockwise"></i> Retry
            </button>
        </div>`
    $('[data-retry]', container).addEventListener('click', onRetry)
}

/** Show a Bootstrap toast in the shared toast container. */
export function toast(message, variant = 'success') {
    let host = $('#ops-toasts')
    if (!host) {
        host = document.createElement('div')
        host.id = 'ops-toasts'
        host.className = 'toast-container position-fixed bottom-0 end-0 p-3'
        document.body.appendChild(host)
    }
    const el = document.createElement('div')
    el.className = `toast align-items-center text-bg-${variant} border-0`
    el.setAttribute('role', 'status')
    el.setAttribute('aria-live', 'polite')
    el.innerHTML = `<div class="d-flex"><div class="toast-body">${escapeHtml(message)}</div>
        <button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast" aria-label="Close"></button></div>`
    host.appendChild(el)
    el.addEventListener('hidden.bs.toast', () => el.remove())
    new window.bootstrap.Toast(el, { delay: 3000 }).show()
}

/** Ask for confirmation using a Bootstrap modal. Resolves true/false. */
export function confirmDialog({ title, body, confirmText = 'Confirm', variant = 'danger' }) {
    return new Promise((resolve) => {
        const el = document.createElement('div')
        el.className = 'modal fade'
        el.tabIndex = -1
        el.innerHTML = `
            <div class="modal-dialog modal-dialog-centered">
                <div class="modal-content">
                    <div class="modal-header"><h5 class="modal-title">${escapeHtml(title)}</h5>
                        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button></div>
                    <div class="modal-body">${escapeHtml(body)}</div>
                    <div class="modal-footer">
                        <button type="button" class="btn btn-light-secondary" data-bs-dismiss="modal">Cancel</button>
                        <button type="button" class="btn btn-${variant}" data-confirm>${escapeHtml(confirmText)}</button>
                    </div>
                </div>
            </div>`
        document.body.appendChild(el)
        const modal = new window.bootstrap.Modal(el)
        let confirmed = false
        $('[data-confirm]', el).addEventListener('click', () => {
            confirmed = true
            modal.hide()
        })
        el.addEventListener('hidden.bs.modal', () => {
            modal.dispose()
            el.remove()
            resolve(confirmed)
        })
        modal.show()
    })
}

/** Theme-aware colours for charts, read from Bootstrap's CSS variables. */
export function chartTheme() {
    const css = getComputedStyle(document.documentElement)
    const dark = document.documentElement.getAttribute('data-bs-theme') === 'dark'
    return {
        mode: dark ? 'dark' : 'light',
        primary: css.getPropertyValue('--bs-primary').trim() || '#0b6e8a',
        accent: '#f08c2e',
        muted: dark ? '#64748b' : '#cbd5e1',
        text: dark ? '#c2c8d6' : '#5b6474',
        grid: dark ? '#2f3646' : '#eef1f5',
    }
}

/** Call `callback` whenever the user switches light/dark mode. */
export function onThemeChange(callback) {
    new MutationObserver(callback).observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-bs-theme'],
    })
}
