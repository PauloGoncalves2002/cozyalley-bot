const test = require('node:test')
const assert = require('node:assert/strict')
const { isAway, whoWasThere } = require('../features/xp/callXpAdd')

const AFK = 'afk-channel'
const CALL = 'call-channel'
const guild = { afkChannelId: AFK }

function member(id, voice = {}, bot = false) {
    return { id, user: { bot }, voice: { id, guild, channelId: CALL, selfDeaf: false, serverDeaf: false, ...voice } }
}
const channel = (...members) => ({ members: new Map(members.map((m) => [m.id, m])) })
const state = (m, voice) => ({ ...m.voice, ...voice, member: m })
const summary = (there) => Object.fromEntries(there.map((p) => [p.member.id, { away: p.away, stays: p.stays }]))

test('deafened (by themselves or a mod) or in the AFK channel is away; muted is not', () => {
    assert.equal(isAway(member('a').voice), false)
    assert.equal(isAway(member('a', { selfMute: true }).voice), false)
    assert.equal(isAway(member('a', { selfDeaf: true }).voice), true)
    assert.equal(isAway(member('a', { serverDeaf: true }).voice), true)
    assert.equal(isAway(member('a', { channelId: AFK }).voice), true)
    assert.equal(isAway(member('a', { channelId: null, selfDeaf: true }).voice), false) // not in a call
})

test('who was in the call: no bots, no one who just joined, the leaver as they were', () => {
    const a = member('a')
    const deaf = member('b', { selfDeaf: true })
    const bot = member('bot', {}, true)
    const joiner = member('c')
    const leaver = member('d', { channelId: null })
    assert.deepEqual(summary(whoWasThere(channel(a, deaf, bot, joiner), { joiner })), {
        a: { away: false, stays: true },
        b: { away: true, stays: true },
    })
    assert.deepEqual(summary(whoWasThere(channel(a), { leaver: state(leaver, { channelId: CALL, serverDeaf: true }) })), {
        a: { away: false, stays: true },
        d: { away: true, stays: false },
    })
})

test('a deafen change settles the time before it with the old state', () => {
    const a = member('a')
    const nowDeaf = member('b', { selfDeaf: true })
    // b was listening until now: that time counts as not away
    assert.deepEqual(summary(whoWasThere(channel(a, nowDeaf), { changed: state(nowDeaf, { selfDeaf: false }) })), {
        a: { away: false, stays: true },
        b: { away: false, stays: true },
    })
    // b was deafened until now
    const nowHearing = member('b')
    assert.deepEqual(summary(whoWasThere(channel(a, nowHearing), { changed: state(nowHearing, { selfDeaf: true }) })), {
        a: { away: false, stays: true },
        b: { away: true, stays: true },
    })
})

test('everyone in the AFK channel is away', () => {
    const there = whoWasThere(channel(member('a', { channelId: AFK }), member('b', { channelId: AFK })))
    assert.ok(there.every((p) => p.away))
})
