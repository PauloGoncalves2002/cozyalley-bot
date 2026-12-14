const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { ApplicationCommandOptionType } = require('discord.js')
const { loadCommands } = require('../lib/loader')
const { buildCommandData, argsFrom, messageFromInteraction } = require('../lib/slashCommands')
const { parseLinktree } = require('../commands/misc/linktree')

const commands = loadCommands(path.join(__dirname, '..', 'commands'))

test('every command becomes a valid slash command', () => {
    const data = buildCommandData(commands)
    assert.equal(data.length, new Set(commands.values()).size)
    for (const command of data) {
        assert.match(command.name, /^[a-z0-9_-]{1,32}$/)
        assert.ok(command.description.length >= 1 && command.description.length <= 100, command.name)
        // Discord rejects required options after optional ones
        const required = command.options.map((o) => o.required)
        assert.deepEqual(required, [...required].sort((a, b) => b - a), command.name)
        for (const option of command.options) assert.match(option.name, /^[a-z0-9_-]{1,32}$/)
    }
    const award = data.find((c) => c.name === 'award')
    assert.equal(award.default_member_permissions, '8') // admins only
    assert.deepEqual(award.options.map((o) => o.type), [ApplicationCommandOptionType.User, ApplicationCommandOptionType.Integer, ApplicationCommandOptionType.String])
    assert.equal(data.find((c) => c.name === 'ping').default_member_permissions, null)
})

/** A fake slash command interaction with the given option values. */
function fakeInteraction(values = {}, members = {}) {
    const sent = []
    const interaction = {
        id: '1',
        user: { id: 'u1', tag: 'user' },
        member: { id: 'u1' },
        createdTimestamp: 123,
        guild: { members: { cache: new Map(Object.entries(members)) } },
        channel: { name: 'general', send: async (payload) => (sent.push(['channel', payload]), { payload }) },
        options: {
            get: (name) => (name in values ? { value: values[name] } : null),
            getMember: (name) => members[values[name]] ?? null,
        },
        editReply: async (payload) => sent.push(['reply', payload]),
        fetchReply: async () => ({ fetched: true }),
        deleteReply: async () => sent.push(['delete']),
    }
    return { interaction, sent }
}

test('options become the same words a prefix command gets', () => {
    const award = commands.get('award')
    const { interaction } = fakeInteraction({ user: '200000000000000001', xp: 50, reason: 'helped  a lot' })
    assert.deepEqual(argsFrom(award, interaction), ['<@200000000000000001>', '50', 'helped', 'a', 'lot'])

    const limit = commands.get('limit') // no slash options: one text option from its usage
    assert.deepEqual(argsFrom(limit, fakeInteraction({ args: ' auto ' }).interaction), ['auto'])
    assert.deepEqual(argsFrom(limit, fakeInteraction({}).interaction), [])
})

test('the first answer goes to the interaction, later ones to the channel', async () => {
    const alice = { id: '200000000000000001', user: { tag: 'alice' } }
    const { interaction, sent } = fakeInteraction({ user: alice.id }, { [alice.id]: alice })
    const command = commands.get('rank')
    const message = messageFromInteraction(interaction, command, argsFrom(command, interaction))

    assert.equal(message.content, '/rank <@200000000000000001>')
    assert.equal(message.mentions.members.first(), alice)
    assert.equal(message.channel.name, 'general')

    await message.reply('first')
    await message.channel.send('second')
    assert.deepEqual(sent, [['reply', { content: 'first' }], ['channel', { content: 'second' }]])
    assert.equal(message.state.answered, true)
})

test("the interaction's reply is edited through the interaction", async () => {
    const { interaction, sent } = fakeInteraction({ text: 'hello' })
    const message = messageFromInteraction(interaction, commands.get('rank'), [])
    const reply = await message.reply('first')
    await reply.edit({ content: 'edited' })
    assert.deepEqual(sent, [['reply', { content: 'first' }], ['reply', { content: 'edited' }]])
})

test('private (ephemeral) commands still post channel messages publicly', async () => {
    const { interaction, sent } = fakeInteraction({ text: 'hello' })
    const message = messageFromInteraction(interaction, commands.get('say'), ['hello'])
    await message.channel.send('hello')
    assert.deepEqual(sent, [['channel', 'hello']])
    assert.equal(message.state.answered, false)
})

test('linktree accepts names, @names and links', () => {
    assert.equal(parseLinktree('cozyalley'), 'cozyalley')
    assert.equal(parseLinktree('@cozy.alley_1'), 'cozy.alley_1')
    assert.equal(parseLinktree('https://linktr.ee/cozyalley?utm=x'), 'cozyalley')
    assert.equal(parseLinktree('linktr.ee/cozyalley/'), 'cozyalley')
    assert.equal(parseLinktree('https://evil.com/x'), null)
    assert.equal(parseLinktree('two words'), null)
    assert.equal(parseLinktree(''), null)
})
