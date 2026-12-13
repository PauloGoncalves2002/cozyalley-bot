const test = require('node:test')
const assert = require('node:assert/strict')
const config = require('../config')
const settings = require('../lib/settings')
const rules = require('../lib/xpRules')
const xpStore = require('../lib/xpStore')
const { computeXp } = require('../lib/xpGraph')
const { cooldowns, stableRandom } = require('../lib/games')
const eightBall = require('../commands/fun/8ball')
const aposta = require('../commands/fun/aposta')
const quemdisse = require('../commands/fun/quemdisse')
const wyr = require('../commands/fun/wyr')

test('8ball: same person and question always get the same answer, whatever the writing', () => {
    const a = eightBall.answer('1', 'Vou ganhar hoje?')
    assert.equal(eightBall.answer('1', 'vou ganhar HOJE'), a)
    assert.equal(eightBall.answer('1', 'Vóu ganhar hoje!!'), a)
    assert.ok(['Sim', 'Não', 'Complicado'].includes(a))
})

test('8ball: mostly Sim or Não, rarely Complicado', () => {
    const counts = { Sim: 0, Não: 0, Complicado: 0 }
    for (let i = 0; i < 4000; i++) counts[eightBall.answer(String(i), 'pergunta', 5)]++
    assert.ok(counts.Complicado > 100 && counts.Complicado < 320, JSON.stringify(counts))
    assert.ok(Math.abs(counts.Sim - counts.Não) < 300, JSON.stringify(counts))
    for (let i = 0; i < 200; i++) assert.notEqual(eightBall.answer(String(i), 'x', 0), 'Complicado')
    assert.equal(eightBall.answer('1', 'x', 100), 'Complicado')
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
    assert.equal(settings.validate('bet', { amount: 200, enabled: false }), null)
    assert.equal(settings.validate('wyr', { questions: [{ a: 'x', b: 'y' }] }), null)
})
