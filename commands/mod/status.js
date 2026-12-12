const { PermissionFlagsBits } = require('discord.js')
const config = require('../../config')
const settings = require('../../lib/settings')
const { replyTemp } = require('../../lib/utils')
const log = require('../../lib/logRoutes')

// !status                                   shows the bot's status
// !status <online|idle|dnd|invisible>       changes only the status
// !status <status> <activity> <text>        e.g. !status online watching cozyalley.net
// !status <activity> <text>                 keeps the status
// !status reset                             back to the value in config.js
// Saved like the web panel's "Status do bot" (Configurações → Geral), and applied at once.

const { PRESENCE_STATUSES: STATUSES, PRESENCE_ACTIVITIES: ACTIVITIES } = settings
const describe = ({ status, activity, text }) => `**${status}**${activity === 'none' || !text ? '' : ` · ${activity} **${text}**`}`

module.exports = {
    description: "Shows or changes the bot's status and activity",
    usage: '[online|idle|dnd|invisible] [playing|watching|listening|competing|custom|none] [text] | reset',
    slash: {
        ephemeral: true,
        options: [
            { type: 'string', name: 'status', description: 'Online, idle, do not disturb or invisible', choices: STATUSES },
            { type: 'string', name: 'activity', description: 'What the bot is doing (custom = only the text)', choices: ACTIVITIES },
            { type: 'string', name: 'text', description: 'The activity text, e.g. cozyalley.net' },
        ],
    },
    permissions: [PermissionFlagsBits.Administrator],
    run: async ({ message, args }) => {
        if (!args.length) return message.reply(`Status: ${describe(config.presence)}`)
        if (args[0].toLowerCase() === 'reset') {
            await settings.reset('presence')
            return message.reply(`Status back to the default: ${describe(config.presence)}`)
        }

        const next = { ...config.presence }
        const words = [...args]
        if (STATUSES.includes(words[0]?.toLowerCase())) next.status = words.shift().toLowerCase()
        if (ACTIVITIES.includes(words[0]?.toLowerCase())) {
            next.activity = words.shift().toLowerCase()
            next.text = words.join(' ')
            if (next.activity === 'none') next.text = ''
        } else if (words.length) {
            return replyTemp(message, `Use \`${config.prefix}status [${STATUSES.join('|')}] [${ACTIVITIES.join('|')}] [text]\`.`)
        }
        try {
            await settings.set('presence', next)
        } catch (err) {
            return replyTemp(message, `❌ ${err.message}`)
        }
        log('webSettings', `Status: ${message.author.tag} set the bot's status to ${next.status}${next.activity === 'none' ? '' : `, ${next.activity} "${next.text}"`}`)
        return message.reply(`✅ Status: ${describe(next)}`)
    },
}
