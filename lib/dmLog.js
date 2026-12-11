const { channels, roles, logging } = require('../config')
const { backupChannel } = require('./transcripts')

// Every DM the bot sends (and every DM members send to the bot) is copied, in full, to a
// mods-only "📬│dm-log" channel, and DMs sent by the bot get a short line in the bot log channel.
// Logging never throws: a missing channel or a Discord error only goes to the console.

const DM_LOG = { name: '📬│dm-log', topic: 'Copy of the DMs the bot sends and receives' }
const MAX = 2000
const NO_PINGS = { allowedMentions: { parse: [] } }

const who = (user) => `<@${user.id}> (${user.tag ?? user.username ?? 'unknown user'}, ${user.id})`
const quote = (text) => (text ? text.split('\n').map((line) => `> ${line}`).join('\n') : '> (no text)')
const NOT_DELIVERED = { closed: 'DMs closed', 'server-dms-off': 'DMs from the server turned off' }
const clip = (text) => (text.length > MAX ? `${text.slice(0, MAX - 1)}…` : text)

/** The server: the @everyone role has its ID. */
const serverOf = (client) => client?.guilds?.cache?.get(roles.everyone) ?? null

/** The dm-log message: a header line and the DM quoted. */
function dmLogText({ user, direction, kind, by, status, content, attachments = [] }) {
    const header =
        direction === 'in'
            ? `📥 **${who(user)} → bot**`
            : `📤 **Bot → ${who(user)}**${kind ? ` · ${kind}` : ''}${by ? ` · sent by ${who(by)}` : ''}${NOT_DELIVERED[status] ? ` · ❌ not delivered (${NOT_DELIVERED[status]})` : ''}`
    return clip([header, quote(content), ...attachments].join('\n'))
}

/** The bot log line for a DM the bot sent. */
function botLogText({ user, kind, by, status }) {
    const what = kind ? `the ${kind} DM` : 'a DM'
    const byMod = by ? ` (by ${who(by)})` : ''
    return NOT_DELIVERED[status] ? `📪 Couldn't send ${what} to ${who(user)}${byMod}: ${NOT_DELIVERED[status]}` : `📬 Sent ${what} to ${who(user)}${byMod}`
}

/** Logs a DM (each part can be switched off in Configurações → Logs). `direction`: 'out' (sent by the bot) or 'in'. `status` (out): 'sent', 'closed' or 'server-dms-off'. `by`: the mod who sent it with !dm. */
async function logDm(guild, dm) {
    if (!guild) return
    const posts = []
    if (logging.archiveDms) {
        posts.push(backupChannel(guild, { ...DM_LOG, id: channels.dmLog }).then((channel) => channel.send({ content: dmLogText(dm), ...NO_PINGS })))
    }
    const botLog = dm.direction === 'out' && logging.channelBot && guild.channels.cache.get(channels.botLog)
    if (botLog) posts.push(botLog.send({ content: botLogText(dm), ...NO_PINGS }))
    for (const result of await Promise.allSettled(posts)) {
        if (result.status === 'rejected') console.error("DM log: couldn't post a DM to the log channels:", result.reason)
    }
}

module.exports = { logDm, dmLogText, botLogText, serverOf, DM_LOG }
