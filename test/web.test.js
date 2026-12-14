const test = require('node:test')
const assert = require('node:assert/strict')
const { createAuth, parseCookies } = require('../lib/web/auth')
const { maskEnv } = require('../lib/web/server')
const { checkFilter } = require('../lib/web/db')
const config = require('../config')
const settings = require('../lib/settings')

test('a session token is accepted until it expires and rejected if tampered with', () => {
    let clock = 1_000_000
    const auth = createAuth({ user: 'admin', password: 'secret', now: () => clock })
    const { ok, token } = auth.login('1.1.1.1', 'admin', 'secret')
    assert.ok(ok)
    assert.deepEqual(auth.verify(token), { name: 'admin', role: 'admin', id: null, avatar: null })
    assert.equal(auth.verify(`${token}x`), null)
    const [payload, sig] = token.split('.')
    const forged = Buffer.from(JSON.stringify({ u: 'admin', exp: clock * 10 })).toString('base64url')
    assert.equal(auth.verify(`${forged}.${sig}`), null)
    assert.equal(auth.verify(payload), null)
    clock += 8 * 24 * 60 * 60 * 1000
    assert.equal(auth.verify(token), null)
})

test('a token from another password is rejected', () => {
    const a = createAuth({ user: 'admin', password: 'one' })
    const b = createAuth({ user: 'admin', password: 'two' })
    assert.equal(b.verify(a.createSession('admin')), null)
})

test('wrong logins lock the address out after 5 attempts', () => {
    let clock = 0
    const auth = createAuth({ user: 'admin', password: 'secret', now: () => clock })
    for (let i = 0; i < 5; i++) assert.equal(auth.login('ip', 'admin', 'nope').ok, false)
    const locked = auth.login('ip', 'admin', 'secret')
    assert.equal(locked.ok, false)
    assert.ok(locked.retryAfter > 0)
    assert.ok(auth.login('other-ip', 'admin', 'secret').ok)
    clock += 16 * 60 * 1000
    assert.ok(auth.login('ip', 'admin', 'secret').ok)
    assert.equal(auth.login('ip', 'root', 'secret').ok, false)
})

test('cookies are parsed', () => {
    assert.deepEqual(parseCookies('a=1; cozyalley_session=x.y%3D; bad'), { a: '1', cozyalley_session: 'x.y=' })
})

test('secrets are masked in the environment list', () => {
    assert.equal(maskEnv('TOKEN', 'abc'), '••••••••')
    assert.equal(maskEnv('WEB_PASSWORD', 'abc'), '••••••••')
    assert.equal(maskEnv('MONGO_URI', 'mongodb+srv://bot:hunter2@cluster/db'), 'mongodb+srv://bot:••••••••@cluster/db')
    assert.equal(maskEnv('PREFIX', '!'), '!')
    assert.equal(maskEnv('PREFIX', undefined), null)
})

test('filters that run JavaScript are refused', () => {
    assert.doesNotThrow(() => checkFilter({ rank: { $gte: 3 }, $or: [{ a: 1 }] }))
    assert.throws(() => checkFilter({ $where: 'sleep(1000)' }))
    assert.throws(() => checkFilter({ $or: [{ $expr: { $function: {} } }] }))
})

/** Just enough of a MongoDB collection for the settings module. */
function fakeConnection() {
    const docs = new Map()
    const collection = {
        findOne: async ({ _id }) => docs.get(_id) ?? null,
        updateOne: async ({ _id }, { $set }) => docs.set(_id, { _id, ...docs.get(_id), ...$set }),
    }
    return { docs, db: { collection: () => collection } }
}

