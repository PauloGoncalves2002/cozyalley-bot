const test = require('node:test')
const assert = require('node:assert/strict')
const config = require('../config')
const settings = require('../lib/settings')
const { exportSettings, toText, fileName, preview, importSettings } = require('../lib/settingsFile')
const { createWebServer } = require('../lib/web/server')
const command = require('../commands/bot/settings')

const KEY = 'tautulli-secret-key'

/** The settings module on a fake database, back to the defaults at the end. */
async function setup(t, values = {}) {
    for (const method of ['log', 'warn', 'error']) t.mock.method(console, method, () => {})
    const db = { doc: { values }, saves: 0, fail: false }
    const collection = {
        findOne: async () => db.doc,
        updateOne: async (_, { $set }) => {
            if (db.fail) throw new Error('database down')
            db.saves++
            db.doc = structuredClone($set)
        },
    }
    await settings.load({ db: { collection: () => collection } })
    t.after(async () => {
        db.fail = false
        for (const key of Object.keys(settings.SECTIONS)) await settings.reset(key)
    })
    return db
}
/** Exported and read back from the text, like a real file. */
const exported = () => JSON.parse(toText(exportSettings()))

test('an exported file has every section, no API key, and imports back with nothing to change', async (t) => {
    await setup(t, { plex: { apiKey: KEY, url: 'http://192.168.1.64:8181' }, daily: { xp: 150 } })
    const file = exported()
    assert.deepEqual(Object.keys(file.settings), Object.keys(settings.SECTIONS))
    assert.ok(!toText(file).includes(KEY))
    assert.equal(file.settings.daily.xp, 150)
    assert.equal(file.settings.plex.url, 'http://192.168.1.64:8181')
    assert.match(fileName(new Date('2026-12-25T10:00:00Z')), /^cozyalley-settings-main-2026-12-25\.json$/)
    const p = preview(file)
    assert.deepEqual([p.changes, p.unknown, p.otherMode], [[], [], false])
    await assert.rejects(importSettings(file), /Nothing to change/)
})

test('a Tautulli address with a login in it is left out', async (t) => {
    await setup(t, { plex: { url: 'http://me:pass@host:8181' } })
    const file = exported()
    assert.equal('url' in file.settings.plex, false)
    assert.deepEqual(preview(file).changes, [])
})

test('importing brings the settings back with one save, and keeps the API key', async (t) => {
    const db = await setup(t, { plex: { apiKey: KEY, minHours: 7 }, daily: { xp: 150 }, commands: { ping: { enabled: false } } })
    const file = exported()
    for (const key of ['daily', 'commands']) await settings.reset(key)
    await settings.set('plex', { apiKey: KEY, minHours: 2 })
    await settings.set('wyr', { seconds: 99 })

    const p = preview(file)
    assert.deepEqual(p.changes.map((c) => c.key).sort(), ['commands', 'daily', 'plex', 'wyr'])
    const daily = p.changes.find((c) => c.key === 'daily')
    assert.deepEqual(daily.diffs, [{ path: 'daily.xp', from: 100, to: 150 }])
    assert.equal(daily.recalculatesXp, true)
    assert.equal(p.changes.find((c) => c.key === 'wyr').toDefault, true)

    db.saves = 0
    const changed = []
    const listen = (section) => changed.push(section)
    settings.events.on('change', listen)
    t.after(() => settings.events.off('change', listen))
    const result = await importSettings(file)
    assert.equal(db.saves, 1)
    assert.deepEqual(changed.sort(), ['commands', 'daily', 'plex', 'wyr'])
    assert.equal(config.daily.xp, 150)
    assert.equal(config.plex.minHours, 7)
    assert.equal(config.plex.apiKey, KEY)
    assert.deepEqual(config.commands, { ping: { enabled: false } })
    assert.equal('wyr' in db.doc.values, false) // same as config.js: not saved

    // the file from before undoes it
    assert.ok(!JSON.stringify(result.previous).includes(KEY))
    await importSettings(result.previous)
    assert.equal(config.daily.xp, 100)
    assert.equal(config.plex.minHours, 2)
    assert.equal(config.wyr.seconds, 99)
    assert.deepEqual(config.commands, {})
})

test('only the chosen sections are imported, and plain values wait for a restart', async (t) => {
    await setup(t)
    const file = exported()
    file.settings.daily.xp = 200
    file.settings.prefix = '$'
    const { changed, needsRestart } = await importSettings(file, ['prefix'])
    assert.deepEqual([changed, needsRestart], [['prefix'], ['Prefixo']])
    assert.equal(config.daily.xp, 100)
    assert.equal(config.prefix, '!')
    assert.equal(exported().settings.prefix, '$')
})

test('a bad section is refused and nothing changes; the others can still be chosen', async (t) => {
    const db = await setup(t)
    const file = exported()
    file.settings.daily.xp = 200
    file.settings.bet.maxPlayers = 1
    file.settings.nope = 1
    const p = preview(file)
    assert.match(p.changes.find((c) => c.key === 'bet').error, /maxPlayers/)
    assert.deepEqual(p.unknown, ['nope'])
    await assert.rejects(importSettings(file), /maxPlayers/)
    assert.equal(db.saves, 0)
    assert.equal(config.daily.xp, 100)
    await importSettings(file, ['daily'])
    assert.equal(config.daily.xp, 200)
})

