const test = require('node:test')
const assert = require('node:assert')
const { format, fingerprint } = require('../lib/errorReport')

const ver = { number: '2.0.90', shortCommit: 'abc1234' }

test('formats an error as a code block under the Discord limit', () => {
    const [msg] = format([{ t: new Date('2026-12-06T22:20:05Z'), msg: 'dynamic-calls: boom\n    at x', count: 3 }], 'main', ver)
    assert.match(msg, /^\*\*Erro\*\* — bot main v2\.0\.90 \(abc1234\) <t:\d+:T> ×3\n```\ndynamic-calls: boom/)
    assert.ok(msg.endsWith('\n```'))

    const [long] = format([{ t: new Date(), msg: 'x'.repeat(5000), count: 1 }], 'main', ver)
    assert.ok(long.length <= 2000)
})

test('the same error with different IDs counts as a repeat', () => {
    const a = 'DiscordAPIError[10003]: Unknown Channel url: /channels/1579261151303434430'
    const b = 'DiscordAPIError[10003]: Unknown Channel url: /channels/1579261151303434999'
    assert.strictEqual(fingerprint(a), fingerprint(b))
    assert.notStrictEqual(fingerprint(a), fingerprint('Another error'))
})
