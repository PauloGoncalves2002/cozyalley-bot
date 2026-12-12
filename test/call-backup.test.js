const test = require('node:test')
const assert = require('node:assert/strict')
const { ChannelType } = require('discord.js')
const { archiveCallChat, archiveAndDeleteChat } = require('../lib/call-backup')
const { fetchAllMessages, transcript } = require('../lib/transcripts')

const user = (id, tag, bot = false) => ({ id, tag, bot })
const ana = user('111111111111111111', 'ana')
const rui = user('222222222222222222', 'rui')
const botUser = user('333333333333333333', 'musicbot', true)

let nextId = 1000
function message(author, content, { attachments = [], embeds = 0 } = {}) {
    const id = String(nextId++)
    return {
        id,
        author,
        content,
        createdAt: new Date(Date.UTC(2026, 11, 10, 22, 0, nextId % 60)),
        attachments: new Map(attachments.map((url, i) => [String(i), { url }])),
        embeds: Array.from({ length: embeds }, () => ({})),
    }
}

/** A Collection-like batch: Map with last(). */
function batch(messages) {
    const map = new Map(messages.map((m) => [m.id, m]))
    map.last = () => messages.at(-1)
    return map
}

/** A text channel holding `messages` (oldest first), fetched newest first like Discord does. */
function fakeChat(messages, { guild, deleteError } = {}) {
    const newestFirst = [...messages].reverse()
    const chat = {
        id: '444444444444444444',
        name: '💬│ana call chat',
        topic: '555555555555555555',
        type: ChannelType.GuildText,
        guild,
        deleted: false,
        fetches: 0,
        messages: {
            fetch: async ({ limit, before }) => {
                chat.fetches++
                const start = before ? newestFirst.findIndex((m) => m.id === before) + 1 : 0
                return batch(newestFirst.slice(start, start + limit))
            },
        },
        delete: async () => {
            if (deleteError) throw deleteError
            chat.deleted = true
        },
    }
    return chat
}

/** A guild with (or without) the backup channel, which records what is sent to it. */
function fakeGuild({ backupExists = true, sendError } = {}) {
    const sent = []
    const created = []
    const backup = {
        name: '📁│call-backups',
        type: ChannelType.GuildText,
        send: async (payload) => {
            if (sendError) throw sendError
            sent.push(payload)
            return payload
        },
    }
    const cache = new Map(backupExists ? [['999', backup]] : [])
    cache.find = (fn) => [...cache.values()].find(fn)
    return {
        sent,
        created,
        channels: {
            cache,
            fetch: async () => backup,
            create: async (options) => {
                created.push(options)
                cache.set('999', backup)
                return backup
            },
        },
    }
}

const fileText = (payload) => payload.files[0].attachment.toString('utf8')

test('fetchAllMessages pages through more than 100 messages, oldest first', async () => {
    const messages = Array.from({ length: 250 }, (_, i) => message(ana, `msg ${i}`))
    const chat = fakeChat(messages)
    const all = await fetchAllMessages(chat)
    assert.equal(all.length, 250)
    assert.equal(all[0].content, 'msg 0')
    assert.equal(all.at(-1).content, 'msg 249')
    assert.equal(chat.fetches, 3)
})

test('transcript has one line per message with links and embed counts', () => {
    const text = transcript([message(ana, 'olá'), message(rui, '', { attachments: ['https://cdn/x.png'], embeds: 2 })])
    const lines = text.split('\n')
    assert.match(lines[0], /^\[2026-12-10T22:00:\d\d\.000Z\] ana: olá$/)
    assert.match(lines[1], /rui: https:\/\/cdn\/x\.png$/)
    assert.equal(lines[2], '[2 embed(s)]')
})

test('a call chat is posted as a .txt naming the call and the people who wrote', async () => {
    const guild = fakeGuild()
    const chat = fakeChat([message(ana, 'olá'), message(botUser, 'Now playing'), message(rui, 'boas'), message(ana, 'adeus')], { guild })
    await archiveCallChat(chat, "🔊│ ana's call", '2026-12-10')
    assert.equal(guild.sent.length, 1)
    const [payload] = guild.sent
    assert.equal(payload.content, `Chat of **🔊│ ana's call** - 2026-12-10 - 4 message(s) by <@${ana.id}> (ana), <@${rui.id}> (rui)`)
    assert.deepEqual(payload.allowedMentions, { parse: [] })
    assert.equal(payload.files[0].name, 'call-555555555555555555-2026-12-10.txt')
    assert.equal(fileText(payload).split('\n').length, 4)
    assert.match(fileText(payload), /musicbot: Now playing/)
})

test('an empty call chat posts nothing', async () => {
    const guild = fakeGuild()
    assert.equal(await archiveCallChat(fakeChat([], { guild })), null)
    assert.equal(guild.sent.length, 0)
})

test('the backup channel is created once, mods only, when missing', async () => {
    const guild = fakeGuild({ backupExists: false })
    await Promise.all([
        archiveCallChat(fakeChat([message(ana, 'a')], { guild })),
        archiveCallChat(fakeChat([message(rui, 'b')], { guild })),
    ])
    assert.equal(guild.created.length, 1)
    assert.equal(guild.created[0].name, '📁│call-backups')
    assert.equal(guild.sent.length, 2)
})

test('archiveAndDeleteChat saves then deletes the chat', async () => {
    const guild = fakeGuild()
    const chat = fakeChat([message(ana, 'olá')], { guild })
    await archiveAndDeleteChat(chat, "🔊│ ana's call")
    assert.equal(guild.sent.length, 1)
    assert.equal(chat.deleted, true)
})

test('with call archives off the chat is deleted without a copy', async (t) => {
    const { logging } = require('../config')
    const saved = logging.archiveCalls
    logging.archiveCalls = { console: false, channels: [] }
    t.after(() => (logging.archiveCalls = saved))
    const guild = fakeGuild()
    const chat = fakeChat([message(ana, 'olá')], { guild })
    await archiveAndDeleteChat(chat, "🔊│ ana's call")
    assert.equal(guild.sent.length, 0)
    assert.equal(chat.deleted, true)
})

test('archiveAndDeleteChat keeps the chat when saving fails', async (t) => {
    t.mock.method(console, 'error', () => {})
    t.mock.method(console, 'warn', () => {})
    const guild = fakeGuild({ sendError: new Error('Missing Access') })
    const chat = fakeChat([message(ana, 'olá')], { guild })
    await archiveAndDeleteChat(chat)
    assert.equal(chat.deleted, false)
    assert.equal(console.error.mock.callCount(), 1)
})

test('archiveAndDeleteChat ignores a chat that is already gone or missing', async () => {
    await archiveAndDeleteChat(undefined)
    const guild = fakeGuild()
    const chat = fakeChat([message(ana, 'olá')], { guild, deleteError: Object.assign(new Error('Unknown Channel'), { code: 10003 }) })
    await archiveAndDeleteChat(chat) // no throw, no error logged
})
