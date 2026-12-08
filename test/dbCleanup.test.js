const test = require('node:test')
const assert = require('node:assert/strict')
const { duplicates, linkFixes } = require('../lib/dbCleanup')
const { mergeUsers } = require('../lib/memberMerge')

test('finds members saved more than once', () => {
    const docs = [
        { _id: 1, discordId: 'a' },
        { _id: 2, discordId: 'b' },
        { _id: 3, discordId: 'a' },
    ]
    assert.deepEqual(duplicates(docs), [[docs[0], docs[2]]])
})

test('merges a member saved twice: the survey answers, highest rank, first join; the inviter only from the survey one', () => {
    const merged = mergeUsers([
        { _id: 'b', discordId: 'x', surveyProgress: 0, invitedById: '706535558305808474', firstJoin: new Date('2023-02-04') },
        { _id: 'a', discordId: 'x', surveyProgress: 5, rank: 1, gender: 'm', firstJoin: new Date('2021-06-01') },
    ])
    assert.equal(merged._id, 'a')
    assert.equal(merged.rank, 1)
    assert.equal(merged.gender, 'm')
    assert.deepEqual(merged.firstJoin, new Date('2021-06-01'))
    assert.equal(merged.invitedById, undefined) // the 2023 inviter is from a later join

    const ranked = mergeUsers([
        { _id: 'a', discordId: 'y', surveyProgress: 5, rank: 1, invitedById: '947634260485996635', description: 'hi' },
        { _id: 'b', discordId: 'y', surveyProgress: 0, rank: 2, rankChangedAt: new Date('2026-12-07'), invitedById: '947634260485996635' },
    ])
    assert.equal(ranked.rank, 2)
    assert.deepEqual(ranked.rankChangedAt, new Date('2026-12-07'))
    assert.equal(ranked.invitedById, '947634260485996635')
    assert.equal(ranked.description, 'hi')
})

const A = '100000000000000001'
const B = '100000000000000002'
const C = '100000000000000003'
const D = '100000000000000004'

test('fixes links that make no sense', () => {
    const fixes = linkFixes([
        { discordId: A }, // main
        { discordId: B, accFrom: A, invitedById: A }, // secondary account "invited" by its main
        { discordId: C, accFrom: B }, // secondary of a secondary
        { discordId: D, invitedById: D }, // invited by itself
    ])
    const byId = Object.fromEntries(fixes.map((f) => [f.discordId, f]))
    assert.deepEqual(byId[C].set, { accFrom: A })
    assert.deepEqual(byId[B].unset, ['invitedById'])
    assert.deepEqual(byId[D].unset, ['invitedById'])
    assert.equal(byId[A], undefined)
})

test('a main account invited by its own secondary account is no invite', () => {
    const fixes = linkFixes([
        { discordId: A, invitedById: B },
        { discordId: B, accFrom: A },
    ])
    assert.deepEqual(fixes.map((f) => [f.discordId, f.unset]), [[A, ['invitedById']]])
})

test('a loop of secondary accounts is cut once, and normal data is left alone', () => {
    const fixes = linkFixes([
        { discordId: A, accFrom: B },
        { discordId: B, accFrom: A },
    ])
    assert.equal(fixes.length, 1)
    assert.deepEqual(fixes[0].unset, ['accFrom'])

    assert.deepEqual(
        linkFixes([
            { discordId: A, invitedById: C },
            { discordId: B, accFrom: A, invitedById: C },
            { discordId: C },
            { discordId: D, invitedById: 'error' },
        ]),
        [],
    )
})
