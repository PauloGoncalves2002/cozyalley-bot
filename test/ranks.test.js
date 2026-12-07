const test = require('node:test')
const assert = require('node:assert/strict')
const { DAY, startOfDay, recentXp, targetRank, nextRank, rankChange } = require('../lib/ranks')

const today = startOfDay(new Date('2026-12-06T10:00:00Z'))
const daysAgo = (n) => new Date(today - n * DAY)
const snap = (n, totalXp) => ({ date: daysAgo(n), totalXp })
const xp = (totalXp, callXp = 0, chatXp = 0) => ({ totalXp, callXp, chatXp })

test('recent XP uses the snapshot from the start of the period', () => {
    const history = [snap(10, 100), snap(7, 400), snap(3, 900)]
    assert.deepEqual(recentXp(history, 1000, 7, today), { gained: 600, coverage: 1 })
    assert.deepEqual(recentXp(history, 1000, 5, today), { gained: 600, coverage: 1 })
})

test('recent XP with less history than the period is scaled', () => {
    assert.deepEqual(recentXp([], 5000, 30, today), { gained: 0, coverage: 0 })
    const { gained, coverage } = recentXp([snap(15, 4000)], 5000, 30, today)
    assert.equal(gained, 1000)
    assert.equal(coverage, 0.5)
})

test('without history only the totals count', () => {
    assert.equal(targetRank(xp(500), [], today), 1)
    assert.equal(targetRank(xp(1000), [], today), 2)
    assert.equal(targetRank(xp(30_000, 5000, 5000), [], today), 4) // gold
    assert.equal(targetRank(xp(300_000, 60_000, 60_000), [], today), 7) // diamond
})

test('call and chat minimums are required', () => {
    assert.equal(targetRank(xp(30_000, 5000, 4999), [], today), 3) // silver, not gold
})

test('inactivity blocks the rank', () => {
    // A year of history, 300k total but nothing gained lately
    const history = [snap(365, 299_500), snap(30, 300_000), snap(1, 300_000)]
    assert.equal(targetRank(xp(300_000, 60_000, 60_000), history, today), 1) // < 1000 in a year
})

test('activity per period picks the right rank', () => {
    // 1 200 XP in the last week, but only 200 in the last 2 days -> gold
    const history = [snap(365, 0), snap(30, 28_800), snap(7, 28_800), snap(2, 29_800), snap(1, 29_900)]
    assert.equal(targetRank(xp(30_000, 6000, 6000), history, today), 4)
})

test('promotions are immediate, demotions one rank a week', () => {
    assert.equal(nextRank(1, 4, undefined, today), 4)
    assert.equal(nextRank(5, 2, undefined, today), 4)
    assert.equal(nextRank(5, 2, daysAgo(3), today), 5)
    assert.equal(nextRank(5, 2, daysAgo(7), today), 4)
    assert.equal(nextRank(3, 3, undefined, today), 3)
})

test('a rank change is a first time, a return or a drop', () => {
    assert.equal(rankChange(2, 3, 2), 'reached')
    assert.equal(rankChange(2, 3, undefined), 'reached') // no history yet: the current rank is the highest known
    assert.equal(rankChange(2, 4, 3), 'reached') // skips past the old best
    assert.equal(rankChange(2, 3, 4), 'returned')
    assert.equal(rankChange(3, 4, 4), 'returned')
    assert.equal(rankChange(4, 3, 4), 'dropped')
    assert.equal(rankChange(3, 3, 4), null)
})
