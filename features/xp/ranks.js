const { Events } = require('discord.js')
const XpSnapshot = require('../../models/xpSnapshot-schema')
const User = require('../../models/user-schema')
const { roles } = require('../../config')
const { startOfDay } = require('../../lib/ranks')
const { KEEP_HISTORY, evaluate, applyRank } = require('../../lib/rankUpdate')
const { fetchAllMembers } = require('../../lib/members')
const { warnIfAtRisk } = require('../../lib/rankWarning')
const log = require('../../lib/logRoutes')

// Once a day: save every member's XP (the history the "recent XP" requirements need),
// then move each member to the rank their XP gives them. !rankupdate does the same by hand.

const HOUR = 3_600_000
let lastRun = 0

/**
 * Returns { kind, warned }: the kind of rank change (null for none, 'skipped' when already done
 * today) and the result of the "you will drop a rank" DM (lib/rankWarning.js), when one was due.
 */
async function updateMember(member, userDb, today, xpCache) {
    // Already done today (e.g. the bot restarted in the middle of a run)
    if (await XpSnapshot.exists({ discordId: member.id, date: today })) return { kind: 'skipped' }

    const result = await evaluate(member, userDb, today, xpCache)
    const { xp } = result
    const snapshot = await XpSnapshot.create({ discordId: member.id, date: today, totalXp: xp.totalXp, chatXp: xp.chatXp, callXp: xp.callXp })
    const kind = await applyRank(member, userDb, result)
    if (kind) return { kind } // the rank just changed: no warning today

    // A failed warning must not count as a failed rank update
    const history = [...result.history, snapshot.toObject()]
    const warned = await warnIfAtRisk(member, userDb, { xp, history, today }).catch((err) => {
        console.error(`ranks: couldn't send the rank warning to ${member.user.tag}:`, err)
        return 'failed'
    })
    return { kind, warned }
}

async function dailyUpdate(client) {
    const today = startOfDay()
    if (lastRun === today.getTime()) return
    lastRun = today.getTime()

    const guild = client.guilds.cache.get(roles.everyone) // the @everyone role has the server's ID
    if (!guild) return console.error('ranks: server not found')

    log('rankSummary', 'Daily rank update: starting')
    const members = await fetchAllMembers(guild)
    // Main accounts only: a secondary account's XP counts for its main, so it has no rank of its own
    const users = await User.find({ rank: { $gte: 1 }, accFrom: { $in: [null, ''] } })
    const count = { done: 0, skipped: 0, failed: 0, up: 0, dropped: 0, warned: 0 }
    const xpCache = new Map() // invited/secondary accounts' XP is worked out once for the whole run
    for (const userDb of users) {
        const member = members.get(userDb.discordId)
        if (!member) continue
        const { kind, warned } = await updateMember(member, userDb, today, xpCache).catch((err) => {
            count.failed++
            console.error(`ranks: ${member.user.tag}:`, err.message)
            return { kind: 'failed' }
        })
        if (warned === 'sent' || warned === 'closed') count.warned++
        if (kind === 'skipped') count.skipped++
        else if (kind !== 'failed') count.done++
        if (kind === 'reached' || kind === 'returned') count.up++
        if (kind === 'dropped') count.dropped++
    }
    await XpSnapshot.deleteMany({ date: { $lt: new Date(today - KEEP_HISTORY) } })

    // Nothing to report when a restart found the day already done
    if (!count.done && !count.failed) return log('rankSummary', 'Daily rank update: already done today')
    const summary =
        `Daily rank update done: ${count.done} members, ${count.up} up, ${count.dropped} down` +
        (count.warned ? `, ${count.warned} warned they may drop` : '') +
        (count.skipped ? `, ${count.skipped} already done` : '') +
        (count.failed ? `, ${count.failed} failed` : '')
    log.console('rankSummary', summary)
    await log.post('rankSummary', `🗓️ ${summary}`, guild)
}

module.exports = (client) => {
    const run = () =>
        dailyUpdate(client).catch((err) => {
            lastRun = 0 // try again at the next hourly check instead of skipping the day
            console.error('ranks: daily update failed, retrying within the hour:', err)
        })
    client.once(Events.ClientReady, () => {
        run()
        setInterval(run, HOUR) // runs the first time it fires on a new (UTC) day
    })
}
