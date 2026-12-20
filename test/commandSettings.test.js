const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const config = require('../config')
const settings = require('../lib/settings')
const { loadCommands } = require('../lib/loader')
const { buildCommandData } = require('../lib/slashCommands')
const commandSettings = require('../lib/commandSettings')
const { isCommandEnabled, isCommandAvailable, checkUse, setCommands, describeCommands, validateCommands } = commandSettings

const commands = loadCommands(path.join(__dirname, '..', 'commands'))

const MOD_ROLE = config.roles.mod
/** A message-like object from a member, in a channel. */
function msg({ id = 'u1', mod = false, channel = '100000000000000001', parent = null } = {}) {
    return {
        author: { id },
        channel: { id: channel, parentId: parent },
        member: { permissions: { has: () => false }, roles: { cache: new Set(mod ? [MOD_ROLE] : []) } },
    }
}

function withCommands(t, value) {
    const before = config.commands
    config.commands = value
    setCommands(commands)
    t.after(() => {
        config.commands = before
        commandSettings._test.reset()
    })
}

test('commands are on unless switched off, by name or alias', (t) => {
    withCommands(t, { play: { enabled: false } })
    assert.equal(isCommandEnabled('play'), false)
    assert.equal(isCommandEnabled(commands.get('play')), false)
    assert.equal(isCommandEnabled('limit'), true)
    assert.equal(isCommandEnabled('ajuda'), true) // alias of help
    assert.equal(isCommandEnabled('nope'), false) // unknown
})

test('a switched-off command leaves the / menu', (t) => {
    withCommands(t, { ping: { enabled: false } })
    const names = buildCommandData(commands).map((c) => c.name)
    assert.ok(!names.includes('ping'))
    assert.ok(names.includes('help'))
})

test('checkUse: off, mods only, channels and the wait (mods skip the last two)', (t) => {
    withCommands(t, {
        ping: { enabled: false },
        about: { modsOnly: true },
        rank: { channels: ['100000000000000002'] },
        top: { cooldownSeconds: 30 },
    })
    const get = (name) => commands.get(name)
    assert.match(checkUse(get('ping'), msg({ mod: true })), /desligado/)
    assert.match(checkUse(get('about'), msg()), /só para mods/)
    assert.equal(checkUse(get('about'), msg({ mod: true })), null)
    assert.equal(isCommandAvailable('about', msg().member), false)
    assert.equal(isCommandAvailable('about', msg({ mod: true }).member), true)

    assert.match(checkUse(get('rank'), msg()), /só funciona em <#100000000000000002>/)
    assert.equal(checkUse(get('rank'), msg({ channel: '100000000000000002' })), null)
    assert.equal(checkUse(get('rank'), msg({ channel: '100000000000000009', parent: '100000000000000002' })), null) // a thread in it
    assert.equal(checkUse(get('rank'), msg({ mod: true })), null)

    assert.equal(checkUse(get('top'), msg(), 1_000_000), null)
    assert.match(checkUse(get('top'), msg(), 1_010_000), /Espera 20 s/)
    assert.equal(checkUse(get('top'), msg({ id: 'u2' }), 1_010_000), null) // per member
    assert.equal(checkUse(get('top'), msg(), 1_031_000), null)
    assert.equal(checkUse(get('top'), msg({ mod: true }), 1_031_500), null)
})

test('command settings are validated', () => {
    assert.equal(validateCommands({ play: { enabled: false, cooldownSeconds: 10, channels: ['100000000000000001'], modsOnly: true } }), null)
    assert.match(validateCommands({ 'Bad Name': {} }), /not a command name/)
    assert.match(validateCommands({ play: { nope: 1 } }), /Unknown setting/)
    assert.match(validateCommands({ play: { enabled: 'no' } }), /true or false/)
    assert.match(validateCommands({ play: { cooldownSeconds: -1 } }), /cooldownSeconds/)
    assert.match(validateCommands({ play: { cooldownSeconds: 1.5 } }), /cooldownSeconds/)
    assert.match(validateCommands({ play: { channels: ['#music'] } }), /channel IDs/)
    assert.match(validateCommands({ play: { channels: ['100000000000000001', '100000000000000001'] } }), /twice/)
    assert.match(settings.validate('commands', []), /must be an object/)
})

test('the panel gets one entry per command', () => {
    const list = describeCommands(commands)
    assert.equal(list.length, new Set(commands.values()).size)
    const help = list.find((c) => c.name === 'help')
    assert.deepEqual(help.aliases, ['ajuda', 'commands'])
    assert.equal(help.category, 'misc')
    assert.equal(list.find((c) => c.name === 'award').permissions, true)
})

test("the games' old on/off switches move to the command settings", async (t) => {
    t.mock.method(console, 'log', () => {})
    const docs = new Map()
    const collection = {
        findOne: async ({ _id }) => docs.get(_id) ?? null,
        updateOne: async ({ _id }, { $set }) => docs.set(_id, { _id, ...docs.get(_id), ...$set }),
    }
    const id = `config:${config.mode}`
    docs.set(id, { _id: id, values: { bet: { enabled: false, amount: 5 }, wyr: { enabled: true }, eightBall: { enabled: false }, commands: { '8ball': { enabled: true } } } })
    await settings.load({ db: { collection: () => collection } })
    const saved = docs.get(id).values
    assert.deepEqual(saved.bet, { amount: 5 })
    assert.deepEqual(saved.wyr, {})
    assert.deepEqual(saved.commands, { aposta: { enabled: false }, '8ball': { enabled: true } }) // a newer switch wins
    assert.equal(config.commands.aposta.enabled, false)
    assert.equal(config.bet.amount, 5)
    for (const section of ['bet', 'wyr', 'eightBall', 'commands']) await settings.reset(section)
    assert.deepEqual(config.commands, {})
})
