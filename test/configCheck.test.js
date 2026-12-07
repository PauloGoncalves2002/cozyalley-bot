const test = require('node:test')
const assert = require('node:assert/strict')
const { ChannelType } = require('discord.js')
const { expectedIds, findProblems } = require('../lib/configCheck')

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
    assert.ok(problems.includes('categories.calls: 100000000000000002 (#calls) is not a category'))
    assert.ok(problems.includes('roles.ranks[0]: role 100000000000000006 not found'))
    assert.ok(problems.includes('channels.reportsName: no channel named "⛔│reports"'))
    assert.equal(problems.length, 7)
})
