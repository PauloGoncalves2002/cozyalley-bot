const test = require('node:test')
const assert = require('node:assert/strict')
const xp = require('../lib/xp')

// A tiny in-memory database for getXp
function useData({ userXps = {}, awards = {}, warns = {}, users = [] }) {
    const original = { ...xp.sources }
    let queries = 0
    const count = (fn) => async (id) => (queries++, fn(id))
    Object.assign(xp.sources, {
        userXp: count((id) => userXps[id] ?? null),
        awards: count((id) => awards[id] ?? []),
        warns: count((id) => warns[id] ?? []),
        invited: count((id) => users.filter((u) => u.invitedById === id && u.rank >= 1 && !u.accFrom)),
        otherAccounts: count((id) => users.filter((u) => u.accFrom === id)),
    })
    return { restore: () => Object.assign(xp.sources, original), queries: () => queries }
}

test('getXp adds up every source', async (t) => {
    const db = useData({
        userXps: { a: { mainChatXp: 100, othersXp: 50, callXp: 300, dailyXp: 200 } },
        awards: { a: [{ xp: 1000 }, { xp: 500 }] },
        warns: { a: [{ xp: 250 }] },
    })
    t.after(db.restore)
    const result = await xp.getXp('a')
    assert.deepEqual(result, {
        chatXp: 150,
        callXp: 300,
        dailyXp: 200,
        awardsXp: 1500,
        warnsXp: 250,
        affiliateXp: 0,
        otherAccsXp: 0,
        totalXp: 150 + 300 + 200 + 1500 - 250,
    })
})

test('affiliate XP: 1000 per invited member plus 10% of their XP; secondary accounts count in full', async (t) => {
    const db = useData({
        userXps: { b: { callXp: 5000 }, c: { callXp: 700 }, alt: { mainChatXp: 400 } },
        users: [
            { discordId: 'b', invitedById: 'a', rank: 2 },
            { discordId: 'c', invitedById: 'b', rank: 1 },
            { discordId: 'unfinished', invitedById: 'a' }, // never finished the survey: doesn't count
            { discordId: 'alt', accFrom: 'a', invitedById: 'a', rank: 1 }, // secondary account: not an invite
        ],
    })
    t.after(db.restore)
    const c = 700
    const b = 5000 + 1000 + c * 0.1
    const result = await xp.getXp('a')
    assert.equal(result.affiliateXp, 1000 + b * 0.1)
    assert.equal(result.otherAccsXp, 400)
    assert.equal(result.chatXp, 400) // the secondary account's chat XP counts as chat XP
    assert.equal(result.totalXp, 1000 + b * 0.1 + 400)
})

test("secondary accounts' XP counts for the main account category by category", async (t) => {
    const db = useData({
        userXps: { a: { mainChatXp: 100, callXp: 10 }, alt: { mainChatXp: 40, callXp: 300, dailyXp: 100 }, inv: { callXp: 50 } },
        awards: { alt: [{ xp: 20 }] },
        warns: { alt: [{ xp: 5 }] },
        users: [
            { discordId: 'alt', accFrom: 'a' },
            { discordId: 'inv', invitedById: 'alt', rank: 1 },
        ],
    })
    t.after(db.restore)
    const result = await xp.getXp('a')
    const affiliate = 1000 + 50 * 0.1
    assert.deepEqual(result, {
        chatXp: 140,
        callXp: 310,
        dailyXp: 100,
        awardsXp: 20,
        warnsXp: 5,
        affiliateXp: affiliate,
        otherAccsXp: 40 + 300 + 100 + 20 - 5 + affiliate,
        totalXp: 140 + 310 + 100 + 20 - 5 + affiliate,
    })
})

test('loops in the data do not hang', async (t) => {
    const db = useData({
        userXps: { a: { callXp: 100 }, b: { callXp: 200 } },
        users: [
            { discordId: 'a', invitedById: 'b', rank: 1 },
            { discordId: 'b', invitedById: 'a', rank: 1 },
        ],
    })
    t.after(db.restore)
    const result = await xp.getXp('a')
    // b's total is worked out without going back to a: 200 call + 1000 for inviting a
    assert.equal(result.affiliateXp, 1000 + (200 + 1000) * 0.1)
    assert.ok(Number.isFinite(result.totalXp))
})

test('a shared cache works each user out once', async (t) => {
    const db = useData({
        userXps: { b: { callXp: 100 } },
        users: [
            { discordId: 'b', invitedById: 'a', rank: 1 },
            { discordId: 'b2', accFrom: 'b' },
        ],
    })
    t.after(db.restore)
    const cache = new Map()
    await xp.getXp('a', cache)
    const afterFirst = db.queries()
    await xp.getXp('b', cache)
    assert.equal(db.queries(), afterFirst) // b was already worked out while doing a
})

test('new members get x5 during their first week', () => {
    assert.equal(xp.applyBoosts(10, { firstJoin: new Date() }), 50)
    assert.equal(xp.applyBoosts(10, { firstJoin: new Date(Date.now() - 8 * 86_400_000) }), 10)
    assert.equal(xp.applyBoosts(10, {}), 10)
})