test('settings are validated, saved and applied in place', async () => {
    const connection = fakeConnection()
    await settings.load(connection)
    const channels = config.channels
    const ranks = config.roles.ranks
    const createCall = channels.createCall

    assert.match(settings.validate('channels', []), /must be an object/)
    assert.match(settings.validate('prefix', '  '), /empty/)
    assert.match(settings.validate('features', { nope: true }), /Unknown feature/)
    assert.match(settings.validate('roles', { ...config.roles, ranks: ['1'] }), /must list/)
    assert.equal(settings.validate('rankStreak', { perDay: 0.005, max: 1.5 }), null)
    assert.match(settings.validate('rankStreak', { perDay: -1 }), /perDay/)
    assert.match(settings.validate('rankStreak', { max: 0.5 }), /max/)
    assert.match(settings.validate('rankStreak', { fromRank: 99 }), /fromRank/)
    assert.match(settings.validate('rankStreak', { nope: 1 }), /Unknown setting/)
    assert.match(settings.validate('mode', 'dev'), /Unknown section/)
    assert.match(settings.validate('survey', { kickAfterDays: -1 }), /0 or more/)
    assert.match(settings.validate('survey', { kickAfterDays: 2.5 }), /whole number/)
    assert.equal(settings.validate('survey', { kickAfterDays: 0 }), null)
    assert.match(settings.validate('logging', { nope: true }), /Unknown log/)
    assert.match(settings.validate('logging', { voiceState: false }), /console: true\/false/)
    assert.match(settings.validate('logging', { voiceState: { console: true, channels: ['#bot-log'] } }), /not a channel ID/)
    assert.match(settings.validate('logging', { voiceState: { console: true, channels: ['123456789012345678', '123456789012345678'] } }), /twice/)
    assert.match(settings.validate('logging', { archiveDms: { console: true, channels: [] } }), /no console line/)
    assert.match(settings.validate('logging', { errors: { console: false, channels: [] } }), /always go to the console/)
    assert.equal(settings.validate('logging', { voiceState: { console: false, channels: ['123456789012345678', 'auto:dm-log'] } }), null)
    assert.match(settings.validate('presence', { status: 'busy' }), /presence.status/)
    assert.match(settings.validate('presence', { activity: 'watching', text: ' ' }), /needed/)
    assert.equal(settings.validate('presence', { status: 'dnd', activity: 'none', text: '' }), null)
    await assert.rejects(settings.set('thematicXp', 'lots'), /must be a number/)

    // objects change in place, so modules that destructured them see the new value
    await settings.set('channels', { createCall: '123456789012345678' })
    assert.equal(config.channels, channels)
    assert.equal(channels.createCall, '123456789012345678')
    assert.equal(channels.goodNews, '782340549268209676') // keys not saved keep the default
    assert.deepEqual(connection.docs.get(`config:${config.mode}`).values, { channels: { createCall: '123456789012345678' } })

    const newRanks = ranks.map((_, i) => String(100000000000000000 + i))
    await settings.set('roles', { ...config.roles, ranks: newRanks })
    assert.equal(config.roles.ranks, ranks)
    assert.deepEqual(ranks, newRanks)

    // plain values wait for a restart
    const prefix = config.prefix
    await settings.set('prefix', '$')
    assert.equal(config.prefix, prefix)
    const described = settings.describe().find((s) => s.key === 'prefix')
    assert.equal(described.value, '$')
    assert.equal(described.running, prefix)

    await settings.reset('channels')
    assert.equal(channels.createCall, createCall)

    // log routes apply at once, types not saved keep their default
    const logging = config.logging
    const memberJoin = structuredClone(logging.memberJoin)
    await settings.set('logging', { voiceState: { console: false, channels: ['123456789012345678'] }, archiveDms: { console: false, channels: [] } })
    assert.equal(config.logging, logging)
    assert.deepEqual(logging.voiceState, { console: false, channels: ['123456789012345678'] })
    assert.deepEqual(logging.archiveDms.channels, [])
    assert.deepEqual(logging.memberJoin, memberJoin)
    await settings.reset('logging')
    assert.deepEqual(logging.voiceState, { console: true, channels: [] })

    // what was saved is applied on the next start
    config.prefix = prefix
    await settings.load(connection)
    assert.equal(config.prefix, '$')
    await settings.reset('prefix')
    await settings.reset('roles')
    config.prefix = prefix
})

test('old log switches and log channels saved before the matrix become routes', async (t) => {
    t.mock.method(console, 'log', () => {})
    const connection = fakeConnection()
    connection.docs.set(`config:${config.mode}`, {
        _id: `config:${config.mode}`,
        values: {
            channels: { botLog: '111111111111111111', goodNews: '222222222222222222' },
            logging: { consoleVoice: false, channelMessages: false, archiveDms: false, consoleMembers: true },
        },
    })
    await settings.load(connection)
    const saved = connection.docs.get(`config:${config.mode}`).values
    assert.deepEqual(saved.channels, { goodNews: '222222222222222222' }) // the log channels moved out
    assert.equal(config.logging.voiceMove.console, false)
    assert.equal(config.logging.voiceState.console, false)
    assert.deepEqual(config.logging.messageSent.channels, [])
    assert.deepEqual(config.logging.archiveDms.channels, [])
    assert.deepEqual(config.logging.moderation.channels, ['111111111111111111'])
    assert.deepEqual(config.logging.rankSummary.channels, ['111111111111111111'])
    assert.deepEqual(config.logging.dmSent.channels, []) // DMs sent no longer also go to the bot log
    assert.equal(config.logging.memberJoin.console, true)
    assert.equal(settings.validate('logging', saved.logging), null)
    await settings.reset('logging')
    await settings.reset('channels')
})
