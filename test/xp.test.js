const test = require('node:test')
const assert = require('node:assert/strict')
const config = require('../config')
const rules = require('../lib/xpRules')
const { computeXp, computeAll } = require('../lib/xpGraph')
const xpStore = require('../lib/xpStore')
const { usersById, mergeUserXps } = require('../lib/memberMerge')

const DAY = 86_400_000
const MAIN_CHAT = Object.entries(config.xpChannels).find(([, c]) => c.key === 'mainChat')[0]

// Graph data like the store keeps it: `own` is { id: { chat, call, daily } }, `users` the user documents
function data({ own = {}, awards = {}, warns = {}, users = [] }) {
    return {
        own: new Map(Object.entries(own).map(([id, o]) => [id, { chat: {}, call: 0, daily: 0, ...o }])),
        awards: new Map(Object.entries(awards)),
        warns: new Map(Object.entries(warns)),
        ...xpStore.relations(users),
    }
}

test('getXp adds up every source', () => {
    const d = data({ own: { a: { chat: { mainChat: 100, others: 50 }, call: 300, daily: 200 } }, awards: { a: 1500 }, warns: { a: 250 } })
    assert.deepEqual(computeXp('a', d), {
        chatXp: 150,
        callXp: 300,
        dailyXp: 200,
        gamesXp: 0,
        awardsXp: 1500,
        warnsXp: 250,
        affiliateXp: 0,
        otherAccsXp: 0,
        totalXp: 150 + 300 + 200 + 1500 - 250,
    })
})

test('affiliate XP: 1000 per invited member plus 10% of their XP; secondary accounts count in full', () => {
    const d = data({
        own: { b: { call: 5000 }, c: { call: 700 }, alt: { chat: { mainChat: 400 } } },
        users: [
            { discordId: 'b', invitedById: 'a', rank: 2 },
            { discordId: 'c', invitedById: 'b', rank: 1 },
            { discordId: 'unfinished', invitedById: 'a' }, // never finished the survey: doesn't count
            { discordId: 'alt', accFrom: 'a', invitedById: 'a', rank: 1 }, // secondary account: not an invite
        ],
    })
    const b = 5000 + 1000 + 700 * 0.1
    const result = computeXp('a', d)
    assert.equal(result.affiliateXp, 1000 + b * 0.1)
    assert.equal(result.otherAccsXp, 400)
    assert.equal(result.chatXp, 400) // the secondary account's chat XP counts as chat XP
    assert.equal(result.totalXp, 1000 + b * 0.1 + 400)
})

test("secondary accounts' XP counts for the main account category by category", () => {
    const d = data({
        own: { a: { chat: { mainChat: 100 }, call: 10 }, alt: { chat: { mainChat: 40 }, call: 300, daily: 100 }, inv: { call: 50 } },
        awards: { alt: 20 },
        warns: { alt: 5 },
        users: [
            { discordId: 'alt', accFrom: 'a' },
            { discordId: 'inv', invitedById: 'alt', rank: 1 },
        ],
    })
    const affiliate = 1000 + 50 * 0.1
    assert.deepEqual(computeXp('a', d), {
        chatXp: 140,
        callXp: 310,
        dailyXp: 100,
        gamesXp: 0,
        awardsXp: 20,
        warnsXp: 5,
        affiliateXp: affiliate,
        otherAccsXp: 40 + 300 + 100 + 20 - 5 + affiliate,
        totalXp: 140 + 310 + 100 + 20 - 5 + affiliate,
    })
})

test('loops in the data do not hang, and the result does not depend on the order', () => {
    const d = data({
        own: { a: { call: 100 }, b: { call: 200 } },
        users: [
            { discordId: 'a', invitedById: 'b', rank: 1 },
            { discordId: 'b', invitedById: 'a', rank: 1 },
        ],
    })
    // b's total is worked out without going back to a: 200 call + 1000 for inviting a
    const alone = computeXp('a', d)
    assert.equal(alone.affiliateXp, 1000 + (200 + 1000) * 0.1)
    // Working out b first (sharing the memo) gives a the same result
    const all = computeAll(['b', 'a'], d)
    assert.deepEqual(all.get('a'), alone)
    assert.deepEqual(all.get('b'), computeXp('b', d))
})

