const test = require('node:test')
const assert = require('node:assert/strict')
const { buildYear, overlaps, longestFromEvents, longestStreak, positionOf, worthDm, daysIn } = require('../lib/recap')
const { callStretches, recapChannel } = require('../lib/history')
const { recapMessage, wantsDm } = require('../lib/recapDm')
const { parseArgs } = require('../commands/profile/recap')
const settings = require('../lib/settings')
const config = require('../config')

const A = '100000000000000001'
const B = '100000000000000002'
const C = '100000000000000003'
const ALT = '100000000000000009'
const t = (s) => new Date(s)
const H = 3_600_000

test('call stretches: moves split them, too-long sessions are dropped, cut at the end', () => {
    const events = [
        { u: A, at: +t('2026-03-01T20:00:00Z'), what: 'join', where: 'Sala 1' },
        { u: A, at: +t('2026-03-01T21:00:00Z'), what: 'move', where: 'Sala 2' },
        { u: A, at: +t('2026-03-01T22:00:00Z'), what: 'leave', where: 'Sala 2' },
        { u: B, at: +t('2026-03-02T10:00:00Z'), what: 'join', where: 'X' },
        { u: B, at: +t('2026-03-03T10:00:00Z'), what: 'leave', where: 'X' }, // 24 h: the bot missed the leave
    ]
    const out = callStretches(events)
    assert.equal(out.length, 2)
    assert.deepEqual(out.map((s) => [s.where, s.to - s.from, s.s]), [['Sala 1', H, +t('2026-03-01T20:00:00Z')], ['Sala 2', H, +t('2026-03-01T20:00:00Z')]])
    assert.equal(callStretches(events, +t('2026-03-01T20:30:00Z')).length, 1)
})

test('recap channel: threads count as their channel, call chats as one', () => {
    const calls = config.categories.calls
    assert.equal(recapChannel('111', 'cat'), '111')
    assert.equal(recapChannel('222', calls), 'callChat')
    assert.equal(recapChannel('thread', '111', { parentIsCategory: false, parentParentId: 'cat' }), '111')
    assert.equal(recapChannel('thread', '222', { parentIsCategory: false, parentParentId: calls }), 'callChat')
})

test('overlaps: only the same channel at the same time counts', () => {
    const s = [
        { u: A, from: 0, to: 10, where: 'x' },
        { u: B, from: 5, to: 20, where: 'x' },
        { u: C, from: 0, to: 20, where: 'y' },
        { u: C, from: 18, to: 30, where: 'x' },
    ]
    const out = overlaps(s, 0, 100)
    assert.equal(out.get(A).get(B), 5)
    assert.equal(out.get(B).get(A), 5)
    assert.equal(out.get(B).get(C), 2)
    assert.equal(out.get(A).has(C), false)
    assert.equal(overlaps(s, 0, 7).get(A).get(B), 2) // cut at the end of the period
})

test('longest session: back-to-back call events chain', () => {
    const ev = (at, ms) => ({ at: +t(at), ms })
    assert.equal(longestFromEvents([ev('2026-01-01T11:00:00Z', H), ev('2026-01-01T12:00:00Z', H), ev('2026-01-01T15:00:00Z', 30 * 60_000)]), 2 * H)
})

test('streaks, positions, DM threshold', () => {
    assert.equal(longestStreak([[1, 0], [0, 5], [0, 0], [1, 0], [1, 0], [1, 0]]), 3)
    assert.equal(longestStreak([[1, 0], [1, 0], [1, 0]], 2), 2)
    assert.deepEqual(positionOf(50, [100, 50, 10, 5]), { pos: 2, of: 4, top: 50 })
    assert.equal(positionOf(0, [1]).pos, null)
    assert.equal(worthDm({ messages: 10, callMs: 3 * H }, { minMessages: 50, minCallHours: 2 }), true)
    assert.equal(worthDm({ messages: 10, callMs: H }, { minMessages: 50, minCallHours: 2 }), false)
    assert.equal(worthDm(null, {}), false)
    assert.equal(daysIn(2024), 366)
})

