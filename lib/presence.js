const { ActivityType } = require('discord.js')
const config = require('../config')

// The bot's status in Discord, from config.presence (edited in the web panel and with !status).

const ACTIVITY_TYPES = {
    playing: ActivityType.Playing,
    watching: ActivityType.Watching,
    listening: ActivityType.Listening,
    competing: ActivityType.Competing,
    custom: ActivityType.Custom,
}

/** What client.user.setPresence takes for `presence` ({ status, activity, text }). */
function presenceData({ status = 'online', activity = 'none', text = '' } = config.presence) {
    const type = ACTIVITY_TYPES[activity]
    if (type === undefined || !text.trim()) return { status, activities: [] }
    // A custom status shows only its text, which Discord reads from `state`
    return { status, activities: [type === ActivityType.Custom ? { name: 'Custom Status', type, state: text } : { name: text, type }] }
}

/** Sets the bot's presence from config.presence. */
function applyPresence(client) {
    if (client?.user) client.user.setPresence(presenceData())
}

module.exports = { presenceData, applyPresence, ACTIVITY_TYPES }