test('invites only count from when the member joined (for past snapshots)', () => {
    const joined = new Date('2026-12-10T12:00:00Z')
    const users = [{ discordId: 'b', invitedById: 'a', rank: 1, firstJoin: joined }]
    assert.equal(xpStore.relations(users, new Date('2026-12-10T00:00:00Z')).invited.size, 0)
    assert.deepEqual(xpStore.relations(users, new Date('2026-12-11T00:00:00Z')).invited.get('a'), ['b'])
    assert.deepEqual(xpStore.relations(users).invited.get('a'), ['b'])
})

test('new members get x5 during their first week', () => {
    const at = new Date('2026-12-10T00:00:00Z')
    assert.equal(rules.boost(at, new Date(at - DAY)), 5)
    assert.equal(rules.boost(at, new Date(at - 8 * DAY)), 1)
    assert.equal(rules.boost(at, null), 1)
})

test('birthday: x5 XP and !daily on the day, in Lisbon time; 29 February counts on the 28th', () => {
    const birthday = new Date('2000-12-30T00:00:00Z') // as the survey saves it
    const on = new Date('2026-12-30T12:00:00Z')
    assert.equal(rules.isBirthday(on, birthday), true)
    assert.equal(rules.isBirthday(new Date('2026-12-31T00:30:00Z'), birthday), false)
    assert.equal(rules.isBirthday(new Date('2027-06-30T12:00:00Z'), new Date('2000-06-30T00:00:00Z')), true)
    assert.equal(rules.isBirthday(new Date('2027-06-29T23:30:00Z'), new Date('2000-06-30T00:00:00Z')), true) // 00:30 in Lisbon (summer time)
    assert.equal(rules.isBirthday(new Date('2027-02-28T12:00:00Z'), new Date('2004-02-29T00:00:00Z')), true)
    assert.equal(rules.isBirthday(new Date('2028-02-28T12:00:00Z'), new Date('2004-02-29T00:00:00Z')), false)
    assert.equal(rules.isBirthday(on, null), false)
    assert.equal(rules.isBirthday(new Date('2025-12-30T12:00:00Z'), birthday), false) // before the rule started
    assert.equal(rules.boost(on, null, { birthday }), 5)
    assert.equal(rules.boost(on, new Date(on - DAY), { birthday }), 5) // doesn't stack with the new member boost
    assert.equal(rules.dailyXp({ at: on, birthday }), rules.DAILY_XP * 5)
    assert.equal(rules.dailyXp({ at: new Date('2026-12-29T12:00:00Z'), birthday }), rules.DAILY_XP)
})

test('supporters (Plus or Nitro Booster): x2 XP, x5 !daily', () => {
    const at = new Date('2026-12-15T12:00:00Z')
    assert.equal(rules.boost(at, null, { sup: true }), 2)
    assert.equal(rules.boost(at, new Date(at - DAY), { sup: true }), 10)
    assert.equal(rules.dailyXp({ at, sup: true }), rules.DAILY_XP * 5)
    assert.equal(rules.dailyXp({ at: new Date('2026-12-30T12:00:00Z'), birthday: new Date('2000-12-30T00:00:00Z'), sup: true }), rules.DAILY_XP * 25)
    assert.equal(rules.callXp({ ms: 60_000, people: 2, at, sup: true }), 10)

    const { isSupporter } = require('../lib/xp')
    const { roles } = require('../config')
    assert.equal(isSupporter({ premiumSince: new Date(), roles: { cache: new Map() } }), true)
    assert.equal(isSupporter({ premiumSince: null, roles: { cache: new Map() } }), false)
    assert.equal(isSupporter(null), false)
    if (roles.plus) assert.equal(isSupporter({ premiumSince: null, roles: { cache: new Map([[roles.plus, {}]]) } }), true)
})

