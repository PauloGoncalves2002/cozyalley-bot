const User = require('../models/user-schema')
const UserXp = require('../models/userXp-schema')
const { mergeUserXps } = require('./xpStore')

// Tidies the members' data at every start, before anything reads it:
//  - a member saved twice (old versions of the bot could) becomes one document, in users and in
//    userxps, and unique indexes stop it from happening again;
//  - links between members that make no sense are removed: a member who is their own main
//    account or inviter, a secondary account of a secondary account (moved to the real main),
//    loops of secondary accounts, and a member "invited" by one of their own accounts.
// Secondary accounts never count as invites for affiliate XP (see lib/xpStore.js); their
// invitedById is kept, in case they are unlinked later.

const isId = (value) => /^\d{17,20}$/.test(value ?? '')
const idOrder = (a, b) => String(a._id).localeCompare(String(b._id))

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
        }
        if ((doc.highestRank ?? 0) > (merged.highestRank ?? 0)) merged.highestRank = doc.highestRank
        if (doc.firstJoin && (!merged.firstJoin || doc.firstJoin < merged.firstJoin)) merged.firstJoin = doc.firstJoin
    }
    return merged
}

/** The members saved more than once: [[doc, doc...], ...]. */
function duplicates(docs) {
    const byId = new Map()
    for (const doc of docs) {
        if (!byId.has(doc.discordId)) byId.set(doc.discordId, [])
        byId.get(doc.discordId).push(doc)
    }
    return [...byId.values()].filter((group) => group.length > 1)
}

/**
 * The fixes the links between members need (one users document per member): a list of
 * { discordId, set, unset, why }.
 */
function linkFixes(users) {
    const byId = new Map(users.map((u) => [u.discordId, { ...u }])) // fixed as we go, so a loop is only cut once
    const fixes = []
    const fix = (u, change, why) => {
        fixes.push({ discordId: u.discordId, ...change, why })
        for (const field of change.unset ?? []) delete u[field]
        Object.assign(u, change.set)
    }

    // The main account at the end of a chain of secondary accounts, or null for a loop
    const mainOf = (u) => {
        const seen = new Set([u.discordId])
        let current = u.accFrom
        for (;;) {
            const next = byId.get(current)
            if (!next?.accFrom) return current
            if (seen.has(next.discordId)) return null
            seen.add(next.discordId)
            current = next.accFrom
        }
    }
    for (const u of byId.values()) {
        if (!u.accFrom) continue
        if (u.accFrom === u.discordId) fix(u, { unset: ['accFrom'] }, 'was its own secondary account')
        else if (mainOf(u) === null) fix(u, { unset: ['accFrom'] }, `was in a loop of secondary accounts (${u.accFrom})`)
    }
    for (const u of byId.values()) {
        if (!u.accFrom) continue
        const root = mainOf(u)
        if (root !== u.accFrom) fix(u, { set: { accFrom: root } }, `was a secondary account of ${u.accFrom}, itself a secondary account of ${root}`)
    }

    // A member "invited" by themselves or by one of their own accounts
    const main = (id) => byId.get(id)?.accFrom || id
    for (const u of byId.values()) {
        if (!isId(u.invitedById)) continue
        if (u.invitedById === u.discordId) fix(u, { unset: ['invitedById'] }, 'was invited by itself')
        else if (main(u.invitedById) === main(u.discordId)) fix(u, { unset: ['invitedById'] }, `was "invited" by ${u.invitedById}, one of its own accounts`)
    }
    return fixes
}

async function mergeDuplicates(Model, merge, label) {
    const groups = duplicates(await Model.find({}).lean())
    for (const group of groups) {
        const merged = merge(group)
        const others = group.filter((doc) => String(doc._id) !== String(merged._id)).map((doc) => doc._id)
        await Model.collection.replaceOne({ _id: merged._id }, merged)
        await Model.collection.deleteMany({ _id: { $in: others } })
        console.log(`DB cleanup: ${label} ${merged.discordId} was saved ${group.length} times, merged into one`)
    }
    // Saving a member twice can't happen any more
    await Model.collection.createIndex({ discordId: 1 }, { unique: true })
    return groups.length
}

/** Runs the cleanup. Call after connecting to MongoDB and before anything reads members' data. */
async function cleanDatabase() {
    const started = Date.now()
    const users = await mergeDuplicates(User, mergeUsers, 'member')
    // userxps keeps the oldest document, with the totals of all added up
    const userxps = await mergeDuplicates(UserXp, (group) => ({ ...mergeUserXps([...group].sort(idOrder))[0], _id: [...group].sort(idOrder)[0]._id }), 'XP of member')

    const fixes = linkFixes(await User.find({}, { discordId: 1, accFrom: 1, invitedById: 1 }).lean())
    for (const f of fixes) {
        const update = {}
        if (f.set) update.$set = f.set
        if (f.unset) update.$unset = Object.fromEntries(f.unset.map((field) => [field, 1]))
        await User.updateOne({ discordId: f.discordId }, update)
        console.log(`DB cleanup: ${f.discordId} ${f.why}: ${f.set ? `now ${JSON.stringify(f.set)}` : `removed ${f.unset.join(', ')}`}`)
    }
    const done = users + userxps + fixes.length
    console.log(done ? `DB cleanup: ${users} duplicate members, ${userxps} duplicate XP documents and ${fixes.length} links fixed in ${Date.now() - started} ms` : 'DB cleanup: nothing to fix')
}

module.exports = { cleanDatabase, mergeUsers, duplicates, linkFixes }
