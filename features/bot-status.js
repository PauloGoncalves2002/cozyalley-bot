const { ActivityType, Events } = require('discord.js')
const { isDev, prefix } = require('../config')

module.exports = (client) => {
    client.once(Events.ClientReady, () => {
        client.user.setPresence(
            isDev
                ? { status: 'idle', activities: [{ name: `DEV mode (${prefix}help)`, type: ActivityType.Playing }] }
                : { status: 'online', activities: [{ name: 'cozyalley.net', type: ActivityType.Watching }] },
        )
    })
}
