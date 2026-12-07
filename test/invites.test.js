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
    const { wouldLoop } = require('../commands/mod/invitedby')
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
