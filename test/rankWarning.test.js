const test = require('node:test')
const assert = require('node:assert/strict')
const { DAY, startOfDay } = require('../lib/ranks')
const { pace, dropRisk, canWarn, warningMessage, warnIfAtRisk } = require('../lib/rankWarning')
const settings = require('../lib/settings')

const today = startOfDay(new Date('2026-12-16T10:00:00Z'))
const daysAgo = (n) => new Date(today - n * DAY)
const snap = (n, totalXp) => ({ date: daysAgo(n), totalXp })
const xp = (totalXp) => ({ totalXp, callXp: 10_000, chatXp: 10_000 })
const opts = { enabled: true, fromRank: 2, daysAhead: 1, paceDays: 7, cooldownDays: 7 }

// Gold (rank 4) needs 1 000 XP in the last 7 days. 500 gained since 6 days ago and a slow pace
// (1 200 XP in 7 days) → drops to Silver tomorrow.
const slow = [snap(30, 26_000), snap(7, 28_800), snap(6, 29_500), snap(0, 30_000)]
// The same 500 since 6 days ago, but 7 000 XP in the last 7 days → keeps Gold.
const fast = [snap(30, 20_000), snap(7, 23_000), snap(6, 29_500), snap(0, 30_000)]

test('pace is the average XP a day over the period', () => {
    assert.equal(pace(slow, 30_000, 7, today), 1_200 / 7)
    assert.equal(pace([], 30_000, 7, today), 0)
})

test('warns a member who will drop at their current pace', () => {
    const risk = dropRisk({ rank: 4, changedAt: daysAgo(30), xp: xp(30_000), history: slow, today, settings: opts })
    assert.equal(risk.from, 4)
    assert.equal(risk.to, 3)
    assert.equal(risk.at.getTime(), today.getTime() + DAY)
    assert.deepEqual(
        risk.missing.map((m) => [m.recent, m.extra]),
        [[true, 500]],
    )
})

test('no warning when the pace keeps the rank', () => {
    assert.equal(dropRisk({ rank: 4, changedAt: daysAgo(30), xp: xp(30_000), history: fast, today, settings: opts }), null)
})

test('no warning while the weekly drop limit holds the rank', () => {
    assert.equal(dropRisk({ rank: 4, changedAt: daysAgo(2), xp: xp(30_000), history: slow, today, settings: opts }), null)
})

test('no warning below fromRank', () => {
    assert.equal(dropRisk({ rank: 4, changedAt: daysAgo(30), xp: xp(30_000), history: slow, today, settings: { ...opts, fromRank: 5 } }), null)
})

test('daysAhead looks further: no XP for a week drops any Gold', () => {
    const idle = [snap(30, 26_000), snap(8, 30_000), snap(0, 30_000)]
    assert.equal(dropRisk({ rank: 4, changedAt: daysAgo(30), xp: xp(30_000), history: idle, today, settings: opts })?.to, 3)
})

test('at most one warning every cooldownDays', () => {
    assert.equal(canWarn({}, today, opts), true)
    assert.equal(canWarn({ rankWarnedAt: daysAgo(3) }, today, opts), false)
    assert.equal(canWarn({ rankWarnedAt: daysAgo(7) }, today, opts), true)
})

test('the warning says the ranks, the XP missing and the streak lost', () => {
    const risk = dropRisk({ rank: 4, changedAt: daysAgo(30), xp: xp(30_000), history: slow, today, settings: opts })
    const pt = warningMessage({ primaryLanguage: 'pt' }, risk, { streakDays: 12 })
    assert.match(pt, /de \*\*Gold\*\* para \*\*Silver\*\*/)
    assert.match(pt, /mais \*\*500 XP\*\*/)
    assert.match(pt, /rank streak de 12 dias \(\+3\.6% XP\)/)
    const en = warningMessage({}, risk, { streakDays: 0 })
    assert.match(en, /from \*\*Gold\*\* to \*\*Silver\*\*/)
    assert.doesNotMatch(en, /streak/)
})

function fakeUsers() {
    const calls = []
    return {
        calls,
        updateOne: async (filter, update) => {
            calls.push([filter, update])
            return { modifiedCount: 1 }
        },
    }
}
const member = { id: '1', user: { tag: 'a#1' }, guild: {} }
const atRisk = { discordId: '1', rank: 4, rankChangedAt: daysAgo(30), primaryLanguage: 'pt' }

test('warnIfAtRisk sends once and marks the member', async () => {
    const Users = fakeUsers()
    const sent = []
    const send = async (user, content, o) => (sent.push([content, o.kind]), { sent: true })
    assert.equal(await warnIfAtRisk(member, atRisk, { xp: xp(30_000), history: slow, today, now: today, Users, send }), 'sent')
    assert.equal(sent.length, 1)
    assert.equal(sent[0][1], 'rank warning')
    assert.deepEqual(Users.calls[0], [{ discordId: '1', rankWarnedAt: null }, { $set: { rankWarnedAt: today } }])

    // warned recently: nothing
    const again = await warnIfAtRisk(member, { ...atRisk, rankWarnedAt: daysAgo(1) }, { xp: xp(30_000), history: slow, today, now: today, Users, send })
    assert.equal(again, null)
    assert.equal(sent.length, 1)
})

test('warnIfAtRisk clears the mark when sending fails', async () => {
    const Users = fakeUsers()
    const send = async () => {
        throw new Error('discord down')
    }
    await assert.rejects(warnIfAtRisk(member, atRisk, { xp: xp(30_000), history: slow, today, now: today, Users, send }), /discord down/)
    assert.deepEqual(Users.calls[1], [{ discordId: '1', rankWarnedAt: today }, { $set: { rankWarnedAt: null } }])
})

test('rankWarning settings are validated', () => {
    assert.equal(settings.validate('rankWarning', { daysAhead: 3, cooldownDays: 14 }), null)
    assert.match(settings.validate('rankWarning', { fromRank: 1 }), /fromRank/)
    assert.match(settings.validate('rankWarning', { daysAhead: 0 }), /daysAhead/)
    assert.match(settings.validate('rankWarning', { paceDays: 1.5 }), /paceDays/)
    assert.match(settings.validate('rankWarning', { cooldownDays: 0 }), /cooldownDays/)
    assert.match(settings.validate('rankWarning', { enabled: 'yes' }), /enabled/)
    assert.match(settings.validate('rankWarning', { nope: 1 }), /Unknown setting/)
})
