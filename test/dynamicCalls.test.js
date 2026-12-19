const test = require('node:test')
const assert = require('node:assert')
const { createCall, callHelp } = require('../features/dynamic-calls')

/** A fake guild that records what is created and deleted; setChannel fails like Discord does when the member left voice. */
function fakeMember({ leaves }) {
    const deleted = []
    const sent = []
    let n = 0
    const thing = (kind) => {
        const id = String(1000000000000000000n + BigInt(++n))
        return { id, kind, delete: async () => deleted.push(kind), send: async (msg) => sent.push(msg) }
    }
    const member = {
        displayName: 'Ana',
        user: { tag: 'ana' },
        voice: {
            channelId: leaves ? null : '1',
            setChannel: async () => {
                if (leaves) throw Object.assign(new Error('Target user is not connected to voice.'), { code: 40032 })
            },
        },
        guild: {
            channels: { create: async ({ type }) => thing(type === 2 ? 'voice' : 'chat') },
            roles: { create: async () => thing('role') },
        },
    }
    return { member, deleted, sent }
}

test('a call whose owner left before being moved into it is deleted at once', async () => {
    const { member, deleted } = fakeMember({ leaves: true })
    await createCall(member)
    assert.deepStrictEqual(deleted.sort(), ['chat', 'role', 'voice'])
})

test('a call is kept when the owner is moved into it', async () => {
    const { member, deleted } = fakeMember({ leaves: false })
    await createCall(member)
    assert.deepStrictEqual(deleted, [])
})

test('a new call chat gets a message explaining the call commands', async () => {
    const { member, sent } = fakeMember({ leaves: false })
    await createCall(member)
    assert.strictEqual(sent.length, 1)
    assert.strictEqual(sent[0].content, callHelp())
})

test('no help message is sent when the call is deleted at once', async () => {
    const { member, sent } = fakeMember({ leaves: true })
    await createCall(member)
    assert.deepStrictEqual(sent, [])
})

test('the help message has an example of every call command', () => {
    const help = callHelp('!')
    for (const example of ['!limit 4', '!limit auto', '!limit remove', '!name ']) assert.ok(help.includes(example), example)
})
