const test = require('node:test')
const assert = require('node:assert/strict')
const { ChannelType } = require('discord.js')
const { PermissionFlagsBits: P } = require('discord.js')
const { expectedIds, findProblems, checkGuild } = require('../lib/configCheck')

const cfg = {
    channels: { botLog: '100000000000000001', surveyBackup: null, reportsName: '⛔│reports' },
    categories: { calls: '100000000000000002', archives: ['100000000000000003', '100000000000000004'] },
    roles: { everyone: '100000000000000005', ranks: ['100000000000000006'] },
    xpChannels: { '100000000000000007': { key: 'mainChat' } },
}

const guild = ({ channels = [], roles = [] }) => {
    const channelCache = new Map(channels.map((c) => [c.id, c]))
    channelCache.some = (fn) => [...channelCache.values()].some(fn)
    return { channels: { cache: channelCache }, roles: { cache: new Map(roles.map((id) => [id, { id }])) } }
}

test('lists every ID with where it comes from', () => {
    const items = expectedIds(cfg)
    assert.equal(items.length, 7) // surveyBackup (unset) and reportsName (a name) are not IDs
    assert.ok(items.some((i) => i.where === 'categories.archives[1]' && i.id === '100000000000000004'))
    assert.ok(items.some((i) => i.where === 'roles.ranks[0]'))
})

test('reports missing channels, roles and categories that are not categories', () => {
    const ok = guild({
        channels: [
            { id: '100000000000000001', name: 'bot-log', type: ChannelType.GuildText },
            { id: '100000000000000002', name: 'Calls', type: ChannelType.GuildCategory },
            { id: '100000000000000003', name: 'A', type: ChannelType.GuildCategory },
            { id: '100000000000000004', name: 'B', type: ChannelType.GuildCategory },
            { id: '100000000000000007', name: 'chat', type: ChannelType.GuildText },
            { id: '100000000000000008', name: '⛔│reports', type: ChannelType.GuildText },
        ],
        roles: ['100000000000000005', '100000000000000006'],
    })
    assert.deepEqual(findProblems(ok, cfg), [])

    const broken = guild({
        channels: [{ id: '100000000000000002', name: 'calls', type: ChannelType.GuildText }],
        roles: ['100000000000000005'],
    })
    const problems = findProblems(broken, cfg)
    assert.ok(problems.includes('channels.botLog: channel 100000000000000001 not found'))
    assert.ok(problems.includes('categories.calls: 100000000000000002 (calls) is not a category'))
    assert.ok(problems.includes('roles.ranks[0]: role 100000000000000006 not found'))
    assert.ok(problems.includes('channels.reportsName: no channel named "⛔│reports"'))
    assert.equal(problems.length, 7)
})

// A bot member whose highest role is at `top` and that has `perms` everywhere (or `perChannel[id]` in a channel)
const perms = (list) => ({ has: (flag) => list.some((p) => P[p] === flag) })
const ALL = ['ViewChannel', 'SendMessages', 'EmbedLinks', 'AttachFiles', 'ManageChannels', 'ManageRoles', 'MoveMembers', 'ManageGuild', 'KickMembers']
const fullGuild = ({ top = 10, guildPerms = ALL, perChannel = {}, rolePositions = {}, extraChannels = [] } = {}) => {
    const me = { roles: { highest: { position: top } }, permissions: perms(guildPerms) }
    const channel = (id, name, type, parentId = null) => ({ id, name, type, parentId, permissionsFor: () => perms(perChannel[id] ?? ALL) })
    const channels = [
        channel('200000000000000001', 'good-news', ChannelType.GuildText),
        channel('200000000000000002', 'create call', ChannelType.GuildVoice),
        channel('200000000000000003', 'Calls', ChannelType.GuildCategory),
        channel('200000000000000004', 'Survey', ChannelType.GuildCategory),
        channel('200000000000000005', 'errors', ChannelType.GuildText),
        ...extraChannels.map((c) => channel(c.id, c.name, c.type ?? ChannelType.GuildText, c.parentId)),
    ]
    const roles = ['300000000000000001', '300000000000000002'].map((id) => [id, { id, name: `role-${id.slice(-1)}`, position: rolePositions[id] ?? 1, managed: false }])
    return { members: { me }, channels: { cache: new Map(channels.map((c) => [c.id, c])) }, roles: { cache: new Map(roles) } }
}
const fullCfg = {
    features: { 'dynamic-calls': true, survey: true, xp: true },
    survey: { kickAfterDays: 7 },
    channels: { goodNews: '200000000000000001', createCall: '200000000000000002' },
    categories: { calls: '200000000000000003', survey: '200000000000000004' },
    roles: { everyone: '300000000000000001', ranks: ['300000000000000002'] },
    xpChannels: {},
    logging: { errors: { console: true, channels: ['200000000000000005'] }, archiveDms: { console: false, channels: ['auto:dm-log'] } },
}
const problemsOf = (guild, cfg = fullCfg) => checkGuild(guild, cfg).filter((r) => r.level !== 'ok')

test('a server that matches the config has no problems', () => {
    assert.deepEqual(problemsOf(fullGuild()), [])
})

test('reports a channel of the wrong type', () => {
    const cfg = { ...fullCfg, channels: { ...fullCfg.channels, createCall: '200000000000000001' } }
    assert.deepEqual(problemsOf(fullGuild(), cfg).map((r) => r.text), ['200000000000000001 (#good-news) is not a voice channel'])
})

test('reports missing permissions in a channel, in a category and in the server', () => {
    const guild = fullGuild({
        guildPerms: ALL.filter((p) => p !== 'KickMembers'),
        perChannel: { '200000000000000005': ['ViewChannel', 'SendMessages'], '200000000000000004': ['ViewChannel'] },
    })
    const texts = problemsOf(guild).map((r) => `${r.where}: ${r.text}`)
    assert.deepEqual(texts, [
        'categories.survey: the bot is missing Manage Channels, Manage Roles in Survey',
        'logging.errors: the bot is missing Embed Links in #errors',
        'server: Kick Members: the bot is missing Kick Members, needed for kicking members who never finish the survey',
    ])
})

test('permissions of a feature that is off are not checked', () => {
    const cfg = { ...fullCfg, features: { 'dynamic-calls': false, survey: false, xp: false } }
    const guild = fullGuild({ guildPerms: [], perChannel: { '200000000000000003': [], '200000000000000004': [], '200000000000000002': [] } })
    assert.deepEqual(problemsOf(guild, cfg), [])
})

test('reports a rank role above the bot', () => {
    const [problem] = problemsOf(fullGuild({ top: 5, rolePositions: { '300000000000000002': 7 } }))
    assert.equal(problem.where, 'roles.ranks[0]')
    assert.match(problem.text, /above the bot's highest role/)
})

test('warns when a category is close to 50 channels and errors when full', () => {
    const fill = (n) => Array.from({ length: n }, (_, i) => ({ id: `4000000000000${String(i).padStart(5, '0')}`, name: `s${i}`, parentId: '200000000000000004' }))
    const [near] = problemsOf(fullGuild({ extraChannels: fill(46) }))
    assert.deepEqual([near.level, near.text], ['warn', 'Survey has 46/50 channels'])
    const [full] = problemsOf(fullGuild({ extraChannels: fill(50) }))
    assert.equal(full.level, 'error')
})
