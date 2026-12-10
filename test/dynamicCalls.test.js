const test = require('node:test')
const assert = require('node:assert')
const { createCall } = require('../features/dynamic-calls')

/** A fake guild that records what is created and deleted; setChannel fails like Discord does when the member left voice. */
function fakeMember({ leaves }) {
    const deleted = []
    let n = 0
    const thing = (kind) => {
        const id = String(1000000000000000000n + BigInt(++n))
        return { id, kind, delete: async () => deleted.push(kind) }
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
    return { member, deleted }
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
