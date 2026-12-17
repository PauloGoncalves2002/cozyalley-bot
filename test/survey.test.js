const test = require('node:test')
const assert = require('node:assert/strict')
const { ChannelType, Collection } = require('discord.js')
const config = require('../config')
const { checkSurveys, kickDm } = require('../features/survey')

const DAY = 86_400_000
const NOW = Date.UTC(2026, 11, 11, 10)
const ids = { stays: '111111111111111111', old: '222222222222222222', gone: '333333333333333333', boss: '444444444444444444' }

/** A text channel that records what is sent to it and whether it was deleted. */
function textChannel(guild, { id, name, topic = null, parentId = null }) {
    return {
        id,
        name,
        topic,
        parentId,
        type: ChannelType.GuildText,
        guild,
        client: guild.client,
        sent: [],
        deleted: false,
        messages: { fetch: async () => Object.assign(new Map(), { last: () => undefined }) },
        send: async function (msg) {
            this.sent.push(msg)
        },
        delete: async function () {
            this.deleted = true
            guild.channels.cache.delete(this.id)
        },
    }
}

function fakeGuild() {
    const guild = { id: '999999999999999999', name: 'CozyAlley', client: { users: { fetch: async (id) => ({ id, tag: `user-${id.slice(0, 3)}` }) } } }
    guild.channels = {
        cache: new Collection(),
        create: async ({ name }) => {
            const channel = textChannel(guild, { id: String(Math.random()).slice(2, 20), name })
            guild.channels.cache.set(channel.id, channel)
            return channel
        },
        fetch: async (id) => guild.channels.cache.get(id),
    }
    let n = 0
    for (const id of Object.values(ids)) {
        const channel = textChannel(guild, { id: `50000000000000000${n++}`, name: '📝│welcome-survey', topic: id, parentId: config.categories.survey })
        guild.channels.cache.set(channel.id, channel)
    }
    // Not a survey channel: a call chat has a snowflake topic too, but another category
    const callChat = textChannel(guild, { id: '600000000000000000', name: 'call chat', topic: ids.gone, parentId: config.categories.calls })
    guild.channels.cache.set(callChat.id, callChat)
    return guild
}

function fakeMember(id, joinedDaysAgo, { kickable = true } = {}) {
    const member = {
        id,
        joinedTimestamp: NOW - joinedDaysAgo * DAY,
        kickable,
        kicked: null,
        dms: [],
        user: { id, tag: `user-${id.slice(0, 3)}`, bot: false, send: async (content) => member.dms.push(content) },
        kick: async (reason) => {
            member.kicked = reason
        },
    }
    return member
}

function fakeUsers() {
    const updates = []
    return { updates, updateOne: async (filter, update) => updates.push([filter.discordId, update]) }
}

const surveyOf = (guild, id) => guild.channels.cache.find((c) => c.topic === id && c.parentId === config.categories.survey)

test('survey check archives channels of members who left and kicks members past the limit', async (t) => {
    t.mock.method(console, 'log', () => {})
    t.mock.method(console, 'error', () => {})
    const previous = config.survey.kickAfterDays
    config.survey.kickAfterDays = 7
    t.after(() => (config.survey.kickAfterDays = previous))

    const guild = fakeGuild()
    const stays = fakeMember(ids.stays, 3)
    const old = fakeMember(ids.old, 8)
    const boss = fakeMember(ids.boss, 30, { kickable: false })
    const members = new Collection([stays, old, boss].map((m) => [m.id, m]))
    const Users = fakeUsers()

    await checkSurveys(guild, { now: NOW, Users, members })

    // Joined 3 days ago: untouched
    assert.equal(stays.kicked, null)
    assert.ok(surveyOf(guild, ids.stays))
    // Joined 8 days ago: DM'd, kicked and archived
    assert.match(old.kicked, /7 days/)
    assert.deepEqual(old.dms, [kickDm(7)])
    assert.equal(surveyOf(guild, ids.old), undefined)
    // Left while the bot was offline: archived
    assert.equal(surveyOf(guild, ids.gone), undefined)
    // Can't be kicked: left alone
    assert.equal(boss.kicked, null)
    assert.ok(surveyOf(guild, ids.boss))
    // The call chat is not a survey channel
    assert.ok(guild.channels.cache.has('600000000000000000'))

    // Their surveys start over, language included
    const reset = Object.fromEntries(Users.updates)
    assert.deepEqual(Object.keys(reset).sort(), [ids.old, ids.gone].sort())
    assert.deepEqual(reset[ids.old], { $set: { surveyProgress: 0 }, $unset: { primaryLanguage: 1 } })

    // The transcripts say why
    const backup = guild.channels.cache.find((c) => c.name === '📁│survey-backups')
    const statuses = backup.sent.map((m) => m.content)
    assert.ok(statuses.some((s) => s.includes(ids.old) && s.includes('**kicked (not finished in 7 days)**')))
    assert.ok(statuses.some((s) => s.includes(ids.gone) && s.includes('**uncompleted**')))
})

