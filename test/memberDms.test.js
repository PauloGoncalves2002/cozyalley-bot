const test = require('node:test')
const assert = require('node:assert/strict')
const config = require('../config')
const rules = require('../lib/xpRules')
const { welcomeMessage, birthdayMessage, sendDm, trySendDm, sendWelcomeDm, sendBirthdayDms, serverTime } = require('../lib/memberDms')
const { dmLogText } = require('../lib/dmLog')

const DAY = 86_400_000
// DMs sent and not delivered also get a line in a "bot log" channel, like before the logging matrix
const BOT_LOG = '900000000000000001'
config.logging.dmSent = { console: true, channels: [BOT_LOG] }
config.logging.dmFailed = { console: true, channels: [BOT_LOG] }
const quiet = (t) => {
    t.mock.method(console, 'log', () => {})
    t.mock.method(console, 'warn', () => {})
    t.mock.method(console, 'error', () => {})
}
const dmError = (code) => Object.assign(new Error('DiscordAPIError'), { code })

function fakeUser(id, { fail } = {}) {
    const user = { id, tag: `user${id}`, bot: false, sent: [] }
    user.send = async (content) => {
        if (fail) throw fail
        user.sent.push(content)
    }
    return user
}

// A server with the DM log channel (found by name) and the bot log channel; `logged` collects what they get
function fakeGuild(members) {
    const logged = { dmLog: [], botLog: [] }
    const channel = (name, list) => ({ name, type: 0, send: async (msg) => list.push(msg.content) })
    const cache = new Map([
        ['dm', channel('📬│dm-log', logged.dmLog)],
        [BOT_LOG, channel('bot-log', logged.botLog)],
    ])
    cache.find = (fn) => [...cache.values()].find(fn)
    return {
        logged,
        channels: { cache },
        members: {
            fetch: async (id) => {
                if (!members[id]) throw dmError(10007)
                return members[id]
            },
        },
    }
}

// A users collection with the two operations sendBirthdayDms uses
function fakeUsers(docs) {
    const matches = (doc, filter) =>
        Object.entries(filter).every(([key, cond]) => {
            if (cond && typeof cond === 'object' && '$ne' in cond) return doc[key] !== cond.$ne && !(cond.$ne === null && doc[key] == null)
            if (cond && typeof cond === 'object' && '$gte' in cond) return doc[key] >= cond.$gte
            return doc[key] === cond
        })
    return {
        docs,
        find: (filter) => ({ lean: async () => docs.filter((d) => matches(d, filter)).map((d) => ({ ...d })) }),
        updateOne: async (filter, update) => {
            const doc = docs.find((d) => matches(d, filter))
            if (!doc) return { modifiedCount: 0 }
            Object.assign(doc, update.$set)
            for (const key of Object.keys(update.$unset ?? {})) delete doc[key]
            return { modifiedCount: 1 }
        },
    }
}

const member = (user, extra = {}) => ({ id: user.id, user, roles: { cache: new Map() }, ...extra })
// 15 March 2027 at 10:00 in Lisbon (UTC+0 in winter)
const BIRTHDAY_MORNING = new Date('2027-03-15T10:00:00Z')
const BORN = new Date('2000-03-15T00:00:00Z') // the survey saves the date at midnight UTC

test('welcome DM: new member bonus with its end, in the member language', () => {
    const now = new Date('2027-01-01T12:00:00Z')
    const firstJoin = new Date(now - DAY)
    const pt = welcomeMessage({ primaryLanguage: 'pt', gender: 'f', firstJoin }, now)
    assert.match(pt, /Bem-vinda ao CozyAlley/)
    assert.match(pt, new RegExp(`XP x${rules.NEW_MEMBER_BOOST} no chat e nas chamadas`))
    assert.match(pt, new RegExp(`<t:${Math.floor((firstJoin.getTime() + rules.WEEK) / 1000)}:f>`))
    assert.match(pt, new RegExp(`x${rules.NEW_MEMBER_BOOST * rules.SUPPORTER_BOOST}`))
    assert.match(pt, new RegExp(`\\${config.prefix}daily`))

    const en = welcomeMessage({ primaryLanguage: 'en', firstJoin }, now)
    assert.match(en, /Welcome to CozyAlley/)
    assert.match(en, /x5 XP in chats and calls/)
    assert.match(welcomeMessage({ primaryLanguage: 'pt', gender: 'm', firstJoin }, now), /Bem-vindo/)
})