test('a year from imported history and the event log together', () => {
    const logStart = t('2026-12-08T00:00:00Z')
    const data = {
        now: +t('2027-01-02T00:00:00Z'),
        logStart,
        users: [
            { discordId: A, rank: 4, firstJoin: t('2024-03-03T00:00:00Z') },
            { discordId: B, rank: 2, firstJoin: t('2026-05-01T00:00:00Z'), invitedById: A },
            { discordId: ALT, accFrom: A, rank: 1 },
        ],
        history: [
            { u: A, day: t('2026-07-14T00:00:00Z'), messages: 30, callMs: 2 * H, ch: { main: 20, callChat: 10 }, h: { 23: 30 } },
            { u: ALT, day: t('2026-07-15T00:00:00Z'), messages: 5, ch: { main: 5 }, h: { 22: 5 } },
            { u: B, day: t('2026-07-14T00:00:00Z'), messages: 3, callMs: H, ch: { games: 3 }, h: { 10: 3 } },
            { u: A, day: t('2025-12-31T00:00:00Z'), messages: 999 }, // another year
            { u: A, day: t('2026-12-09T00:00:00Z'), messages: 999 }, // after the log started: the events have it
        ],
        stretches: [
            { u: A, from: t('2026-07-14T20:00:00Z'), to: t('2026-07-14T22:00:00Z'), where: 'Sala', s: t('2026-07-14T20:00:00Z') },
            { u: B, from: t('2026-07-14T21:00:00Z'), to: t('2026-07-14T22:00:00Z'), where: 'Sala', s: t('2026-07-14T21:00:00Z') },
        ],
        events: [
            { u: A, t: 'msg', at: t('2026-12-09T23:30:00Z'), ch: 'main', cat: 'x' },
            { u: A, t: 'msg', at: t('2026-12-10T23:30:00Z'), ch: 'main', cat: 'x' },
            { u: A, t: 'call', at: t('2026-12-10T22:00:00Z'), ms: H, w: [C, ALT] },
            { u: A, t: 'daily', at: t('2026-12-10T10:00:00Z') },
        ],
        daily: [{ u: A, day: t('2026-12-10T00:00:00Z'), chat: { mainChat: 20 }, call: 300, daily: 100 }],
        awards: [{ discordId: A, xp: 500, timestamp: t('2026-06-01T00:00:00Z') }],
        rankChanges: [
            { u: A, at: t('2026-02-01T00:00:00Z'), from: 2, to: 3 },
            { u: A, at: t('2026-08-01T00:00:00Z'), from: 3, to: 4 },
        ],
        legacy: [{ u: A, chat: { mainChat: { xp: 100, n: 10 } }, call: { xp: 60, ms: 60_000 } }],
        channelOf: (ch) => ch,
        xpKeyOf: (key) => (key === 'main' ? 'mainChat' : key),
    }
    const recaps = buildYear(2026, data)
    assert.deepEqual([...recaps.keys()].sort(), [A, B]) // the secondary account counts as A
    const a = recaps.get(A)
    assert.equal(a.messages, 30 + 5 + 2)
    assert.equal(a.callMs, 3 * H)
    assert.equal(a.days.length, 365)
    assert.equal(a.activeDays, 4)
    assert.equal(a.bestDay.day, '2026-07-14')
    assert.deepEqual(a.channels[0], { key: 'main', n: 27 })
    assert.equal(a.favHour, 23)
    assert.equal(a.partners[0].id, B) // 1 h together in "Sala" vs 1 h with C in the event
    assert.equal(a.partners.length, 2)
    assert.ok(!a.partners.some((p) => p.id === ALT), 'not in a call with their own secondary account')
    assert.equal(a.longestSessionMs, 2 * H)
    assert.equal(a.dailies, 1)
    assert.equal(a.invites, 1)
    assert.equal(a.awards, 1)
    assert.deepEqual(a.rank, { now: 4, from: 2, to: 4 })
    assert.equal(a.partial, false)
    assert.equal(a.xpEstimated, true)
    // estimate before the log: 20 main x 10 + 10 callChat + 5 (alt, no legacy) + 2 h call x 0.001/ms; then exact
    const callChat = require('../lib/xpRules').keyBase('callChat')
    const expected = 20 * 10 + 10 * callChat + 5 * require('../lib/xpRules').keyBase('mainChat') + 2 * H * 0.001 + (20 + 300 + 100) + 500
    assert.equal(a.xp, Math.round(expected))
    assert.equal(a.position.messages.pos, 1)
    assert.equal(recaps.get(B).position.messages.pos, 2)
    assert.ok(a.personality)
})

test('a year not over yet stops at today', () => {
    const recaps = buildYear(2026, {
        now: +t('2026-12-11T12:00:00Z'),
        users: [{ discordId: A }],
        events: [{ u: A, t: 'msg', at: t('2026-12-11T10:00:00Z'), ch: 'c' }],
        logStart: t('2026-01-01T00:00:00Z'),
    })
    const a = recaps.get(A)
    assert.equal(a.partial, true)
    assert.equal(a.days.length, 345)
})

test('recap DM: by rank unless the member chose, text in both languages', () => {
    assert.equal(wantsDm({ rank: 3 }, 3), true)
    assert.equal(wantsDm({ rank: 2 }, 3), false)
    assert.equal(wantsDm({ rank: 2, recapDm: true }, 3), true)
    assert.equal(wantsDm({ rank: 7, recapDm: false }, 3), false)
    const recap = { year: 2026, messages: 14270, callMs: 312 * H, activeDays: 241 }
    const pt = recapMessage(recap, { lang: 'pt', url: 'https://x/#/recap/2026', partner: 'Marta' })
    assert.match(pt, /O teu 2026/)
    assert.match(pt, /312 h em call/)
    assert.match(pt, /Marta/)
    assert.match(pt, /https:\/\/x\/#\/recap\/2026/)
    const en = recapMessage(recap, { lang: 'en' })
    assert.match(en, /Your 2026/)
    assert.doesNotMatch(en, /buddy/)
})

test('/recap reads its words in any order', () => {
    assert.deepEqual(parseArgs(['2025', `<@${A}>`]), { year: 2025, member: A, dm: null })
    assert.deepEqual(parseArgs(['dm', 'off']), { year: null, member: null, dm: 'off' })
    assert.deepEqual(parseArgs(['on']), { year: null, member: null, dm: 'on' })
})

test('recap settings are checked', () => {
    assert.equal(settings.validate('recap', { openDay: 31, openHour: 20 }), null)
    assert.match(settings.validate('recap', { openDay: 32 }), /openDay/)
    assert.match(settings.validate('recap', { dmHour: 24 }), /dmHour/)
    assert.match(settings.validate('recap', { dm: 'yes' }), /recap\.dm/)
    assert.match(settings.validate('recap', { minMessages: -1 }), /minMessages/)
})
