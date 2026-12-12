const User = require('../models/user-schema')
const UserXp = require('../models/userXp-schema')
const { mergeUsers, mergeUserXps } = require('./memberMerge')
const log = require('./logRoutes')

// Tidies the members' data at every start, before anything reads it:
//  - a member saved twice (old versions of the bot could) becomes one document, in users and in
//    userxps, and unique indexes stop it from happening again;
//  - links between members that make no sense are removed: a member who is their own main
//    account or inviter, a secondary account of a secondary account (moved to the real main),
//    loops of secondary accounts, and a member "invited" by one of their own accounts.
// Secondary accounts never count as invites for affiliate XP (see lib/xpStore.js); their
// invitedById is kept, in case they are unlinked later.

const isId = (value) => /^\d{17,20}$/.test(value ?? '')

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
        log('system', `DB cleanup: ${label} ${merged.discordId} was saved ${group.length} times, merged into one`)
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
    const userxps = await mergeDuplicates(UserXp, (group) => mergeUserXps(group)[0], 'XP of member')

    const fixes = linkFixes(await User.find({}, { discordId: 1, accFrom: 1, invitedById: 1 }).lean())
    for (const f of fixes) {
        const update = {}
        if (f.set) update.$set = f.set
        if (f.unset) update.$unset = Object.fromEntries(f.unset.map((field) => [field, 1]))
        await User.updateOne({ discordId: f.discordId }, update)
        log('system', `DB cleanup: ${f.discordId} ${f.why}: ${f.set ? `now ${JSON.stringify(f.set)}` : `removed ${f.unset.join(', ')}`}`)
    }
    const done = users + userxps + fixes.length
    log('system', done ? `DB cleanup: ${users} duplicate members, ${userxps} duplicate XP documents and ${fixes.length} links fixed in ${Date.now() - started} ms` : 'DB cleanup: nothing to fix')
}

module.exports = { cleanDatabase, duplicates, linkFixes }
