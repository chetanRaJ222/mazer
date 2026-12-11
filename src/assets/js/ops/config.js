/**
 * Runtime configuration for the data layer.
 *
 * Everything can be overridden from the URL so a reviewer can try each mode
 * without touching code:
 *   ?api=rest           -> talk to a real REST server (see README, json-server)
 *   ?api=rest&base=URL  -> ...at a custom base URL
 *   ?fail=1             -> make the mock API fail, to see the error state
 *   ?latency=1500       -> slow the mock API down, to see the loading skeletons
 */
const params = new URLSearchParams(window.location.search)

export const API_CONFIG = Object.freeze({
    mode: params.get('api') === 'rest' ? 'rest' : 'mock',
    restBaseUrl: params.get('base') || 'http://localhost:3001',
    dataUrl: 'assets/static/data/data.json',
    latencyMs: Number(params.get('latency') ?? 350),
    simulateFailure: params.get('fail') === '1',
    storageKey: 'forgeops.batches.v1',
})
