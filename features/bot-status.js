const { ActivityType, Events } = require('discord.js')

module.exports = (client) => {
    client.once(Events.ClientReady, () => {
        client.user.setPresence({ status: 'online', activities: [{ name: 'cozyalley.net', type: ActivityType.Watching }] })
    })
}
