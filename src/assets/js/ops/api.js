/**
 * Data access layer.
 *
 * Pages never call fetch() directly - they call `api.*`. That keeps the UI
 * code identical whether data comes from the bundled data.json (mock mode)
 * or from a real REST server (rest mode). Swapping the backend is a config
 * change, not a rewrite.
 *
 * Both implementations expose the same async methods and return plain
 * objects / arrays.
 */
import { API_CONFIG } from './config.js'

export class ApiError extends Error {
    constructor(message, status = 0) {
        super(message)
        this.name = 'ApiError'
        this.status = status
    }
}

async function request(url, options = {}) {
    let res
    try {
        res = await fetch(url, {
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            ...options,
        })
    } catch (err) {
        throw new ApiError(`Network error while calling ${url}`)
    }
    if (!res.ok) throw new ApiError(`${res.status} ${res.statusText} - ${url}`, res.status)
    if (res.status === 204) return null
    const text = await res.text()
    return text ? JSON.parse(text) : null
}

const clone = (value) => JSON.parse(JSON.stringify(value))
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/* ------------------------------------------------------------------ */
/* Mock backend: data.json + localStorage for batch edits              */
/* ------------------------------------------------------------------ */

let dbPromise = null

function loadDb() {
    if (!dbPromise) {
        dbPromise = request(API_CONFIG.dataUrl)
            .then((data) => {
                // Batches the user has added/edited/deleted survive a reload.
                try {
                    const saved = localStorage.getItem(API_CONFIG.storageKey)
                    if (saved) data.batches = JSON.parse(saved)
                } catch (_) {
                    /* storage unavailable - fall back to the file contents */
                }
                return data
            })
            .catch((err) => {
                dbPromise = null // allow a retry after a failed load
                throw err
            })
    }
    return dbPromise
}

function persistBatches(db) {
    try {
        localStorage.setItem(API_CONFIG.storageKey, JSON.stringify(db.batches))
    } catch (_) {
        /* ignore quota / private-mode errors */
    }
}

/** Run a handler against the in-memory db with simulated latency. */
async function mock(handler) {
    await delay(API_CONFIG.latencyMs)
    if (API_CONFIG.simulateFailure) throw new ApiError('Simulated server error (?fail=1)', 500)
    const db = await loadDb()
    return clone(handler(db))
}

function findBatchIndex(db, id) {
    const index = db.batches.findIndex((b) => b.id === id)
    if (index === -1) throw new ApiError(`Batch ${id} not found`, 404)
    return index
}

const mockApi = {
    getOverview: () => mock((db) => ({ meta: db.meta, user: db.user })),
    getProduction: () => mock((db) => db.production),
    getEquipment: () => mock((db) => db.equipment),
    getAlerts: () => mock((db) => db.alerts),
    getBatches: () => mock((db) => db.batches),

    createBatch: (batch) =>
        mock((db) => {
            if (db.batches.some((b) => b.id === batch.id)) {
                throw new ApiError(`Batch ${batch.id} already exists`, 409)
            }
            db.batches.unshift(batch)
            persistBatches(db)
            return batch
        }),

    updateBatch: (id, changes) =>
        mock((db) => {
            const index = findBatchIndex(db, id)
            db.batches[index] = { ...db.batches[index], ...changes, id }
            persistBatches(db)
            return db.batches[index]
        }),

    deleteBatch: (id) =>
        mock((db) => {
            db.batches.splice(findBatchIndex(db, id), 1)
            persistBatches(db)
            return null
        }),

    /** Throw away local edits and go back to data.json. */
    resetBatches: async () => {
        localStorage.removeItem(API_CONFIG.storageKey)
        dbPromise = null
    },
}

/* ------------------------------------------------------------------ */
/* REST backend (e.g. `npx json-server` on data.json)                  */
/* ------------------------------------------------------------------ */

const base = API_CONFIG.restBaseUrl.replace(/\/$/, '')
const json = (body) => JSON.stringify(body)

const restApi = {
    getOverview: async () => {
        const [meta, user] = await Promise.all([request(`${base}/meta`), request(`${base}/user`)])
        return { meta, user }
    },
    getProduction: () => request(`${base}/production`),
    getEquipment: () => request(`${base}/equipment`),
    getAlerts: () => request(`${base}/alerts`),
    getBatches: () => request(`${base}/batches`),
    createBatch: (batch) => request(`${base}/batches`, { method: 'POST', body: json(batch) }),
    updateBatch: (id, changes) =>
        request(`${base}/batches/${encodeURIComponent(id)}`, { method: 'PATCH', body: json(changes) }),
    deleteBatch: (id) => request(`${base}/batches/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    resetBatches: async () => {
        throw new ApiError('Reset is only available in mock mode')
    },
}

export const api = API_CONFIG.mode === 'rest' ? restApi : mockApi
export const apiMode = API_CONFIG.mode
