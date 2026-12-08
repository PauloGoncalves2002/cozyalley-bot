const test = require('node:test')
const assert = require('node:assert/strict')
const { buildTimeline, bucketStart } = require('../lib/timeline')

const d = (s) => new Date(`${s}T00:00:00Z`)
const MAIN = '100000000000000001'
const ALT = '100000000000000002'
const OTHER = '100000000000000003'

test('weeks start on Monday and months on the 1st (UTC)', () => {
    assert.equal(new Date(bucketStart(d('2024-05-15').getTime() + 5e6, 'week')).toISOString(), '2024-05-13T00:00:00.000Z')
    assert.equal(new Date(bucketStart(d('2024-05-15').getTime(), 'month')).toISOString(), '2024-05-01T00:00:00.000Z')
    assert.equal(new Date(bucketStart(d('2024-05-19').getTime(), 'week')).toISOString(), '2024-05-13T00:00:00.000Z')
})

test('secondary accounts count as their main: one active member, no extra join', () => {
    const users = [
        { discordId: MAIN, firstJoin: d('2024-01-03') },
        { discordId: ALT, accFrom: MAIN, firstJoin: d('2024-02-10') },
        { discordId: OTHER, firstJoin: d('2024-02-20') },
    ]
    const daily = [
        { u: MAIN, day: d('2024-03-04'), n: { mainChat: 3 }, callMs: 0 },
        { u: ALT, day: d('2024-03-05'), n: { games: 2 }, callMs: 7_200_000 },
    ]
    const t = buildTimeline({ users, daily, logStart: d('2024-03-01'), serverStart: d('2023-12-20'), now: d('2024-03-31').getTime(), bucket: 'month' })
    assert.deepEqual(t.buckets.map((b) => new Date(b.t).toISOString().slice(0, 7)), ['2023-12', '2024-01', '2024-02', '2024-03'])
    const [dec, jan, feb, mar] = t.buckets
    assert.equal(dec.joins, 0)
    assert.equal(jan.joins, 1)
    assert.equal(feb.joins, 1) // OTHER only, not the secondary account
    assert.equal(mar.members, 2)
    assert.equal(mar.active, 1)
    assert.equal(mar.messages, 5)
    assert.equal(mar.callHours, 2)
    // each member's own series: the secondary account's activity is the main account's
    assert.deepEqual(t.members, [{ id: MAIN, points: [[3, 2, 5, 2]] }])
    // before the event log there is nothing: no data, not zero
    assert.equal(feb.active, null)
    assert.equal(feb.messages, null)
})

test('activity before the event log comes from the snapshots', () => {
    const users = [{ discordId: MAIN }, { discordId: OTHER }]
    const snapshots = [
        { discordId: MAIN, date: d('2024-01-01'), chatXp: 10, callXp: 0 },
        { discordId: MAIN, date: d('2024-01-02'), chatXp: 20, callXp: 0 }, // active on Jan 1
        { discordId: OTHER, date: d('2024-01-01'), chatXp: 5, callXp: 5 },
        { discordId: OTHER, date: d('2024-01-02'), chatXp: 5, callXp: 5 }, // not active
        { discordId: OTHER, date: d('2024-01-10'), chatXp: 5, callXp: 9 }, // active on Jan 9
    ]
    const t = buildTimeline({ users, snapshots, logStart: d('2024-02-01'), now: d('2024-02-03').getTime(), bucket: 'day' })
    const on = (day) => t.buckets.find((b) => b.t === d(day).getTime())
    assert.equal(t.activeFrom, d('2024-01-01').getTime())
    assert.equal(on('2024-01-01').active, 1)
    assert.equal(on('2024-01-02').active, 0)
    assert.equal(on('2024-01-09').active, 1)
    assert.equal(on('2024-01-09').messages, null)
    assert.equal(on('2024-02-02').messages, 0)
})
