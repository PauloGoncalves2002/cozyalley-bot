const User = require('../models/user-schema')
const xpStore = require('./xpStore')

// Who invited whom (users.invitedById) and which account is a secondary account of which
// (users.accFrom), set by hand: the !invitedby and !alt commands and the web panel's invite tree
// use these, so the rules are the same everywhere. The XP is worked out again on the next read.
//
// Each change returns { ok: true, before } or { ok: false, error, other? }, where error is:
//  - self:         an account can't be its own inviter / main account
//  - loop:         the inviter was (directly or through others) invited by the member
//  - mainIsAlt:    the main account is itself a secondary account (of `other`)
//  - altHasAlts:   the account has secondary accounts of its own, so it can't be one
//  - nothing:      there was nothing to remove

const isId = (value) => /^\d{17,20}$/.test(value ?? '')
const MAX_CHAIN = 100

/** True when `memberId` is somewhere up the invite chain of `inviterId` (setting it would make a loop). */
async function wouldLoop(memberId, inviterId) {
    let current = inviterId
    for (let i = 0; i < MAX_CHAIN && current; i++) {
        if (current === memberId) return true
        current = (await User.findOne({ discordId: current }, { invitedById: 1 }).lean())?.invitedById
        if (!isId(current)) return false
    }
    return false
}

/** Sets who invited `memberId`, or clears it with inviterId null. */
async function setInviter(memberId, inviterId) {
    const before = (await User.findOne({ discordId: memberId }, { invitedById: 1 }).lean())?.invitedById ?? null
    if (!inviterId) {
        const { modifiedCount } = await User.updateOne({ discordId: memberId, invitedById: { $nin: [null, ''] } }, { $unset: { invitedById: 1 } })
        xpStore.invalidate()
        return modifiedCount ? { ok: true, before } : { ok: false, error: 'nothing' }
    }
    if (inviterId === memberId) return { ok: false, error: 'self' }
    if (await wouldLoop(memberId, inviterId)) return { ok: false, error: 'loop' }
    await User.updateOne({ discordId: memberId }, { $set: { invitedById: inviterId } }, { upsert: true })
    xpStore.invalidate()
    return { ok: true, before }
}

/** Makes `altId` a secondary account of `mainId`, or a main account again with mainId null. */
async function setMain(altId, mainId) {
    const before = (await User.findOne({ discordId: altId }, { accFrom: 1 }).lean())?.accFrom ?? null
    if (!mainId) {
        const { modifiedCount } = await User.updateOne({ discordId: altId, accFrom: { $nin: [null, ''] } }, { $unset: { accFrom: 1 } })
        xpStore.invalidate()
        return modifiedCount ? { ok: true, before } : { ok: false, error: 'nothing' }
    }
    if (mainId === altId) return { ok: false, error: 'self' }
    // Only one level: a main account can't be a secondary account, and the other way round
    const [main, altsOfAlt] = await Promise.all([User.findOne({ discordId: mainId }, { accFrom: 1 }).lean(), User.exists({ accFrom: altId })])
    if (main?.accFrom) return { ok: false, error: 'mainIsAlt', other: main.accFrom }
    if (altsOfAlt) return { ok: false, error: 'altHasAlts' }
    await User.updateOne({ discordId: altId }, { $set: { accFrom: mainId } }, { upsert: true })
    xpStore.invalidate()
    return { ok: true, before }
}

module.exports = { wouldLoop, setInviter, setMain, isId }
