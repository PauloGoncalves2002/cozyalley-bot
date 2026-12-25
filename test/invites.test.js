const test = require('node:test')
const assert = require('node:assert/strict')
const { snapshot, findUsedInvite } = require('../lib/invites')

const snap = (list) => snapshot(list.map(([code, uses, inviterId]) => ({ code, uses, inviter: inviterId ? { id: inviterId } : null })))

test('finds the invite whose uses went up', () => {
    const before = snap([['aaa', 3, 'x'], ['bbb', 0, 'y']])
    const after = snap([['aaa', 3, 'x'], ['bbb', 1, 'y']])
    assert.deepEqual(findUsedInvite(before, after), { code: 'bbb', uses: 1, inviterId: 'y' })
})

test('an invite created after the snapshot counts from 0', () => {
    assert.equal(findUsedInvite(snap([]), snap([['new', 1, 'z']])).inviterId, 'z')
})

test('an invite deleted on its last use is found by being gone', () => {
    const before = snap([['aaa', 3, 'x'], ['once', 0, 'y']])
    const after = snap([['aaa', 3, 'x']])
    assert.deepEqual(findUsedInvite(before, after), { code: 'once', uses: 1, inviterId: 'y' })
})

test('unclear cases give null', () => {
    const before = snap([['aaa', 0, 'x'], ['bbb', 0, 'y']])
    assert.equal(findUsedInvite(before, snap([['aaa', 1, 'x'], ['bbb', 1, 'y']])), null) // two joins at once
    assert.equal(findUsedInvite(before, before), null) // nothing changed (e.g. vanity URL)
    assert.equal(findUsedInvite(before, snap([])), null) // two invites gone
})

test('setting an inviter that would make a loop is refused', async (t) => {
    const User = require('../models/user-schema')
    const { wouldLoop } = require('../commands/members/invitedby')
    // 111 invited 222, 222 invited 333; 444 has an old 'error' entry
    const invitedBy = { 222: '111', 333: '222', 444: 'error' }
    t.mock.method(User, 'findOne', ({ discordId }) => ({ lean: async () => ({ invitedById: invitedBy[discordId] }) }))
    const id = (n) => String(n).padStart(18, '0')
    for (const key of Object.keys(invitedBy)) invitedBy[id(key)] = invitedBy[key] === 'error' ? 'error' : id(invitedBy[key])
    assert.equal(await wouldLoop(id(111), id(333)), true) // 111 -> 222 -> 333 -> 111
    assert.equal(await wouldLoop(id(111), id(222)), true)
    assert.equal(await wouldLoop(id(333), id(111)), false)
    assert.equal(await wouldLoop(id(555), id(444)), false)
})

test('links: an inviter is refused when it would make a loop or is the member', async (t) => {
    const User = require('../models/user-schema')
    const { setInviter, setMain } = require('../lib/links')
    const id = (n) => String(n).padStart(18, '0')
    const invitedBy = { [id(222)]: id(111) }
    const accFrom = { [id(777)]: id(888) }
    t.mock.method(User, 'findOne', ({ discordId }) => ({ lean: async () => ({ invitedById: invitedBy[discordId], accFrom: accFrom[discordId] }) }))
    t.mock.method(User, 'exists', async ({ accFrom: main }) => Object.values(accFrom).includes(main))
    const writes = []
    t.mock.method(User, 'updateOne', async (filter, update) => (writes.push([filter, update]), { modifiedCount: 1 }))
    assert.deepEqual(await setInviter(id(111), id(111)), { ok: false, error: 'self' })
    assert.deepEqual(await setInviter(id(111), id(222)), { ok: false, error: 'loop' })
    assert.equal((await setInviter(id(333), id(222))).ok, true)
    assert.deepEqual(await setMain(id(555), id(777)), { ok: false, error: 'mainIsAlt', other: id(888) })
    assert.deepEqual(await setMain(id(888), id(555)), { ok: false, error: 'altHasAlts' })
    assert.equal((await setMain(id(555), id(666))).ok, true)
    assert.deepEqual(writes.map(([f, u]) => [f.discordId, Object.keys(u.$set)[0]]), [[id(333), 'invitedById'], [id(555), 'accFrom']])
})