test('welcome DM: no bonus promised once the first week is over', () => {
    const now = new Date('2027-01-01T12:00:00Z')
    const msg = welcomeMessage({ primaryLanguage: 'pt', firstJoin: new Date(now - 8 * DAY) }, now)
    assert.match(msg, /Bem-vindo/)
    assert.doesNotMatch(msg, /x5/)
})

test('birthday DM: x5 XP and !daily, supporters see the stacked values', () => {
    const normal = birthdayMessage({ primaryLanguage: 'pt' })
    assert.match(normal, /Parabéns/)
    assert.match(normal, /XP x5 no chat e nas chamadas/)
    assert.match(normal, /vale x5\*\* \(500 XP\)/)
    assert.match(normal, /XP x10 e `.daily` x25/) // what supporters get

    const sup = birthdayMessage({ primaryLanguage: 'en' }, { supporter: true })
    assert.match(sup, /Happy birthday/)
    assert.match(sup, /x10 XP in chats and calls/)
    assert.match(sup, /worth x25\*\* \(2500 XP\)/)
    // Same as the XP rules give
    assert.equal(rules.dailyXp({ at: BIRTHDAY_MORNING, birthday: BORN, sup: true }), 2500)
})

test('sendDm: closed DMs return false, other errors are thrown', async (t) => {
    quiet(t)
    assert.equal(await sendDm(fakeUser('1'), 'hi'), true)
    assert.equal(await sendDm(fakeUser('1', { fail: dmError(50007) }), 'hi'), false)
    await assert.rejects(sendDm(fakeUser('1', { fail: new Error('network') }), 'hi'), /network/)
    assert.deepEqual(await trySendDm(fakeUser('1', { fail: dmError(50007) }), 'hi'), { sent: false, reason: 'closed' })
    assert.deepEqual(await trySendDm(fakeUser('1', { fail: dmError(50278) }), 'hi'), { sent: false, reason: 'server-dms-off' })
    assert.deepEqual(await trySendDm(fakeUser('1'), 'hi'), { sent: true })
})

test('sendWelcomeDm never throws, and logs the DM', async (t) => {
    quiet(t)
    const ok = fakeUser('1')
    const guild = fakeGuild({})
    await sendWelcomeDm(member(ok, { guild }), { primaryLanguage: 'en', firstJoin: new Date() })
    assert.equal(ok.sent.length, 1)
    assert.match(guild.logged.dmLog[0], /^📤 \*\*Bot → <@1> \(user1, 1\)\*\* · welcome\n> 🎉 \*\*Welcome to CozyAlley!\*\*/)
    assert.deepEqual(guild.logged.botLog, ['📬 Sent the welcome DM to <@1> (user1, 1)'])
    // A log channel that fails doesn't stop anything
    guild.channels.cache.get('dm').send = async () => {
        throw new Error('Missing Access')
    }
    assert.equal(await sendDm(ok, 'hi', { guild, kind: 'welcome' }), true)
    await sendWelcomeDm(member(fakeUser('2', { fail: dmError(50007) })), {})
    await sendWelcomeDm(member(fakeUser('3', { fail: new Error('boom') })), {})
})

test('serverTime uses Lisbon time', () => {
    assert.deepEqual(serverTime(new Date('2027-07-01T08:30:00Z')), { year: 2027, hour: 9 }) // summer: UTC+1
    assert.deepEqual(serverTime(new Date('2026-12-31T23:30:00Z')), { year: 2026, hour: 23 })
})

