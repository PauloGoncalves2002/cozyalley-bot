const { Events } = require('discord.js')
const settings = require('../lib/settings')
const { applyPresence } = require('../lib/presence')

// The bot's status and activity in Discord (config.presence). Changed in the web panel
// (Configurações → Geral) or with !status, without a restart.

module.exports = (client) => {
    client.once(Events.ClientReady, () => applyPresence(client))
    // Discord drops the presence when the connection is resumed from scratch
    client.on(Events.ShardReady, () => applyPresence(client))
    settings.events.on('change', (section) => {
        if (section === 'presence') applyPresence(client)
    })
}
