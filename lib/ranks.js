const { rankRequirements } = require('../config')

const DAY = 86_400_000
const DEMOTION_COOLDOWN = 7 * DAY // a member drops at most one rank per week

/** Start of the UTC day of `date`. */
function startOfDay(date = new Date()) {
    const day = new Date(date)
    day.setUTCHours(0, 0, 0, 0)
    return day
}

/**
 * XP gained in the last `days` days, worked out from the daily snapshots (sorted oldest
 * first). While there isn't that much history yet, `coverage` (0 to 1) says how much of
 * the period is known, so the requirement can be scaled down instead of failing everyone.
 */
function recentXp(history, totalXp, days, today) {
    const from = today - days * DAY
    const base = history.findLast((s) => s.date <= from)
    if (base) return { gained: totalXp - base.totalXp, coverage: 1 }

    const oldest = history[0]
    if (!oldest) return { gained: 0, coverage: 0 }
    return { gained: totalXp - oldest.totalXp, coverage: Math.min((today - oldest.date) / (days * DAY), 1) }
}

/** Each requirement of a rank, with the member's current value. */
function checkRequirements(rankIndex, xp, history, today) {
    const req = rankRequirements[rankIndex]
    const checks = []
    if (req.total) checks.push({ label: 'Total XP', have: xp.totalXp, need: req.total })
    if (req.call) checks.push({ label: 'Call XP', have: xp.callXp, need: req.call })
    if (req.chat) checks.push({ label: 'Chat XP', have: xp.chatXp, need: req.chat })
    if (req.recent) {
        const { gained, coverage } = recentXp(history, xp.totalXp, req.recent.days, today)
        const days = req.recent.days === 1 ? 'day' : `${req.recent.days} days`
        checks.push({ label: `XP in the last ${days}`, have: gained, recent: true, need: Math.round(req.recent.xp * coverage) })
    }
    return checks.map((c) => ({ ...c, ok: c.have >= c.need }))
}

/** Highest rank (1-based) whose requirements, and those of every rank below, are met. */
function targetRank(xp, history, today) {
    let rank = 1
    for (let i = 1; i < rankRequirements.length; i++) {
        if (!checkRequirements(i, xp, history, today).every((c) => c.ok)) break
        rank = i + 1
    }
    return rank
}

/** Promotions happen at once; demotions one rank at a time, at most once a week. */
function nextRank(current, target, changedAt, now = new Date()) {
    if (target > current) return target
    if (target < current && (!changedAt || now - changedAt >= DEMOTION_COOLDOWN)) return current - 1
    return current
}

/**
 * What kind of rank change this is, for the announcement: 'reached' (a rank the member never had
 * before), 'returned' (back to a rank they had already reached) or 'dropped'. `highest` is the
 * highest rank the member ever had (before this change).
 */
function rankChange(from, to, highest = from) {
    if (to < from) return 'dropped'
    if (to > from) return to > Math.max(highest ?? 0, from) ? 'reached' : 'returned'
    return null
}

/**
 * When the member's rank streak starts after their rank becomes `rank` at `at`: again at `at` on a
 * drop; otherwise it goes on (members without a saved streak: from their last rank change).
 */
function rankStreakSince(userDb, rank, at) {
    const dropped = userDb?.rank >= 1 && rank < userDb.rank
    return dropped ? at : (userDb?.rankStreakSince ?? userDb?.rankChangedAt ?? at)
}

module.exports = { DAY, DEMOTION_COOLDOWN, startOfDay, recentXp, checkRequirements, targetRank, nextRank, rankChange, rankStreakSince }