test('survey check never kicks when the limit is 0', async (t) => {
    t.mock.method(console, 'log', () => {})
    const previous = config.survey.kickAfterDays
    config.survey.kickAfterDays = 0
    t.after(() => (config.survey.kickAfterDays = previous))

    const guild = fakeGuild()
    const old = fakeMember(ids.old, 365)
    await checkSurveys(guild, { now: NOW, Users: fakeUsers(), members: new Collection([[old.id, old]]) })
    assert.equal(old.kicked, null)
    assert.ok(surveyOf(guild, ids.old))
})

// --- Configurable questions and texts (config.survey, edited in the web panel) ------------------

const { questionLines, languageLines, doneLines, nextStep } = require('../features/survey')
const settings = require('../lib/settings')

/** Runs `fn` with some survey questions changed, then puts them back. */
function withQuestions(changes, fn) {
    const saved = structuredClone(config.survey.questions)
    try {
        for (const [id, change] of Object.entries(changes)) Object.assign(config.survey.questions[id], change)
        fn()
    } finally {
        config.survey.questions = saved
    }
}

test('the questions are numbered from the language, with the skip hint', () => {
    const [title, hint, example, skip] = questionLines(2, 'pt')
    assert.equal(title, '**De onde és? (3/5)**')
    assert.match(hint, /País, Cidade/)
    assert.equal(example, 'Ex: "Portugal, Lisboa"')
    assert.match(skip, /saltar/)
    assert.match(languageLines('<@1>')[1], /English \(1\/5\)/)
})

test('turned-off questions are skipped and the numbers follow', () => {
    withQuestions({ gender: { enabled: false }, birthday: { enabled: false } }, () => {
        assert.equal(nextStep(0), 2)
        assert.equal(nextStep(2), 4)
        assert.equal(nextStep(4), 5)
        assert.equal(questionLines(4, 'en')[0].endsWith('(3/3)**'), true)
        assert.match(languageLines('<@1>')[2], /\(1\/3\)/)
    })
})

test('a required question has no skip hint', () => {
    withQuestions({ description: { skippable: false } }, () => {
        const lines = questionLines(4, 'en')
        assert.equal(lines.some((l) => /skip/.test(l)), false)
    })
})

test('the final message uses the gender in Portuguese', () => {
    assert.match(doneLines('pt', 'f')[0], /Bem vinda ao CozyAlley/)
    assert.match(doneLines('pt', 'm')[0], /Bem vindo ao CozyAlley/)
    assert.match(doneLines('en')[0], /Welcome to CozyAlley/)
})

test('survey settings are validated', () => {
    const full = structuredClone(config.survey)
    assert.equal(settings.validate('survey', full), null)
    assert.equal(settings.validate('survey', { kickAfterDays: 3 }), null) // older saves with only this still load
    assert.match(settings.validate('survey', { kickAfterDays: -1 }), /kickAfterDays/)
    assert.match(settings.validate('survey', { channelName: ' ' }), /channelName/)
    assert.match(settings.validate('survey', { jokes: 'yes' }), /jokes/)
    assert.match(settings.validate('survey', { nope: 1 }), /Unknown setting/)

    const noTitle = structuredClone(full.questions)
    noTitle.gender.en.title = ''
    assert.match(settings.validate('survey', { questions: noTitle }), /gender\.en\.title/)
    const missing = structuredClone(full.questions)
    delete missing.birthday
    assert.match(settings.validate('survey', { questions: missing }), /birthday/)
    const extra = { ...structuredClone(full.questions), age: {} }
    assert.match(settings.validate('survey', { questions: extra }), /Unknown survey question/)
    const texts = structuredClone(full.texts)
    texts.pt.doneTitle = ''
    assert.match(settings.validate('survey', { texts }), /doneTitle/)
})
