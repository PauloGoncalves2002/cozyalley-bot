const test = require('node:test')
const assert = require('node:assert/strict')
const { parseCallLog, parseMemberLog, callTime, MAX_SESSION } = require('../lib/history')

const ID = '123456789012345678'
const at = (s) => Date.parse(s)
const callMsg = (what, when, who = `<@${ID}> (${ID})`) => ({ createdTimestamp: at(when), embeds: [{ fields: [{ name: 'Who:', value: who }, { name: 'Where:', value: 'Call' }, { name: 'What:', value: what }] }] })

test('call log embeds are read, old and new', () => {
    assert.deepEqual(parseCallLog(callMsg('Joined the channel', '2021-05-01T10:00:00Z')), { u: ID, at: at('2021-05-01T10:00:00Z'), what: 'join', where: 'Call' })
    assert.equal(parseCallLog(callMsg('Left the channel', '2021-05-01T10:00:00Z')).what, 'leave')
    const moved = { createdTimestamp: 1, embeds: [{ fields: [{ name: 'Who:', value: `<@!${ID}> (${ID})` }, { name: 'Where(old):', value: 'a' }, { name: 'What:', value: 'Changed channel' }] }] }
    assert.equal(parseCallLog(moved).what, 'move')
    assert.equal(parseCallLog({ embeds: [] }), null)
    assert.equal(parseCallLog({ content: 'hello' }), null)
})

test('joins & leaves log embeds are read', () => {
    const msg = (title) => ({ createdTimestamp: 5, embeds: [{ title, fields: [{ name: 'someone#0', value: ID }, { name: 'Invited by x', value: '987654321098765432' }] }] })
    assert.deepEqual(parseMemberLog(msg('A user has joined CozyAlley')), { u: ID, at: 5, kind: 'join', tag: 'someone#0' })
    assert.equal(parseMemberLog(msg('A user has returned to CozyAlley')).kind, 'return')
    assert.equal(parseMemberLog(msg('A user has left CozyAlley')).kind, 'leave')
    assert.equal(parseMemberLog(msg('Something else')), null)
})

test('call time: sessions split at midnight, moves keep the session, missed leaves are dropped', () => {
    const events = [
        { u: ID, at: at('2021-05-01T23:00:00Z'), what: 'join' },
        { u: ID, at: at('2021-05-01T23:30:00Z'), what: 'move' },
        { u: ID, at: at('2021-05-02T01:00:00Z'), what: 'leave' },
        { u: 'b', at: at('2021-05-03T10:00:00Z'), what: 'join' },
        { u: 'b', at: at('2021-05-03T10:00:00Z') + MAX_SESSION + 1, what: 'leave' }, // too long: bot was offline
        { u: 'c', at: at('2021-05-04T10:00:00Z'), what: 'move' }, // its join was missed
        { u: 'c', at: at('2021-05-04T10:30:00Z'), what: 'leave' },
    ]
    const out = callTime(events)
    assert.equal(out.get(`${ID}|${at('2021-05-01')}`), 3_600_000)
    assert.equal(out.get(`${ID}|${at('2021-05-02')}`), 3_600_000)
    assert.equal(out.has(`b|${at('2021-05-03')}`), false)
    assert.equal(out.get(`c|${at('2021-05-04')}`), 1_800_000)
    // cut at `until`
    assert.equal(callTime(events, at('2021-05-02T00:30:00Z')).get(`${ID}|${at('2021-05-02')}`), 1_800_000)
})