test('mistakes from editing by hand are caught', async (t) => {
    await setup(t)
    const errorOf = (key, value) => preview({ ...exported(), settings: { [key]: value } }).changes[0]?.error
    assert.match(errorOf('channels', { goodNews: Number('782340549268209676') }), /in quotes/)
    assert.match(errorOf('roles', { ranks: config.roles.ranks.map(Number) }), /in quotes/)
    assert.match(errorOf('xpChannels', { '782340549495619614': { xp: 10 } }), /"key"/)
    assert.match(errorOf('rankRequirements', config.rankRequirements.slice(1)), /must list 7/)
    assert.match(errorOf('rankRequirements', config.rankRequirements.map((r) => ({ ...r, total: '5' }))), /not valid/)
    assert.match(errorOf('color', -1), /color/)
    for (const [bad, message] of [[null, /not a settings file/], [[], /not a settings file/], [{ settings: {} }, /not a settings file/], [{ ...exported(), format: 99 }, /newer version/]]) {
        assert.throws(() => preview(bad), (err) => err.status === 400 && message.test(err.message))
    }
})

test('a file from an older version is converted, and settings it lacks stay as they are', async (t) => {
    await setup(t, { daily: { cooldownHours: 12 } })
    const file = { type: 'cozyalley-settings', format: 1, settings: { daily: { xp: 120 }, commands: { quemdisse: { enabled: false } } } }
    await importSettings(file)
    assert.equal(config.daily.xp, 120)
    assert.equal(config.daily.cooldownHours, 12)
    assert.deepEqual(config.commands, { whosaid: { enabled: false } })
})

test('a failed save leaves everything as it was', async (t) => {
    const db = await setup(t)
    const file = exported()
    file.settings.daily.xp = 200
    db.fail = true
    await assert.rejects(importSettings(file), /database down/)
    assert.equal(config.daily.xp, 100)
    assert.deepEqual(preview(file).changes.map((c) => c.key), ['daily'])
})

test('the preview hides an API key written in the file, and importing uses it', async (t) => {
    await setup(t, { plex: { apiKey: KEY } })
    const file = exported()
    file.settings.plex.apiKey = 'another-key'
    const text = JSON.stringify(preview(file))
    assert.ok(text.includes('plex.apiKey') && !text.includes(KEY) && !text.includes('another-key'))
    await importSettings(file)
    assert.equal(config.plex.apiKey, 'another-key')
})

test('panel: export, preview and import need a login and the panel header', async (t) => {
    await setup(t, { plex: { apiKey: KEY } })
    const client = { guilds: { cache: new Map() }, commands: new Map() }
    const server = createWebServer({ client, features: { enabled: [] }, port: 0, user: 'admin', password: 'pw' })
    await new Promise((resolve) => server.once('listening', resolve))
    t.after(() => server.close())
    const base = `http://127.0.0.1:${server.address().port}`
    const post = (path, body, headers = {}) => fetch(base + path, { method: 'POST', headers: { 'x-requested-with': 'cozyalley-panel', ...headers }, body: JSON.stringify(body) })

    assert.equal((await fetch(`${base}/api/config/export`)).status, 401)
    assert.equal((await post('/api/config/import', {})).status, 401)
    const cookie = (await post('/api/login', { user: 'admin', password: 'pw' })).headers.get('set-cookie').split(';')[0]
    const res = await fetch(`${base}/api/config/export`, { headers: { cookie } })
    assert.match(res.headers.get('content-disposition'), /attachment; filename="cozyalley-settings-main-/)
    const file = await res.json()
    assert.ok(!JSON.stringify(file).includes(KEY))

    file.settings.daily.xp = 300
    assert.equal((await post('/api/config/import', { file }, { cookie, 'x-requested-with': '' })).status, 403)
    const p = await (await post('/api/config/import/preview', { file }, { cookie })).json()
    assert.deepEqual(p.changes.map((c) => c.key), ['daily'])
    assert.equal(config.daily.xp, 100)
    const done = await post('/api/config/import', { file, sections: ['daily'] }, { cookie })
    assert.equal(done.status, 200)
    assert.ok(!(await done.text()).includes(KEY))
    assert.equal(config.daily.xp, 300)
    assert.equal((await post('/api/config/import', { file: { a: 1 } }, { cookie })).status, 400)
})

test('!settings sends the file by DM, never to the channel; /settings answers in private', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    await setup(t, { plex: { apiKey: KEY } })
    const setupMessage = (closed) => {
        const seen = { dm: [], channel: [], reactions: [] }
        const author = {
            id: '1', tag: 'mod',
            send: async (payload) => {
                if (closed) throw Object.assign(new Error('closed'), { code: 50007 })
                seen.dm.push(payload)
            },
        }
        return [seen, { author, guild: null, channel: { send: async (x) => (seen.channel.push(x), { delete: async () => {} }) }, react: async (e) => seen.reactions.push(e) }]
    }
    const [seen, message] = setupMessage(false)
    await command.run({ message })
    assert.equal(seen.channel.length, 0)
    const text = seen.dm[0].files[0].attachment.toString()
    assert.equal(JSON.parse(text).type, 'cozyalley-settings')
    assert.ok(!text.includes(KEY))

    const [refused, message2] = setupMessage(true)
    await command.run({ message: message2 })
    assert.match(refused.channel[0], /can't DM you/)

    const replies = []
    await command.run({ message: { isInteraction: true, author: { tag: 'mod' }, reply: async (x) => replies.push(x) } })
    assert.equal(replies[0].files.length, 1)
    assert.equal(command.slash.ephemeral, true)
})
