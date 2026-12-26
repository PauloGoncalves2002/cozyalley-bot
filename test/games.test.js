const test = require('node:test')
const assert = require('node:assert/strict')
const config = require('../config')
const settings = require('../lib/settings')
const rules = require('../lib/xpRules')
const xpStore = require('../lib/xpStore')
const { computeXp } = require('../lib/xpGraph')
const { cooldowns, stableRandom } = require('../lib/games')
const eightBall = require('../commands/fun/8ball')
const aposta = require('../commands/fun/bet')
const quemdisse = require('../commands/fun/whosaid')
const wyr = require('../commands/fun/wyr')

test('8ball: same person and question always get the same answer, whatever the writing', () => {
    const a = eightBall.answer('1', 'Vou ganhar hoje?')
    assert.equal(eightBall.answer('1', 'vou ganhar HOJE'), a)
    assert.equal(eightBall.answer('1', 'Vóu ganhar hoje!!'), a)
    assert.ok(['yes', 'no', 'complicated'].includes(a))
})

test('8ball: mostly yes or no, rarely complicated', () => {
    const counts = { yes: 0, no: 0, complicated: 0 }
    for (let i = 0; i < 4000; i++) counts[eightBall.answer(String(i), 'pergunta', 5)]++
    assert.ok(counts.complicated > 100 && counts.complicated < 320, JSON.stringify(counts))
    assert.ok(Math.abs(counts.yes - counts.no) < 300, JSON.stringify(counts))
    for (let i = 0; i < 200; i++) assert.notEqual(eightBall.answer(String(i), 'x', 0), 'complicated')
    assert.equal(eightBall.answer('1', 'x', 100), 'complicated')
})

test('stableRandom is in [0, 1) and repeatable', () => {
    const r = stableRandom('abc')
    assert.ok(r >= 0 && r < 1)
    assert.equal(stableRandom('abc'), r)
})

test('aposta: the stake is a !daily unless set', () => {
    const saved = config.bet.amount
    try {
        config.bet.amount = 0
        assert.equal(aposta.stakeOf(), rules.DAILY_XP)
        config.bet.amount = 250
        assert.equal(aposta.stakeOf(), 250)
    } finally {
        config.bet.amount = saved
    }
})

test('game XP is saved as events and counts in the total, losses too', () => {
    const at = new Date('2026-12-13T12:00:00Z')
    assert.deepEqual(xpStore.worth({ u: 'a', t: 'game', at, g: 'aposta', xp: 100 }), { xp: 100, add: { games: 100 } })
    assert.deepEqual(xpStore.worth({ u: 'a', t: 'game', at, g: 'aposta', xp: -200 }), { xp: -200, add: { games: -200 } })
    const own = xpStore.emptyOwn()
    xpStore.addInto(own, { games: 100 })
    xpStore.addInto(own, { games: -200 })
    xpStore.addInto(own, { daily: 300 })
    const data = { own: new Map([['a', own]]), awards: new Map(), warns: new Map(), ...xpStore.relations([]) }
    const xp = computeXp('a', data)
    assert.equal(xp.gamesXp, -100)
    assert.equal(xp.totalXp, 200)
})

test('cooldowns run out', () => {
    const c = cooldowns()
    c.start('x', 1000, 0)
    assert.equal(c.left('x', 400), 600)
    assert.equal(c.left('x', 1000), 0)
    c.start('y', 0, 0)
    assert.equal(c.left('y', 0), 0)
})

