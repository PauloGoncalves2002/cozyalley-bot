const test = require('node:test')
const assert = require('node:assert/strict')
const config = require('../config')
const dm = require('../commands/bot/dm')
const { dmLogText, botLogText } = require('../lib/dmLog')

// DMs sent and not delivered also get a line in a "bot log" channel, like before the logging matrix
const BOT_LOG = '900000000000000001'
config.logging.dmSent = { console: true, channels: [BOT_LOG] }
config.logging.dmFailed = { console: true, channels: [BOT_LOG] }

const quiet = (t) => {
    t.mock.method(console, 'log', () => {})
    t.mock.method(console, 'warn', () => {})
    t.mock.method(console, 'error', () => {})
}

function setup({ content, closed = false, failCode = closed ? 50007 : null, mention = true }) {
    const logged = { dmLog: [], botLog: [], replies: [] }
    const send = (list) => async (msg) => {
        list.push(typeof msg === 'string' ? msg : msg.content)
        return { delete: async () => {} }
    }
    const cache = new Map([
        ['dm', { name: '📬│dm-log', type: 0, send: send(logged.dmLog) }],
        [BOT_LOG, { name: 'bot-log', type: 0, send: send(logged.botLog) }],
    ])
    cache.find = (fn) => [...cache.values()].find(fn)
    const target = { id: '111111111111111111', tag: 'ana', bot: false, sent: [] }
    target.send = async (text) => {
        if (failCode) throw Object.assign(new Error('Cannot send messages to this user'), { code: failCode })
        target.sent.push(text)
    }
    const member = { id: target.id, user: target }
    const guild = { channels: { cache }, members: { fetch: async (id) => (id === target.id ? member : null) } }
    const message = {
        content,
        author: { id: '222222222222222222', tag: 'mod' },
        guild,
        channel: { send: send(logged.replies) },
        mentions: { members: new Map(mention ? [[target.id, member]] : []) },
        attachments: new Map(),
        delete: async () => (logged.deleted = true),
    }
    message.mentions.members.first = () => message.mentions.members.values().next().value
    const args = content.slice(config.prefix.length).trim().split(/\s+/).slice(1)
    return { logged, target, message, args }
}

test('!dm sends the text with its line breaks and logs who sent it', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    quiet(t)
    const { logged, target, message, args } = setup({ content: `${config.prefix}dm <@111111111111111111> Olá!\nTudo bem?` })
    await dm.run({ message, args })
    assert.deepEqual(target.sent, ['Olá!\nTudo bem?'])
    assert.equal(logged.deleted, true)
    assert.equal(logged.dmLog[0], '📤 **Bot → <@111111111111111111> (ana, 111111111111111111)** · mod · sent by <@222222222222222222> (mod, 222222222222222222)\n> Olá!\n> Tudo bem?')
    assert.equal(logged.botLog[0], '📬 Sent the mod DM to <@111111111111111111> (ana, 111111111111111111) (by <@222222222222222222> (mod, 222222222222222222))')
    assert.match(logged.replies[0], /DM sent to ana/)
})

test('!dm by ID, closed DMs, and missing parts', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    quiet(t)
    const closed = setup({ content: `${config.prefix}dm 111111111111111111 oi`, closed: true, mention: false })
    await dm.run(closed)
    assert.match(closed.logged.replies[0], /doesn't accept DMs/)
    assert.match(closed.logged.dmLog[0], /not delivered \(DMs closed\)/)
    assert.match(closed.logged.botLog[0], /^📪 Couldn't send the mod DM/)

    const noText = setup({ content: `${config.prefix}dm <@111111111111111111>` })
    await dm.run(noText)
    assert.match(noText.logged.replies[0], /Nothing to send/)
    assert.equal(noText.target.sent.length, 0)

    const nobody = setup({ content: `${config.prefix}dm hello`, mention: false })
    await dm.run(nobody)
    assert.match(nobody.logged.replies[0], /Who\?/)
})

test('slash /dm takes the text option as is', () => {
    assert.equal(dm.dmText({ isInteraction: true }, ['<@1>', 'olá', 'tu']), 'olá tu')
})

test('log texts without a mod stay as before', () => {
    const user = { id: '9', tag: 'bob' }
    assert.equal(botLogText({ user, kind: 'welcome', status: 'sent' }), '📬 Sent the welcome DM to <@9> (bob, 9)')
    assert.equal(dmLogText({ user, direction: 'out', kind: 'welcome', content: 'hi' }), '📤 **Bot → <@9> (bob, 9)** · welcome\n> hi')
})

test('!dm to a member with DMs from the server turned off (50278): a clear answer, not an error', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    quiet(t)
    const s = setup({ content: `${config.prefix}dm <@111111111111111111> test`, failCode: 50278 })
    await dm.run(s)
    assert.match(s.logged.replies[0], /turned off DMs from this server/)
    assert.match(s.logged.dmLog[0], /not delivered \(DMs from the server turned off\)/)
    assert.match(s.logged.botLog[0], /: DMs from the server turned off$/)

    const other = setup({ content: `${config.prefix}dm <@111111111111111111> test`, failCode: 50001 })
    await assert.rejects(dm.run(other), /Cannot send/) // anything else is still a real error
})
