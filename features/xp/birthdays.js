const { Events } = require('discord.js')
const { roles } = require('../../config')
const { sendBirthdayDms } = require('../../lib/memberDms')
const log = require('../../lib/logRoutes')

// Every hour: a birthday DM to the members whose birthday is today (server time), once a year.
// The birthday XP bonus itself is in lib/xpRules.js.

const HOUR = 3_600_000

module.exports = (client) => {
    const run = async () => {
        const guild = client.guilds.cache.get(roles.everyone) // the @everyone role has the server's ID
        if (!guild) return console.error('birthdays: server not found')
        const count = await sendBirthdayDms(guild)
        if (count.sent || count.closed || count.failed)
            log('dmSent', `Birthday DMs: ${count.sent} sent, ${count.closed} with DMs closed, ${count.failed} failed`)
    }
    const safeRun = () => run().catch((err) => console.error('birthdays: check failed, trying again within the hour:', err))
    client.once(Events.ClientReady, () => {
        setTimeout(safeRun, 60_000) // let the startup work settle first
        setInterval(safeRun, HOUR)
    })
}
