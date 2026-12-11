// Unit tests for the pure data logic. Run with: npm test
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
    computeKpis,
    percentChange,
    isImprovement,
    gradeMix,
    equipmentSummary,
    queryBatches,
    validateBatch,
    nextBatchId,
    toCsv,
} from '../src/assets/js/ops/logic.js'

const data = JSON.parse(readFileSync(new URL('../src/assets/static/data/data.json', import.meta.url)))

test('percentChange handles missing or zero baselines', () => {
    assert.equal(percentChange(110, 100), 10)
    assert.equal(percentChange(90, 100), -10)
    assert.equal(percentChange(5, 0), null)
    assert.equal(percentChange(5, null), null)
})

test('isImprovement respects the direction that counts as good', () => {
    assert.equal(isImprovement(5, 'up'), true)
    assert.equal(isImprovement(-5, 'down'), true) // e.g. energy use going down
    assert.equal(isImprovement(5, 'down'), false)
    assert.equal(isImprovement(null, 'up'), null)
})

test('computeKpis sums the selected range and compares with the previous one', () => {
    const production = [
        { date: '2026-01-01', planned: 100, actual: 80, rejectedTonnes: 0, energyKwhPerTonne: 600 },
        { date: '2026-01-02', planned: 100, actual: 100, rejectedTonnes: 10, energyKwhPerTonne: 500 },
    ]
    const kpis = Object.fromEntries(computeKpis(production, 1).map((k) => [k.id, k]))
    assert.equal(kpis.output.value, 100)
    assert.equal(kpis.output.change, 25) // 80 -> 100
    assert.equal(kpis.attainment.value, 100)
    assert.equal(kpis.quality.value, 90)
    assert.equal(kpis.energy.change, -16.7)
})

test('computeKpis has no comparison when history is too short', () => {
    const kpis = computeKpis(data.production, 30)
    assert.ok(kpis.every((k) => k.change === null))
})

test('gradeMix excludes rejected batches and sorts by tonnes', () => {
    const mix = gradeMix([
        { grade: 'A', tonnes: 10, status: 'completed' },
        { grade: 'B', tonnes: 30, status: 'completed' },
        { grade: 'A', tonnes: 5, status: 'completed' },
        { grade: 'B', tonnes: 100, status: 'rejected' },
    ])
    assert.deepEqual(mix, [
        { grade: 'B', tonnes: 30 },
        { grade: 'A', tonnes: 15 },
    ])
})

test('equipmentSummary counts statuses and finds overdue service', () => {
    const today = new Date(data.meta.generatedAt)
    const summary = equipmentSummary(data.equipment, today)
    assert.equal(summary.total, data.equipment.length)
    assert.equal(Object.values(summary.counts).reduce((a, b) => a + b, 0), summary.total)
    assert.ok(summary.overdue.every((e) => (today - new Date(e.lastService)) / 864e5 > 90))
})

test('queryBatches searches, filters, sorts and paginates', () => {
    const all = queryBatches(data.batches, { size: 10 })
    assert.equal(all.total, data.batches.length)
    assert.equal(all.rows.length, 10)

    const sorted = queryBatches(data.batches, { sort: 'tonnes', dir: 'asc', size: 1000 }).rows
    for (let i = 1; i < sorted.length; i++) assert.ok(sorted[i - 1].tonnes <= sorted[i].tonnes)

    const onHold = queryBatches(data.batches, { status: 'on-hold', size: 1000 })
    assert.ok(onHold.rows.every((b) => b.status === 'on-hold'))

    const search = queryBatches(data.batches, { q: data.batches[0].heatNo.toLowerCase() })
    assert.equal(search.rows[0].id, data.batches[0].id)

    const clamped = queryBatches(data.batches, { page: 999, size: 10 })
    assert.equal(clamped.page, clamped.pages)
})

test('validateBatch reports each bad field', () => {
    const good = {
        id: 'B-9000', heatNo: 'H90000', grade: 'EN 8', line: 'Line A', tonnes: 100,
        yieldPct: 95, status: 'completed', operator: 'R. Sharma', startedAt: '2026-12-01T10:00',
    }
    assert.deepEqual(validateBatch(good), {})
    assert.ok(validateBatch(good, ['B-9000']).id)
    const errors = validateBatch({ ...good, id: 'x', tonnes: -1, yieldPct: 120, operator: ' ' })
    assert.deepEqual(Object.keys(errors).sort(), ['id', 'operator', 'tonnes', 'yieldPct'])
})

test('nextBatchId and toCsv', () => {
    assert.equal(nextBatchId([{ id: 'B-10' }, { id: 'B-42' }]), 'B-43')
    const csv = toCsv([{ a: 'x,y', b: 'say "hi"' }], [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }])
    assert.equal(csv, 'A,B\n"x,y","say ""hi"""')
})
