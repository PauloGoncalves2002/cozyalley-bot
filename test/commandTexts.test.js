const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const config = require('../config')
const { loadCommands } = require('../lib/loader')
const { fill, textsFor, validateTexts } = require('../lib/commandTexts')
const { validateCommands } = require('../lib/commandSettings')

const dir = path.join(__dirname, '..', 'commands')
const commands = loadCommands(dir)

test('placeholders are filled, unknown ones stay', () => {
    assert.equal(fill('Hi {name}, {count} xp', { name: 'Ana', count: 5 }), 'Hi Ana, 5 xp')
    assert.equal(fill('Hi {name}', {}), 'Hi {name}')
})

test('a text saved in the panel replaces the default', (t) => {
    const before = config.commands
    t.after(() => (config.commands = before))
    config.commands = { ping: { texts: { wait: 'Pinging {who}…' } } }
    const tr = textsFor('ping', { wait: 'Calculating ping...', result: 'Bot latency: {bot}ms' })
    assert.equal(tr('wait', { who: 'Discord' }), 'Pinging Discord…')
    assert.equal(tr('result', { bot: 12 }), 'Bot latency: 12ms')
    config.commands = { ping: { texts: { wait: '   ' } } } // empty = the default
    assert.equal(tr('wait'), 'Calculating ping...')
})

test('saved texts are checked', () => {
    assert.equal(validateTexts('x', { a: 'b' }), null)
    assert.match(validateTexts('x', []), /must be an object/)
    assert.match(validateTexts('x', { a: 1 }), /must be a text/)
    assert.match(validateTexts('x', { 'a b': 'c' }), /not a text name/)
    assert.match(validateCommands({ ping: { texts: { wait: 'x'.repeat(2001) } } }), /2000/)
})

test("every text a command uses is in its texts, in English", () => {
    const files = []
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : files.push(path.join(d, e.name))))
    walk(dir)
    for (const file of files) {
        const command = require(file)
        const source = fs.readFileSync(file, 'utf8')
        const used = [...source.matchAll(/\bt\('(\w+)'/g)].map((m) => m[1])
        for (const key of used) assert.ok(key in (command.texts ?? {}), `${path.relative(dir, file)}: t('${key}') has no text`)
        for (const [key, text] of Object.entries(command.texts ?? {})) {
            assert.equal(typeof text, 'string', `${command.name}.${key}`)
            assert.doesNotMatch(text, /\b(não|você|aposta|jogador|ninguém|perguntas?)\b/i, `${command.name}.${key} looks Portuguese`)
        }
    }
    // the music commands share "nothing is playing"
    assert.ok('nothingPlaying' in commands.get('pause').texts)
})
