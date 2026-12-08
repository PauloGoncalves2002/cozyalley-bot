const test = require('node:test')
const assert = require('node:assert/strict')
const { who, label } = require('../lib/names')

const MEMBER = '111111111111111111'
const LEFT = '222222222222222222'
const DELETED = '333333333333333333'
const FLAKY = '444444444444444444'

function fakeClient() {
    const member = { id: MEMBER, displayName: 'Member', user: { username: 'member' }, displayAvatarURL: () => null }
    const guild = { members: { cache: new Map([[MEMBER, member]]), fetch: async () => new Map() } }
    return {
        guilds: { cache: new Map([['g', guild]]) },
        users: {
            fetch: async (id) => {
                if (id === LEFT) return { username: 'left_one', globalName: 'Left *One*', displayAvatarURL: () => null }
                if (id === DELETED) throw Object.assign(new Error('Unknown User'), { code: 10013 })
                throw new Error('network down')
            },
        },
    }
}

test('members get a mention, people who left their name, deleted accounts say so', async () => {
    const shown = await who(fakeClient(), [MEMBER, LEFT, DELETED, FLAKY, null, 'nope'])
    assert.equal(shown.get(MEMBER), `<@${MEMBER}>`)
    assert.equal(shown.get(LEFT), '**Left \\*One\\*** (left)') // markdown in names is escaped
    assert.equal(shown.get(DELETED), 'deleted account')
    assert.equal(shown.get(FLAKY), `<@${FLAKY}>`) // couldn't ask Discord: the mention, as before
    assert.equal(shown.size, 4)
})

test('a deleted account with a tag on record shows the tag', () => {
    assert.equal(label(DELETED, { name: 'old#1234', username: 'old#1234', deleted: true }), '**old#1234** (deleted account)')
})

test('with a time limit, slow Discord lookups go on in the background', async () => {
    const { lookup } = require('../lib/names')
    let release
    const slow = new Promise((resolve) => { release = resolve })
    const client = fakeClient()
    client.users.fetch = async () => { await slow; return { username: 'late', globalName: null, displayAvatarURL: () => null } }
    const started = Date.now()
    const found = await lookup(client, [LEFT], { wait: 50 })
    assert.ok(Date.now() - started < 1000)
    assert.equal(found[LEFT].name, null) // not back yet: shown by ID this time
    release()
})