test('birthday DMs: only today, once a year, not before 9:00, skipping who left or has DMs closed', async (t) => {
    quiet(t)
    const users = {
        a: fakeUser('a'),
        closed: fakeUser('closed', { fail: dmError(50007) }),
        other: fakeUser('other'),
        unfinished: fakeUser('unfinished'),
    }
    const Users = fakeUsers([
        { discordId: 'a', birthday: BORN, rank: 2, primaryLanguage: 'pt' },
        { discordId: 'closed', birthday: BORN, rank: 1 },
        { discordId: 'left', birthday: BORN, rank: 1 }, // not in the server anymore
        { discordId: 'other', birthday: new Date('2000-03-16T00:00:00Z'), rank: 1 },
        { discordId: 'unfinished', birthday: BORN }, // didn't finish the survey
        { discordId: 'none', rank: 1 },
    ])
    const guild = fakeGuild({ a: member(users.a), closed: member(users.closed), other: member(users.other), unfinished: member(users.unfinished) })

    // Too early in the morning
    assert.deepEqual(await sendBirthdayDms(guild, { now: new Date('2027-03-15T07:00:00Z'), Users }), { sent: 0, closed: 0, failed: 0 })

    assert.deepEqual(await sendBirthdayDms(guild, { now: BIRTHDAY_MORNING, Users }), { sent: 1, closed: 1, failed: 0 })
    assert.equal(users.a.sent.length, 1)
    assert.match(users.a.sent[0], /Parabéns/)
    // Both DMs are in the logs: the full text in the DM log, a line in the bot log
    assert.equal(guild.logged.dmLog.length, 2)
    assert.ok(guild.logged.dmLog.some((m) => m.startsWith('📤 **Bot → <@a>') && m.includes('> 🎂 **Parabéns!**')))
    assert.ok(guild.logged.dmLog.some((m) => m.includes('<@closed>') && m.includes('DMs closed')))
    assert.ok(guild.logged.botLog.some((m) => m === '📬 Sent the birthday DM to <@a> (usera, a)'))
    assert.ok(guild.logged.botLog.some((m) => m.startsWith("📪 Couldn't send the birthday DM to <@closed>")))
    assert.equal(users.other.sent.length, 0)
    assert.equal(users.unfinished.sent.length, 0)
    assert.equal(Users.docs.find((d) => d.discordId === 'closed').birthdayDmYear, 2027) // not retried

    // Later the same day: nothing again
    assert.deepEqual(await sendBirthdayDms(guild, { now: new Date('2027-03-15T20:00:00Z'), Users }), { sent: 0, closed: 0, failed: 0 })
    assert.equal(users.a.sent.length, 1)

    // Next year: again
    await sendBirthdayDms(guild, { now: new Date('2028-03-15T10:00:00Z'), Users })
    assert.equal(users.a.sent.length, 2)
})

test('birthday DMs: two runs at the same time send one DM', async (t) => {
    quiet(t)
    const user = fakeUser('a')
    const Users = fakeUsers([{ discordId: 'a', birthday: BORN, rank: 1 }])
    const guild = fakeGuild({ a: member(user) })
    await Promise.all([sendBirthdayDms(guild, { now: BIRTHDAY_MORNING, Users }), sendBirthdayDms(guild, { now: BIRTHDAY_MORNING, Users })])
    assert.equal(user.sent.length, 1)
})

test('birthday DMs: a failed send is tried again at the next run', async (t) => {
    quiet(t)
    const user = fakeUser('a', { fail: new Error('Discord is down') })
    const Users = fakeUsers([{ discordId: 'a', birthday: BORN, rank: 1 }])
    const guild = fakeGuild({ a: member(user) })
    assert.deepEqual(await sendBirthdayDms(guild, { now: BIRTHDAY_MORNING, Users }), { sent: 0, closed: 0, failed: 1 })
    assert.equal(Users.docs[0].birthdayDmYear, undefined)
    user.send = async (content) => user.sent.push(content)
    assert.deepEqual(await sendBirthdayDms(guild, { now: BIRTHDAY_MORNING, Users }), { sent: 1, closed: 0, failed: 0 })
})

test('birthday DMs: supporters get the stacked values', async (t) => {
    quiet(t)
    const user = fakeUser('a')
    const Users = fakeUsers([{ discordId: 'a', birthday: BORN, rank: 1, primaryLanguage: 'en' }])
    const guild = fakeGuild({ a: member(user, { premiumSince: new Date() }) })
    await sendBirthdayDms(guild, { now: BIRTHDAY_MORNING, Users })
    assert.match(user.sent[0], /x10 XP/)
})

test('DM log text: DMs members send, attachments, long DMs cut', () => {
    const user = { id: '9', tag: 'bob' }
    assert.equal(dmLogText({ user, direction: 'in', content: 'olá\nobrigado', attachments: ['https://cdn/x.png'] }), '📥 **<@9> (bob, 9) → bot**\n> olá\n> obrigado\nhttps://cdn/x.png')
    assert.equal(dmLogText({ user, direction: 'in', content: '' }), '📥 **<@9> (bob, 9) → bot**\n> (no text)')
    assert.equal(dmLogText({ user, direction: 'out', kind: 'birthday', content: 'x'.repeat(3000) }).length, 2000)
})