test('quemdisse: only long plain messages from members still here', () => {
    const members = new Map([['1', {}]])
    const msg = (content, extra = {}) => ({ content, author: { id: '1', bot: false }, system: false, ...extra })
    const long = 'Isto é uma mensagem bastante comprida, com mais de oitenta caracteres, para poder entrar no jogo.'
    assert.ok(quemdisse.usable(msg(long), { minLength: 80, members }))
    assert.ok(!quemdisse.usable(msg('curta'), { minLength: 80, members }))
    assert.ok(!quemdisse.usable(msg(`${long} https://x.pt`), { minLength: 80, members }))
    assert.ok(!quemdisse.usable(msg(`${config.prefix}play ${long}`), { minLength: 80, members }))
    assert.ok(!quemdisse.usable(msg(long, { author: { id: '2', bot: false } }), { minLength: 80, members }))
    assert.ok(!quemdisse.usable(msg(long, { author: { id: '1', bot: true } }), { minLength: 80, members }))
    const removed = 'One message removed from a suspended account. ' + long
    assert.ok(!quemdisse.usable(msg(removed), { minLength: 80, members, hideRemoved: true }))
    assert.ok(quemdisse.usable(msg(removed), { minLength: 80, members, hideRemoved: false }))
    assert.ok(!quemdisse.usable(msg(long, { author: { id: '1', bot: false, username: 'deleted_user_abc123' } }), { minLength: 80, members, hideRemoved: true }))
})

test('wyr: bars and no question twice in a row', () => {
    assert.equal(wyr.bar(7, 10), '███████░░░ 70%')
    assert.equal(wyr.bar(0, 0), '░░░░░░░░░░ 0%')
    const qs = [{ a: '1', b: '2' }, { a: '3', b: '4' }]
    let last = wyr.nextQuestion(qs)
    for (let i = 0; i < 20; i++) {
        const next = wyr.nextQuestion(qs)
        assert.notEqual(next, last)
        last = next
    }
})

test('game settings are checked', () => {
    assert.match(settings.validate('bet', { amount: -1 }), /whole number/)
    assert.match(settings.validate('eightBall', { complicatedChance: 150 }), /percentage/)
    assert.match(settings.validate('wyr', { questions: [] }), /at least one/)
    assert.match(settings.validate('wyr', { questions: [{ a: 'x', b: '' }] }), /two options/)
    assert.match(settings.validate('whoSaid', { nope: 1 }), /Unknown/)
    assert.equal(settings.validate('bet', { amount: 200 }), null)
    assert.equal(settings.validate('wyr', { questions: [{ a: 'x', b: 'y' }] }), null)
})

test('!daily: once per calendar day in the chosen time zone, or every N hours', () => {
    const { dailyWindow, dayStart, isTimeZone } = require('../lib/dailyReset')
    const lisbon = { perDay: true, timeZone: 'Europe/Lisbon', resetHour: 0 }
    // Winter: Lisbon is UTC, summer: UTC+1
    assert.equal(dailyWindow(lisbon, new Date('2026-12-13T23:30:00Z')).since.toISOString(), '2026-12-13T00:00:00.000Z')
    assert.equal(dailyWindow(lisbon, new Date('2026-07-13T23:30:00Z')).since.toISOString(), '2026-07-13T23:00:00.000Z')
    assert.equal(dailyWindow(lisbon, new Date('2026-07-13T23:30:00Z')).next.toISOString(), '2026-07-14T23:00:00.000Z')
    // A day starting at 6:00, before 6:00 is still yesterday
    assert.equal(dayStart(new Date('2026-12-13T05:00:00Z'), 'Europe/Lisbon', 6).toISOString(), '2026-12-12T06:00:00.000Z')
    assert.equal(dayStart(new Date('2026-12-13T05:00:00Z'), 'America/New_York', 0).toISOString(), '2026-12-13T05:00:00.000Z')
    const hours = dailyWindow({ perDay: false, cooldownHours: 24 }, new Date('2026-12-13T12:00:00Z'), new Date('2026-12-13T02:00:00Z'))
    assert.equal(hours.since.toISOString(), '2026-12-12T12:00:00.000Z')
    assert.equal(hours.next.toISOString(), '2026-12-14T02:00:00.000Z')
    assert.ok(isTimeZone('Europe/Lisbon'))
    assert.ok(!isTimeZone('Lisboa'))
})

