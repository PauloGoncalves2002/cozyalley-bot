const test = require('node:test')
const assert = require('node:assert/strict')
const { numberWithSpaces, msToTime, getAge, getMember, memberColor, logError } = require('../lib/utils')

test('numberWithSpaces groups thousands and rounds', () => {
    assert.equal(numberWithSpaces(1234567.6), '1 234 568')
    assert.equal(numberWithSpaces(999), '999')
    assert.equal(numberWithSpaces(undefined), '0')
    assert.equal(numberWithSpaces(-12345), '-12 345')
})

test('msToTime formats hours, minutes and seconds', () => {
    assert.equal(msToTime(0), '0:00:00')
    assert.equal(msToTime(3_723_000), '1:02:03')
    assert.equal(msToTime(90_000_000), '25:00:00')
    assert.equal(msToTime(-61_000), '-0:01:01')
    assert.equal(msToTime(), '0:00:00')
})

test('getAge counts full years and rejects bad dates', () => {
    const now = new Date()
    const birthday = (years, dayOffset = 0) => new Date(now.getFullYear() - years, now.getMonth(), now.getDate() + dayOffset)
    assert.equal(getAge(birthday(20)), 20)
    assert.equal(getAge(birthday(20, 1)), 19) // birthday is tomorrow
    assert.equal(getAge('not a date'), undefined)
    assert.equal(getAge(new Date(now.getFullYear() + 1, 0, 1)), 0) // future dates are never negative
})

function fakeMessage() {
    const member = (id, displayName, tag) => ({ id, displayName, user: { tag, username: tag } })
    const author = member('100000000000000001', 'Author', 'author')
    const alice = member('100000000000000002', 'Alice', 'alice_99')
    const ilike = member('100000000000000003', 'i like p90', 'p90fan')
    const cache = new Map([author, alice, ilike].map((m) => [m.id, m]))
    return { member: author, alice, ilike, guild: { members: { cache } } }
}

test('getMember finds by mention, ID or name; the author when empty, null when nobody matches', () => {
    const message = fakeMessage()
    assert.equal(getMember(message, '100000000000000002'), message.alice)
    assert.equal(getMember(message, '<@100000000000000002>'), message.alice)
    assert.equal(getMember(message, '<@!100000000000000002>'), message.alice)
    assert.equal(getMember(message, 'ali'), message.alice)
    assert.equal(getMember(message, 'ALICE_99'), message.alice)
    assert.equal(getMember(message, 'i like p90'), message.ilike) // the whole name, spaces included
    assert.equal(getMember(message, 'i'), message.ilike) // the start of a name beats "contains" (Alice, Author...)
    assert.equal(getMember(message, 'nobody'), null)
    assert.equal(getMember(message, '100000000000000009'), null) // not in the server
    assert.equal(getMember(message), message.member)
})

test('memberColor falls back to white', () => {
    assert.equal(memberColor({ displayHexColor: '#000000' }), '#ffffff')
    assert.equal(memberColor({ displayHexColor: '#ff00aa' }), '#ff00aa')
})

test('logError logs and returns null; with ignoreGone it skips "already gone" errors', (t) => {
    const logged = []
    t.mock.method(console, 'error', (...args) => logged.push(args))
    assert.equal(logError('doing x')(new Error('boom')), null)
    assert.equal(logError('doing y', { ignoreGone: true })(Object.assign(new Error('Unknown Message'), { code: 10008 })), null)
    assert.equal(logError('doing z', { ignoreGone: true })(Object.assign(new Error('Missing Access'), { code: 50001 })), null)
    assert.deepEqual(logged.map((args) => args[0]), ['doing x:', 'doing z:'])
})
