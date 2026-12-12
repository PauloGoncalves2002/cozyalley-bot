const { Events } = require('discord.js')
const { roles } = require('../config')
const history = require('../lib/history')
const recapStore = require('../lib/recapStore')
const { sendRecapDms } = require('../lib/recapDm')
const log = require('../lib/logRoutes')

// The yearly recap (lib/recap.js):
//  - every hour, the recap DMs of the year that just ended, on 1 January (lib/recapDm.js);
//  - at startup, if the history import from Discord was done before it kept what the recap needs
//    (messages per channel and hour, who was in which call), it is redone in the background.

const HOUR = 3_600_000

module.exports = (client) => {
    recapStore.setClient(client)
    const run = async () => {
        const guild = client.guilds.cache.get(roles.everyone) // the @everyone role has the server's ID
        if (!guild) return console.error('recap: server not found')
        const count = await sendRecapDms(guild, recapStore)
        if (count.sent || count.closed || count.failed) log('dmSent', `Recap DMs: ${count.sent} sent, ${count.closed} with DMs closed, ${count.failed} failed`)
    }
    const safeRun = () => run().catch((err) => console.error('recap: DM check failed, trying again within the hour:', err))
    client.once(Events.ClientReady, () => {
        setTimeout(async () => {
            try {
                if (await history.outdated()) history.start(client)
            } catch (err) {
                log.warn('warnings', `recap: could not check the history import: ${err.message}`)
            }
            safeRun()
        }, 90_000) // let the startup work settle first
        setInterval(safeRun, HOUR)
    })
}
