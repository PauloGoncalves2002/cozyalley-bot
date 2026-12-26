// Joining the documents of a member saved more than once (old versions of the bot could do that).
// Used by the cleanup at every start (lib/dbCleanup.js) and by the XP store (lib/xpStore.js).

const idOrder = (a, b) => String(a._id).localeCompare(String(b._id))

/** A stored number as a plain number (BSON Double/Int32/Long included), or null. */
function num(value) {
    const n = typeof value === 'number' ? value : value?._bsontype ? Number(value) : NaN
    return Number.isFinite(n) ? n : null
}

/**
 * One users document from several of the same member. The base is the one that got furthest in
 * the welcome survey (then the oldest); the others fill in what it lacks. The inviter only comes
 * from the base: another document's inviter is from a later join, not from when they joined.
 */
function mergeUsers(docs) {
    const sorted = [...docs].sort((a, b) => (b.surveyProgress ?? 0) - (a.surveyProgress ?? 0) || idOrder(a, b))
    const merged = { ...sorted[0] }
    for (const doc of sorted.slice(1)) {
        for (const [field, value] of Object.entries(doc)) {
            if (field === '_id' || field === 'invitedById' || value === null || value === undefined || value === '') continue
            if (merged[field] === null || merged[field] === undefined || merged[field] === '') merged[field] = value
        }
        if ((doc.rank ?? 0) > (merged.rank ?? 0)) {
            merged.rank = doc.rank
            if (doc.rankChangedAt) merged.rankChangedAt = doc.rankChangedAt
            if (doc.rankStreakSince) merged.rankStreakSince = doc.rankStreakSince
        }
        if ((doc.highestRank ?? 0) > (merged.highestRank ?? 0)) merged.highestRank = doc.highestRank
        if (doc.firstJoin && (!merged.firstJoin || doc.firstJoin < merged.firstJoin)) merged.firstJoin = doc.firstJoin
    }
    return merged
}

/**
 * One userxps document per member: old versions of the bot sometimes saved a member twice. Totals
 * and counts are added up, times keep the latest (and the !daily streak goes with the latest !daily).
 */
function mergeUserXps(docs) {
    const byId = new Map()
    for (const doc of [...docs].sort(idOrder)) {
        const seen = byId.get(doc.discordId)
        if (!seen) {
            byId.set(doc.discordId, { ...doc })
            continue
        }
        if (doc.lastDaily && (!seen.lastDaily || doc.lastDaily > seen.lastDaily)) seen.dailyStreak = doc.dailyStreak
        for (const [field, value] of Object.entries(doc)) {
            if (field === '_id' || field === '__v' || field === 'discordId' || field === 'dailyStreak') continue
            if (value instanceof Date) seen[field] = !seen[field] || value > seen[field] ? value : seen[field]
            else if (num(value) !== null) seen[field] = (num(seen[field]) ?? 0) + num(value)
            else seen[field] ??= value
        }
    }
    return [...byId.values()]
}

/** Each member once (Map id -> merged users document). */
function usersById(users) {
    const groups = new Map()
    for (const u of users) {
        if (!groups.has(u.discordId)) groups.set(u.discordId, [])
        groups.get(u.discordId).push(u)
    }
    return new Map([...groups].map(([id, docs]) => [id, docs.length > 1 ? mergeUsers(docs) : docs[0]]))
}

module.exports = { num, mergeUsers, mergeUserXps, usersById, idOrder }
