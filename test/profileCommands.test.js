const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const User = require('../models/user-schema')
const Award = require('../models/award-schema')
const Warn = require('../models/warn-schema')
const xpStore = require('../lib/xpStore')
const names = require('../lib/names')
const { loadCommands } = require('../lib/loader')
const { setCommands, _test } = require('../lib/commandSettings')
const { fill } = require('../lib/commandTexts')

const commands = loadCommands(path.join(__dirname, '..', 'commands'))
const query = (value) => {
    const q = { sort: () => q, limit: () => q, lean: () => q, then: (ok, no) => Promise.resolve(value).then(ok, no) }
    return q
}

/** Runs a command as `Ana` (id 1), with the database and XP store faked. */
async function run(t, name, args = [], { admin = false } = {}) {
    setCommands(commands)
    t.after(() => _test.reset())
    const user = { discordId: '1', gender: 'f', local: 'Lisbon', description: 'Hi', rank: 3 }
    t.mock.method(console, 'log', () => {})
    t.mock.method(User, 'findOne', () => query(user))
    t.mock.method(User, 'find', () => query([]))
    t.mock.method(User, 'countDocuments', () => query(0))
    t.mock.method(Award, 'find', () => query([{ xp: 50, reason: 'nice', timestamp: new Date() }]))
    t.mock.method(Warn, 'find', () => query([]))
    t.mock.method(names, 'who', async () => new Map())
    t.mock.method(xpStore, 'getInvites', async () => ({ inviter: null, invited: [] }))
    t.mock.method(xpStore, 'getOwnXp', async () => ({ n: { mainChat: 4 }, chat: { mainChat: 40 }, callMs: 60_000, call: 7 }))
    t.mock.method(xpStore, 'getXp', async () => ({ totalXp: 100, chatXp: 40, callXp: 7, gamesXp: -5 }))
    const sent = []
    const send = async (payload) => sent.push(payload)
    const member = {
        id: '1', displayName: 'Ana', displayColor: 0, displayHexColor: '#000000',
        user: { id: '1', username: 'ana', tag: 'ana', bot: false, displayAvatarURL: () => 'https://example.com/a.png' },
        permissions: { has: () => admin }, roles: { cache: new Map(), color: null },
    }
    const message = { client: {}, author: { id: '1', tag: 'ana' }, member, guild: { members: { cache: new Map([['1', member]]) } }, channel: { id: '9', name: 'bots', send }, reply: send, content: `!${name}` }
    const command = commands.get(name)
    await command.run({ client: { commands }, message, args, t: (key, vars) => fill(command.texts[key], vars) })
    return sent[0]
}

test('!profile shows only who the member is, not the XP', async (t) => {
    const { embeds } = await run(t, 'about')
    assert.equal(embeds.length, 1)
    const embed = embeds[0].toJSON()
    assert.equal(embed.title, 'Ana - Profile')
    assert.ok(embed.fields.some((f) => f.value === 'Lisbon'))
    assert.match(embed.footer.text, /editprofile$/)
    assert.doesNotMatch(JSON.stringify(embed), /xp/i)
})

test('!xp is for everyone; the records behind it are for admins', async (t) => {
    const { embeds } = await run(t, 'xp')
    assert.equal(embeds.length, 2)
    assert.doesNotMatch(JSON.stringify(embeds), /Last awards|nice/)
    assert.match(JSON.stringify(embeds), /Casual-chat:\*\* 4 \(40 xp\)/)
    assert.equal(embeds[0].toJSON().fields.find((f) => f.name === 'Games:').value, '-5')

    const admin = await run(t, 'xp', [], { admin: true })
    assert.equal(admin.embeds.length, 3)
    assert.match(JSON.stringify(admin.embeds[2]), /nice/)
})

test('an edit written the old way reaches !editprofile', async (t) => {
    const reply = await run(t, 'profile', ['gender', 'x'])
    assert.equal(reply, 'The gender must be M or F')
})
