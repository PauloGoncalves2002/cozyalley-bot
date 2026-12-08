const User = require('../models/user-schema')
const UserXp = require('../models/userXp-schema')
const Award = require('../models/award-schema')
const Warn = require('../models/warn-schema')
const { roles, xpChannels } = require('../config')

const CHAT_KEYS = [...new Set([...Object.values(xpChannels).map((c) => c.key), 'interesting', 'callChat', 'others'])]
const ONE_WEEK = 604_800_000

/** Returns the user's XP document, creating it if needed. */
async function getOrCreateUserXp(discordId) {
    return UserXp.findOneAndUpdate({ discordId }, { $setOnInsert: { discordId } }, { upsert: true, returnDocument: 'after' })
}

const isNewUser = (userDb) => userDb.firstJoin && Date.now() - userDb.firstJoin < ONE_WEEK

/** Applies the shared XP modifiers (new members get x5 during their first week). */
function applyBoosts(xp, userDb) {
    return isNewUser(userDb) ? xp * 5 : xp
}

// Where getXp reads its data from; replaced in the tests.
const sources = {
    userXp: (discordId) => UserXp.findOne({ discordId }).lean(),
    awards: (discordId) => Award.find({ discordId }, { xp: 1 }).lean(),
    warns: (discordId) => Warn.find({ discordId }, { xp: 1 }).lean(),
    // Only members who finished the welcome survey count as invites, and secondary accounts
    // don't (their XP already goes to the main account in full).
    invited: (discordId) => User.find({ invitedById: discordId, rank: { $gte: 1 }, accFrom: { $in: [null, ''] } }, { discordId: 1 }).lean(),
    otherAccounts: (discordId) => User.find({ accFrom: discordId }, { discordId: 1 }).lean(),
}

const AFFILIATE_BONUS = 1000 // per member invited...
const AFFILIATE_SHARE = 0.1 // ...plus this share of their total XP

const sum = (items, fn) => items.reduce((total, item) => total + (fn(item) || 0), 0)

/**
 * Calculates every XP component for a user. Affiliate and secondary-account XP include the
 * other users' totals, so it is recursive: `cache` (id -> promise) lets one run reuse what it
 * already worked out (e.g. the daily rank update), and a user already being calculated higher
 * up the chain counts as 0, so loops in the data (A invited B, B invited A) can't hang it.
 */
async function getXp(discordId, cache = new Map(), chain = new Set()) {
    if (chain.has(discordId)) return { ...EMPTY_XP }
    if (!cache.has(discordId)) cache.set(discordId, calculate(discordId, cache, new Set(chain).add(discordId)))
    return cache.get(discordId)
}

const EMPTY_XP = { totalXp: 0, chatXp: 0, callXp: 0, awardsXp: 0, warnsXp: 0, affiliateXp: 0, dailyXp: 0, otherAccsXp: 0 }

async function calculate(discordId, cache, chain) {
    const [userXp, awards, warns, invited, otherAccs] = await Promise.all([
        sources.userXp(discordId),
        sources.awards(discordId),
        sources.warns(discordId),
        sources.invited(discordId),
        sources.otherAccounts(discordId),
    ])

    const ownChatXp = userXp ? sum(CHAT_KEYS, (key) => userXp[`${key}Xp`]) : 0
    const ownCallXp = userXp?.callXp || 0
    const ownDailyXp = userXp?.dailyXp || 0
    const ownAwardsXp = sum(awards, (a) => a.xp)
    const ownWarnsXp = sum(warns, (w) => w.xp)

    // One at a time: with a shared cache, two branches working in parallel could each wait for the other
    const xpOf = async (users) => {
        const result = []
        for (const user of users) result.push(await getXp(user.discordId, cache, chain))
        return result
    }
    const invitedXp = await xpOf(invited)
    const otherXp = await xpOf(otherAccs)
    const fromOthers = (key) => sum(otherXp, (x) => x[key])

    // Secondary accounts' XP counts for the main account category by category (their chat XP as
    // chat XP, their call XP as call XP...). otherAccsXp is how much of the total came from them.
    const chatXp = ownChatXp + fromOthers('chatXp')
    const callXp = ownCallXp + fromOthers('callXp')
    const dailyXp = ownDailyXp + fromOthers('dailyXp')
    const awardsXp = ownAwardsXp + fromOthers('awardsXp')
    const warnsXp = ownWarnsXp + fromOthers('warnsXp')
    const affiliateXp = sum(invitedXp, (x) => AFFILIATE_BONUS + x.totalXp * AFFILIATE_SHARE) + fromOthers('affiliateXp')
    const otherAccsXp = fromOthers('totalXp')

    const totalXp = chatXp + callXp + awardsXp - warnsXp + affiliateXp + dailyXp
    return { totalXp, chatXp, callXp, awardsXp, warnsXp, affiliateXp, dailyXp, otherAccsXp }
}

/** Gives the member the role of their rank and removes the other rank roles. */
async function syncRank(member, userDb) {
    const roleId = roles.ranks[userDb?.rank - 1]
    if (!roleId) return console.error(`syncRank: invalid rank ${userDb?.rank} for ${member.user.tag}`)

    const toRemove = roles.ranks.filter((id) => id !== roleId && member.roles.cache.has(id))
    if (toRemove.length) await member.roles.remove(toRemove)
    if (!member.roles.cache.has(roleId)) await member.roles.add(roleId)
}

module.exports = { CHAT_KEYS, getOrCreateUserXp, applyBoosts, getXp, syncRank, sources }