test('!daily streak: goes on with one a day, starts again after a missed day', () => {
    const { nextStreak } = require('../lib/dailyReset')
    const d = (s) => new Date(s)
    const day = { perDay: true, timeZone: 'Europe/Lisbon', resetHour: 0, cooldownHours: 24 }
    assert.equal(nextStreak(day, d('2026-12-13T12:00:00Z'), null, undefined), 1) // the first one
    assert.equal(nextStreak(day, d('2026-12-13T12:00:00Z'), d('2026-12-12T12:00:00Z'), undefined), 2) // the last one was before streaks
    assert.equal(nextStreak(day, d('2026-12-13T23:59:00Z'), d('2026-12-12T00:00:00Z'), 4), 5)
    assert.equal(nextStreak(day, d('2026-12-13T00:01:00Z'), d('2026-12-11T23:59:00Z'), 4), 1) // the 12th was missed
    assert.equal(nextStreak(day, d('2026-10-26T12:00:00Z'), d('2026-10-24T23:30:00Z'), 4), 5) // 25 October has 25 hours in Lisbon

    const hours = { ...day, perDay: false }
    assert.equal(nextStreak(hours, d('2026-12-14T00:10:00Z'), d('2026-12-12T23:50:00Z'), 4), 5) // later every day: still in time
    assert.equal(nextStreak(hours, d('2026-12-14T23:49:00Z'), d('2026-12-12T23:50:00Z'), 4), 5) // up to 24 h after the wait
    assert.equal(nextStreak(hours, d('2026-12-14T23:51:00Z'), d('2026-12-12T23:50:00Z'), 4), 1)
    const twice = { ...hours, cooldownHours: 12 }
    assert.equal(nextStreak(twice, d('2026-12-13T21:00:00Z'), d('2026-12-13T08:00:00Z'), 4), 4) // same day: counts once
    assert.equal(nextStreak(twice, d('2026-12-14T22:00:00Z'), d('2026-12-13T08:00:00Z'), 4), 5)
})

test('!daily streak bonus: small, capped, not multiplied, and configurable', () => {
    const saved = { ...config.daily }
    const version = rules.rulesVersion()
    try {
        assert.equal(rules.dailyXp({}), 100) // saved before streaks
        assert.equal(rules.dailyXp({ ds: 1 }), 100)
        assert.equal(rules.dailyXp({ ds: 2 }), 105)
        assert.equal(rules.dailyXp({ ds: 11 }), 150)
        assert.equal(rules.dailyXp({ ds: 200 }), 150)
        assert.equal(rules.dailyXp({ ds: 3, sup: true }), 510)
        const at = new Date('2026-12-27T12:00:00Z')
        assert.deepEqual(xpStore.worth({ u: 'a', t: 'daily', at, ds: 3 }), { xp: 110, add: { daily: 110, dailyN: 1 } })
        config.daily.streakXp = 10
        assert.notEqual(rules.rulesVersion(), version) // the past is worked out again
        config.daily.streakMaxXp = 0
        assert.equal(rules.dailyXp({ ds: 21 }), 300)
        config.daily.streak = false
        assert.equal(rules.dailyXp({ ds: 21 }), 100)
    } finally {
        Object.assign(config.daily, saved)
    }
    assert.match(settings.validate('daily', { streakXp: 0 }), /streakXp/)
    assert.match(settings.validate('daily', { streak: 1 }), /true or false/)
    assert.equal(settings.validate('daily', { streakXp: 20, streakMaxXp: 0 }), null)
})

