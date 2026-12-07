const test = require('node:test')
const assert = require('node:assert/strict')
const { numberWithSpaces, msToTime, getAge, getMember, memberColor } = require('../lib/utils')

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
    const member = (id, displayName, tag) => ({ id, displayName, user: { tag } })
    const author = member('100000000000000001', 'Author', 'author')
    const alice = member('100000000000000002', 'Alice', 'alice_99')
    const cache = new Map([author, alice].map((m) => [m.id, m]))
    cache.find = (fn) => [...cache.values()].find(fn)
    return { member: author, alice, guild: { members: { cache } }, mentions: { members: { first: () => undefined } } }
}

test('getMember finds by ID, name or tag, else the author', () => {
    const message = fakeMessage()
    assert.equal(getMember(message, '100000000000000002'), message.alice)
    assert.equal(getMember(message, 'ali'), message.alice)
    assert.equal(getMember(message, 'ALICE_99'), message.alice)
    assert.equal(getMember(message, 'nobody'), message.member)
    assert.equal(getMember(message), message.member)
})

test('memberColor falls back to white', () => {
    assert.equal(memberColor({ displayHexColor: '#000000' }), '#ffffff')
    assert.equal(memberColor({ displayHexColor: '#ff00aa' }), '#ff00aa')
})
