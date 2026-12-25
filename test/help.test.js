const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const config = require('../config')
const { loadCommands } = require('../lib/loader')
const { setCommands, _test } = require('../lib/commandSettings')
const { fill } = require('../lib/commandTexts')
const commandHelp = require('../lib/commandHelp')
const help = require('../commands/misc/help')
const about = require('../commands/profile/about')

const commands = loadCommands(path.join(__dirname, '..', 'commands'))

async function run(t, args, { admin = false, settings = {} } = {}) {
    const before = config.commands
    config.commands = settings
    setCommands(commands)
    const sent = []
    const send = async (payload) => sent.push(payload)
    const message = { reply: send, channel: { send }, member: { permissions: { has: () => admin }, roles: { cache: new Set() } } }
    try {
        await help.run({ client: { commands }, message, args, t: (key, vars) => fill(help.texts[key], vars) })
    } finally {
        config.commands = before
        setCommands(commands)
        _test.reset()
    }
    return sent[0].embeds?.[0].toJSON() ?? sent[0]
}

test('!help lists every command an admin can use, whole, within the limits of Discord', async (t) => {
    const embed = await run(t, [], { admin: true })
    const text = embed.fields.map((f) => f.value).join('\n')
    for (const command of new Set(commands.values())) assert.ok(text.includes(`- ${command.description}`), command.name)
    assert.ok(embed.fields.length <= 25 && embed.fields.every((f) => f.value.length <= 1024))
    assert.ok(JSON.stringify(embed).length < 6000)
    for (const command of new Set(commands.values())) assert.ok(command.category in help.CATEGORIES, command.category)
})

test('long groups are split between lines', () => {
    const lines = Array.from({ length: 5 }, (_, i) => String(i).repeat(400))
    assert.deepEqual(help.fieldTexts(lines).map((x) => x.length), [801, 801, 400])
    assert.equal(help.fieldTexts(lines).join('\n'), lines.join('\n'))
})

test('!help <command> explains it, by name, alias or with the prefix', async (t) => {
    for (const name of ['rank', 'nivel', `${config.prefix}rank`, '/RANK']) {
        const embed = await run(t, [name], { settings: { rank: { cooldownSeconds: 5 } } })
        assert.equal(embed.title, `${config.prefix}rank`)
        assert.ok(embed.fields.some((f) => f.value.includes(`${config.prefix}rank @Ana`)))
        assert.ok(embed.fields.some((f) => f.value.includes('Wait 5 s')))
    }
    const renamed = await run(t, ['level'], { settings: { rank: { name: 'level' } } })
    assert.ok(renamed.fields.some((f) => f.value.includes(`${config.prefix}level @Ana`)))
})

test("!help doesn't explain commands the member can't use", async (t) => {
    assert.match((await run(t, ['award'])).content, /no command called "award"/)
    assert.match((await run(t, ['ping'], { admin: true, settings: { ping: { enabled: false } } })).content, /no command/)
    assert.equal((await run(t, ['award'], { admin: true })).title, `${config.prefix}award`)
})

test('every command can be explained, and the extra help is of commands that exist', async (t) => {
    const ids = new Set()
    for (const command of new Set(commands.values())) {
        const embed = await run(t, [command.name], { admin: true })
        assert.equal(embed.title, `${config.prefix}${command.name}`)
        ids.add(command.id)
    }
    for (const id of Object.keys(commandHelp)) assert.ok(ids.has(id), id)
})

test('!profile shows, !editprofile edits, and the old names and edits still work', () => {
    assert.equal(commands.get('about'), commands.get('profile'))
    assert.equal(commands.get('perfil'), commands.get('profile'))
    assert.equal(commands.get('profileedit'), commands.get('editprofile'))
    assert.ok(about.editArgs(['linktree', 'cozyalley']))
    assert.ok(about.editArgs(['<@100000000000000001>', 'gender', 'm']))
    assert.equal(about.editArgs(['ana', 'silva']), null)
    assert.equal(about.editArgs(['linktree']), null) // no value: never clears it
})