test('!daily: saves the streak, shows the bonus, and only one of two at the same time counts', async (t) => {
    const User = require('../models/user-schema')
    const UserXp = require('../models/userXp-schema')
    const daily = require('../commands/profile/daily')
    const { textsFor } = require('../lib/commandTexts')
    const doc = { _id: 1, discordId: 'a', lastDaily: new Date(Date.now() - 25 * 3_600_000), dailyStreak: 2 }
    const events = []
    t.mock.method(UserXp, 'updateOne', async () => null)
    t.mock.method(UserXp, 'findOne', async () => ({ ...doc }))
    t.mock.method(UserXp, 'findOneAndUpdate', async (filter, { $set }) => {
        if (filter.lastDaily?.getTime() !== doc.lastDaily?.getTime()) return null
        return Object.assign(doc, $set)
    })
    t.mock.method(User, 'findOne', () => ({ lean: async () => null }))
    t.mock.method(xpStore, 'record', async (event) => (events.push(event), rules.dailyXp({ ds: event.ds })))
    const replies = []
    const member = { roles: { cache: new Map() }, premiumSince: null }
    const run = () => daily.run({ message: { author: { id: 'a' }, member, reply: async (text) => replies.push(text) }, t: textsFor('daily', daily.texts) })
    await Promise.all([run(), run()])
    assert.equal(events.length, 1)
    assert.equal(events[0].ds, 3)
    assert.equal(doc.dailyStreak, 3)
    assert.ok(replies.includes('Added 110 xp!\n🔥 3 days in a row: 10 xp of that is your streak bonus.'), replies.join(' | '))
    assert.ok(replies.some((r) => r.startsWith('You already got')))
})

test('!daily streak: a member saved twice keeps the one of the latest !daily', () => {
    const { mergeUserXps } = require('../lib/memberMerge')
    const older = { _id: '1', discordId: 'a', lastDaily: new Date('2026-12-10'), dailyStreak: 9 }
    const newer = { _id: '2', discordId: 'a', lastDaily: new Date('2026-12-20'), dailyStreak: 2 }
    assert.equal(mergeUserXps([older, newer])[0].dailyStreak, 2)
    assert.equal(mergeUserXps([{ ...newer, _id: '0' }, older])[0].dailyStreak, 2)
})

test('!daily values come from the settings', () => {
    const saved = { ...config.daily }
    try {
        config.daily.xp = 50
        config.daily.supporterMultiplier = 2
        assert.equal(rules.dailyXp({ sup: true }), 100)
        assert.equal(aposta.stakeOf(), config.bet.amount > 0 ? config.bet.amount : 50)
    } finally {
        Object.assign(config.daily, saved)
    }
    assert.match(settings.validate('daily', { timeZone: 'Marte/Base' }), /time zone/)
    assert.match(settings.validate('daily', { xp: 0 }), /at least 1/)
    assert.equal(settings.validate('daily', { perDay: true, timeZone: 'Europe/London', resetHour: 6 }), null)
})

test('old game setting names are moved to the new ones', () => {
    const { migrateGame } = settings._test
    assert.deepEqual(migrateGame({ cooldownMinutes: 2, reward: 10 }), { value: { reward: 10, cooldownSeconds: 120 }, changed: true })
    assert.deepEqual(migrateGame({ acceptSeconds: 45 }), { value: { joinSeconds: 45 }, changed: true })
    assert.deepEqual(migrateGame({ amount: 5 }), { value: { amount: 5 }, changed: false })
})

test('aposta: the draw ends on the winner and takes 7 to 12 steps', () => {
    for (let count = 2; count <= 12; count++) {
        for (let w = 0; w < count; w++) {
            const steps = aposta.spinSteps(count, w)
            assert.equal(steps.at(-1), w)
            assert.ok(steps.length >= 7 && steps.length <= 12)
        }
    }
})

test('games: one at a time in the server, then the cooldown', () => {
    const { servers } = require('../lib/games')
    assert.equal(servers.blocked('g', 'x'), null)
    servers.start('g', 'x')
    assert.match(servers.blocked('g', 'x'), /already one/)
    assert.equal(servers.blocked('other', 'x'), null)
    servers.end('g', 'x', 60)
    assert.match(servers.blocked('g', 'x'), /can start in/)
    servers.end('g', 'y', 0)
    assert.equal(servers.blocked('g', 'y'), null)
})

test('8ball shows the question as it was written', () => {
    assert.equal(eightBall.original({ content: '!8ball  Vou ganhar\nhoje?' }, 'Vou ganhar hoje?'), 'Vou ganhar\nhoje?')
    assert.equal(eightBall.original({ isInteraction: true, content: '/8ball x' }, 'Vou ganhar?'), 'Vou ganhar?')
    assert.equal(eightBall.quote('a\nb'), '> a\n> b')
})
