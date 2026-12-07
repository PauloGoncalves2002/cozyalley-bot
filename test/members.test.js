const test = require('node:test')
const assert = require('node:assert')
const { fetchAllMembers, _test } = require('../lib/members')

function fakeGuild(results) {
    const guild = { id: '1', calls: 0, members: { cache: new Map([['a', {}]]) } }
    guild.members.fetch = async () => {
        const result = results[guild.calls++]
        if (result instanceof Error) throw result
        return result
    }
    return guild
}

const rateLimit = () => Object.assign(new Error('rate limited'), { name: 'GatewayRateLimitError', data: { retry_after: 0.01 } })

test('calls at the same time share one fetch, and a recent list is reused', async () => {
    _test.reset()
    const all = new Map([['a', {}], ['b', {}]])
    const guild = fakeGuild([all])
    const [first, second] = await Promise.all([fetchAllMembers(guild), fetchAllMembers(guild)])
    assert.strictEqual(first, all)
    assert.strictEqual(second, all)
    assert.strictEqual(await fetchAllMembers(guild), guild.members.cache)
    assert.strictEqual(guild.calls, 1)
})

test('a rate-limited fetch is retried', async () => {
    _test.reset()
    const all = new Map()
    const guild = fakeGuild([rateLimit(), all])
    assert.strictEqual(await fetchAllMembers(guild), all)
    assert.strictEqual(guild.calls, 2)
})

test('other errors are not retried', async () => {
    _test.reset()
    const guild = fakeGuild([new Error('boom')])
    await assert.rejects(fetchAllMembers(guild), /boom/)
    assert.strictEqual(guild.calls, 1)
})
