const test = require('node:test')
const assert = require('node:assert/strict')
const config = require('../config')
const log = require('../lib/logRoutes')
const settings = require('../lib/settings')
const status = require('../commands/mod/status')

function fakeGuild() {
    const sent = {}
    const channel = (id, name) => ({ id, name, type: 0, send: async (msg) => ((sent[id] ??= []).push(msg), { id: 'm', channel: { name } }) })
    const cache = new Map([
        ['100000000000000001', channel('100000000000000001', 'a')],
        ['100000000000000002', channel('100000000000000002', 'b')],
        ['300000000000000003', channel('300000000000000003', '📬│dm-log')],
    ])
    cache.find = (fn) => [...cache.values()].find(fn)
    return { sent, channels: { cache, fetch: async (id) => cache.get(id) ?? Promise.reject(new Error('Unknown Channel')) } }
}

test('a log goes to the console and to every channel of its route', async (t) => {
    const lines = []
    t.mock.method(console, 'log', (text) => lines.push(text))
    t.mock.method(console, 'warn', () => {})
    const saved = config.logging.memberNick
    t.after(() => (config.logging.memberNick = saved))
    const guild = fakeGuild()

    config.logging.memberNick = { console: true, channels: ['100000000000000001', '100000000000000002', 'auto:dm-log', '999999999999999999'] }
    log.console('memberNick', 'ana is now anna')
    const posted = await log.post('memberNick', 'ana is now anna', guild)
    assert.deepEqual(lines, ['ana is now anna'])
    assert.equal(posted.length, 3) // the unknown channel only gives a warning
    assert.equal(guild.sent['100000000000000001'][0].content, 'ana is now anna')
    assert.deepEqual(guild.sent['100000000000000002'][0].allowedMentions, { parse: [] })
    assert.equal(guild.sent['300000000000000003'].length, 1) // auto:dm-log found by name
    assert.equal(console.warn.mock.callCount(), 1)

    config.logging.memberNick = { console: false, channels: [] }
    log.console('memberNick', 'hidden')
    assert.deepEqual(await log.post('memberNick', 'hidden', guild), [])
    assert.equal(lines.length, 1)
    assert.equal(log.hasChannels('memberNick'), false)
})

test('!status shows and changes the presence', async (t) => {
    const changes = []
    t.mock.method(console, 'log', () => {})
    t.mock.method(settings, 'set', async (section, value) => {
        const error = settings.validate(section, value)
        if (error) throw new Error(error)
        changes.push(value)
    })
    const replies = []
    const message = { author: { tag: 'mod' }, reply: async (text) => replies.push(text), channel: { send: async (text) => replies.push(text) } }
    await status.run({ message, args: [] })
    assert.match(replies[0], /Status: \*\*online\*\* · watching \*\*cozyalley.net\*\*/)
    await status.run({ message, args: ['dnd', 'playing', 'a', 'game'] })
    assert.deepEqual(changes[0], { status: 'dnd', activity: 'playing', text: 'a game' })
    await status.run({ message, args: ['listening', 'lofi'] })
    assert.deepEqual(changes[1], { status: 'online', activity: 'listening', text: 'lofi' })
    await status.run({ message, args: ['idle'] })
    assert.deepEqual(changes[2], { ...config.presence, status: 'idle' })
})
