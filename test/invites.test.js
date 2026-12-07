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
