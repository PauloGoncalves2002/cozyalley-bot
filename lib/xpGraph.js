// Works out members' XP from their own XP plus what comes from other members: invited members
// (affiliate XP) and secondary accounts. Pure and synchronous, on data the store keeps in memory
// (lib/xpStore.js), so every member's XP can be worked out at once in a few milliseconds.
//
// `data`:
//   own:     Map id -> { chat: { key: xp }, call, daily, games } (the member's own XP)
//   awards:  Map id -> XP awarded
//   warns:   Map id -> XP taken by warns
//   invited: Map id -> IDs of the members they invited that count (finished the survey, main accounts)
//   alts:    Map id -> IDs of their secondary accounts

const AFFILIATE_BONUS = 1000 // per member invited...
const AFFILIATE_SHARE = 0.1 // ...plus this share of their total XP

const EMPTY_XP = Object.freeze({ totalXp: 0, chatXp: 0, callXp: 0, awardsXp: 0, warnsXp: 0, affiliateXp: 0, dailyXp: 0, gamesXp: 0, otherAccsXp: 0 })

const sum = (values) => values.reduce((total, value) => total + (value || 0), 0)

/**
 * A member's XP, and whether a loop in the data was cut on the way (A invited B, B invited A...):
 * a member already being worked out higher up `chain` counts as 0. Results that didn't depend on
 * a cut are kept in `memo` and reused.
 */
function compute(id, data, memo, chain) {
    if (chain.has(id)) return { xp: EMPTY_XP, cut: true }
    if (memo.has(id)) return { xp: memo.get(id), cut: false }

    chain.add(id)
    let cut = false
    const of = (ids) =>
        (ids ?? []).map((other) => {
            const result = compute(other, data, memo, chain)
            cut ||= result.cut
            return result.xp
        })
    const invited = of(data.invited.get(id))
    const alts = of(data.alts.get(id))
    chain.delete(id)

    const own = data.own.get(id)
    const fromAlts = (key) => sum(alts.map((x) => x[key]))

    // Secondary accounts' XP counts for the main account category by category (their chat XP as
    // chat XP, their call XP as call XP...). otherAccsXp is how much of the total came from them.
    const chatXp = sum(Object.values(own?.chat ?? {})) + fromAlts('chatXp')
    const callXp = (own?.call || 0) + fromAlts('callXp')
    const dailyXp = (own?.daily || 0) + fromAlts('dailyXp')
    const gamesXp = (own?.games || 0) + fromAlts('gamesXp') // !aposta wins and losses, !quemdisse rewards
    const awardsXp = (data.awards.get(id) || 0) + fromAlts('awardsXp')
    const warnsXp = (data.warns.get(id) || 0) + fromAlts('warnsXp')
    const affiliateXp = sum(invited.map((x) => AFFILIATE_BONUS + x.totalXp * AFFILIATE_SHARE)) + fromAlts('affiliateXp')
    const otherAccsXp = fromAlts('totalXp')
    const totalXp = chatXp + callXp + awardsXp - warnsXp + affiliateXp + dailyXp + gamesXp

    const xp = { totalXp, chatXp, callXp, awardsXp, warnsXp, affiliateXp, dailyXp, gamesXp, otherAccsXp }
    if (!cut) memo.set(id, xp)
    return { xp, cut }
}

/** One member's XP. `memo` can be shared between calls on the same data. */
function computeXp(id, data, memo = new Map()) {
    return compute(id, data, memo, new Set()).xp
}

/** The XP of each of `ids` (Map id -> XP). */
function computeAll(ids, data) {
    const memo = new Map()
    return new Map([...ids].map((id) => [id, computeXp(id, data, memo)]))
}

module.exports = { AFFILIATE_BONUS, AFFILIATE_SHARE, EMPTY_XP, computeXp, computeAll }