test('rank streak: +0.3% XP a day without dropping a rank, up to x1.3, from Silver up', () => {
    const at = new Date('2026-12-10T12:00:00Z')
    const old = new Date('2020-01-01')
    const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`)
    assert.equal(rules.rankStreakBoost(3, 0), 1)
    near(rules.rankStreakBoost(3, 10), 1.03)
    near(rules.rankStreakBoost(7, 100), 1.3)
    near(rules.rankStreakBoost(7, 400), 1.3) // the most
    assert.equal(rules.rankStreakBoost(2, 50), 1) // Bronze: none
    assert.equal(rules.rankStreakBoost(undefined, 50), 1) // events saved before the streak
    near(rules.messageXp({ base: 10, at, last: null, firstJoin: old, rk: 3, rs: 10 }), 10.3)
    near(rules.callXp({ ms: 60_000, people: 2, at, firstJoin: old, rk: 3, rs: 10 }), 5.15)
    near(xpStore.worth({ u: 'a', t: 'msg', at, ch: MAIN_CHAT, cat: null, rk: 4, rs: 50 }, { firstJoin: old }).xp, 11.5)
    // !daily and games don't get it
    assert.equal(xpStore.worth({ u: 'a', t: 'daily', at, rk: 4, rs: 50 }).xp, 100)

    const before = { ...config.rankStreak }
    const version = rules.rulesVersion()
    try {
        config.rankStreak.enabled = false
        assert.equal(rules.rankStreakBoost(4, 50), 1)
        assert.notEqual(rules.rulesVersion(), version) // changing it recalculates the past
    } finally {
        Object.assign(config.rankStreak, before)
    }
})

test('rank streak: saved with each event, and only a drop starts it again', () => {
    const { rankStreakOf } = require('../lib/xp')
    const { rankStreakSince } = require('../lib/ranks')
    const at = new Date('2026-12-20T12:00:00Z')
    const since = new Date('2026-12-10T10:00:00Z')
    assert.deepEqual(rankStreakOf({ rank: 3, rankStreakSince: since }, at), { rk: 3, rs: 10 })
    assert.deepEqual(rankStreakOf({ rank: 3, rankChangedAt: since }, at), { rk: 3, rs: 10 }) // ranked before the streak was saved
    assert.deepEqual(rankStreakOf({ rank: 3, rankStreakSince: at }, at), { rk: 3 })
    assert.deepEqual(rankStreakOf({ surveyProgress: 2 }, at), {})

    const old = new Date('2026-11-01')
    assert.equal(rankStreakSince({ rank: 4, rankStreakSince: old }, 5, at), old) // promotion: goes on
    assert.equal(rankStreakSince({ rank: 4, rankStreakSince: old }, 3, at), at) // drop: starts again
    assert.equal(rankStreakSince({ rank: 4, rankChangedAt: old }, 5, at), old)
    assert.equal(rankStreakSince({}, 1, at), at) // first rank
})

test('message XP: channel base and anti-spam', () => {
    const at = new Date('2026-12-10T12:00:00Z')
    const old = new Date('2020-01-01')
    assert.deepEqual(rules.channelXp(MAIN_CHAT, null), { key: 'mainChat', base: 10 })
    assert.deepEqual(rules.channelXp('123', config.categories.calls), { key: 'callChat', base: config.callChatXp })
    assert.deepEqual(rules.channelXp('123', 'elsewhere'), { key: 'others', base: config.otherChatXp })
    assert.equal(rules.messageXp({ base: 10, at, last: null, firstJoin: old }), 10)
    assert.equal(rules.messageXp({ base: 10, at, last: at, firstJoin: old }), 1) // right after: 10%
    assert.ok(Math.abs(rules.messageXp({ base: 10, at, last: new Date(at - 15 * 60_000), firstJoin: old }) - 5.5) < 1e-9) // halfway
    assert.equal(rules.messageXp({ base: 10, at, last: new Date(at - 30 * 60_000), firstJoin: old }), 10) // back to 100%
})

test('call XP: 5 per minute with the group bonus', () => {
    const at = new Date('2026-12-10T12:00:00Z')
    const old = new Date('2020-01-01')
    assert.equal(rules.callXp({ ms: 60_000, people: 2, at, firstJoin: old }), 5)
    assert.equal(rules.callXp({ ms: 60_000, people: 1, at, firstJoin: old }), 0.5)
    assert.equal(rules.callXp({ ms: 60_000, people: 5, at, firstJoin: old }), 7.5)
})

test('call XP: someone deafened or AFK gets what someone alone gets', () => {
    const at = new Date('2026-12-10T12:00:00Z')
    const old = new Date('2020-01-01')
    assert.equal(rules.callXp({ ms: 60_000, people: 5, away: true, at, firstJoin: old }), 0.5)
    assert.equal(rules.callXp({ ms: 60_000, people: 0, away: true, at, firstJoin: old }), 0.5)
    const event = xpStore.worth({ u: 'a', t: 'call', at, ms: 60_000, people: 3, away: true }, { firstJoin: old })
    assert.equal(event.xp, 0.5)
})

test('an event is worth the same live and in a replay', () => {
    const at = new Date('2026-12-10T12:00:00Z')
    const msg = xpStore.worth({ u: 'a', t: 'msg', at, ch: MAIN_CHAT, cat: null }, { firstJoin: new Date('2020-01-01'), last: null })
    assert.deepEqual(msg, { xp: 10, key: 'mainChat', add: { chat: { mainChat: 10 }, n: { mainChat: 1 } } })
    const call = xpStore.worth({ u: 'a', t: 'call', at, ms: 120_000, people: 2 }, { firstJoin: new Date('2020-01-01') })
    assert.deepEqual(call, { xp: 10, add: { call: 10, callMs: 120_000 } })
    assert.deepEqual(xpStore.worth({ u: 'a', t: 'daily', at }), { xp: 100, add: { daily: 100, dailyN: 1 } })
})

test('legacy totals are kept, and scaled when a rule changes', () => {
    const at = new Date('2026-12-08T00:00:00Z')
    const legacy = xpStore.legacyFrom(
        { discordId: 'a', mainChatXp: 1000, mainChatN: 120, mainChatLast: at, othersXp: 30, othersN: 30, callXp: 600, callM: 7_200_000, dailyXp: 300, lastDaily: at, inCallSince: null },
        at,
    )
    assert.deepEqual(Object.keys(legacy.chat).sort(), ['mainChat', 'others'])
    assert.equal(legacy.chat.mainChat.base, 10)
    assert.equal(legacy.daily.n, 3)

    // Same rules: the same totals
    const own = rules.legacyXp(legacy)
    assert.deepEqual(own, { chat: { mainChat: 1000, others: 30 }, n: { mainChat: 120, others: 30 }, call: 600, callMs: 7_200_000, daily: 300, dailyN: 3 })

    // #casual-chat now worth 20 XP instead of 10: that chat XP doubles
    const before = config.xpChannels[MAIN_CHAT].xp
    config.xpChannels[MAIN_CHAT].xp = 20
    try {
        assert.equal(rules.legacyXp(legacy).chat.mainChat, 2000)
    } finally {
        config.xpChannels[MAIN_CHAT].xp = before
    }
})

test('the rules version changes with the XP settings', () => {
    const version = rules.rulesVersion()
    assert.equal(rules.rulesVersion(), version)
    const before = config.thematicXp
    config.thematicXp = before + 1
    try {
        assert.notEqual(rules.rulesVersion(), version)
    } finally {
        config.thematicXp = before
    }
})

test('members saved twice: userxps totals are added up, and an invite counts once', () => {
    const merged = mergeUserXps([
        { discordId: 'a', othersXp: 2, othersN: 8, othersLast: new Date('2021-01-01') },
        { discordId: 'a', othersXp: 1, othersN: 2, othersLast: new Date('2022-01-01'), callXp: 5 },
        { discordId: 'b', mainChatXp: 10 },
    ])
    assert.equal(merged.length, 2)
    assert.deepEqual(
        { xp: merged[0].othersXp, n: merged[0].othersN, last: merged[0].othersLast, call: merged[0].callXp },
        { xp: 3, n: 10, last: new Date('2022-01-01'), call: 5 },
    )

    const users = [
        { discordId: 'c', invitedById: 'a', rank: 1 },
        { discordId: 'c', invitedById: 'a', rank: 2 }, // the same member twice: one invite
        { discordId: 'd', rank: 1 },
        { discordId: 'd', invitedById: 'b' }, // a later document's inviter is from a later join: not used
    ]
    const { invited } = xpStore.relations(users)
    assert.deepEqual(invited.get('a'), ['c'])
    assert.equal(invited.has('b'), false)
    assert.deepEqual(invited.get(rules.SERVER_OWNER_ID), ['d'])
    assert.deepEqual(
        [...usersById(users).values()].map((u) => [u.discordId, u.rank]),
        [
            ['c', 2],
            ['d', 1],
        ],
    )
})

test('legacy totals read BSON numbers too (as in backup files)', () => {
    const { Double, Int32 } = require('mongoose').mongo.BSON
    const legacy = xpStore.legacyFrom({ discordId: 'a', mainChatXp: new Double(12.5), mainChatN: new Int32(3), callXp: new Double(7), callM: new Int32(1000) }, new Date())
    assert.deepEqual(legacy.chat.mainChat.xp, 12.5)
    assert.deepEqual(legacy.chat.mainChat.n, 3)
    assert.deepEqual(legacy.call, { xp: 7, ms: 1000, rate: rules.CALL_XP_PER_MS })
})

test('a member and their secondary accounts are one invite: the inviter of the account that joined first', () => {
    const day = (n) => new Date(Date.UTC(2026, 0, n))
    const users = [
        { discordId: 'x', invitedById: 'p', rank: 1, firstJoin: day(5) },
        { discordId: 'alt1', accFrom: 'x', invitedById: 'q', firstJoin: day(2) }, // joined first: q gets the invite
        { discordId: 'alt2', accFrom: 'x', invitedById: 'x', firstJoin: day(1) }, // invited by its own group: ignored
        { discordId: 'alt3', accFrom: 'x', firstJoin: day(3) },
    ]
    const { invited, inviterOf } = xpStore.relations(users)
    assert.deepEqual(invited.get('q'), ['x'])
    assert.equal(invited.has('p'), false)
    assert.equal(inviterOf.get('x'), 'q')
    // Before alt1 joined, the invite was p's
    assert.deepEqual(xpStore.relations(users, day(6)).invited.get('q'), ['x'])
    const early = [{ ...users[0], firstJoin: day(1) }, { ...users[1], firstJoin: day(10) }]
    assert.deepEqual(xpStore.relations(early, day(5)).invited.get('p'), ['x'])
    // Same join time: the oldest document
    const tie = [
        { _id: '2', discordId: 'y', invitedById: 'p', rank: 1, firstJoin: day(1) },
        { _id: '1', discordId: 'yalt', accFrom: 'y', invitedById: 'q', firstJoin: day(1) },
    ]
    assert.deepEqual(xpStore.relations(tie).invited.get('q'), ['y'])
})

test('members with no inviter count as invited by the server owner (who is invited by nobody)', () => {
    const owner = rules.SERVER_OWNER_ID
    const users = [
        { discordId: 'a', rank: 1 },
        { discordId: 'b', invitedById: 'error', rank: 2 },
        { discordId: 'c', invitedById: 'a', rank: 1 },
        { discordId: 'unfinished' },
        { discordId: owner, rank: 5 },
        { discordId: 'ownerAlt', accFrom: owner, invitedById: owner },
    ]
    const { invited, inviterOf } = xpStore.relations(users)
    assert.deepEqual(invited.get(owner), ['a', 'b'])
    assert.equal(inviterOf.get('unfinished'), owner) // shown, but doesn't count before the survey
    assert.equal(inviterOf.get(owner), null)
    assert.equal(rules.groupInviter([{ discordId: owner }]), null)
})
