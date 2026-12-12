const { roles } = require('../config')
const log = require('./logRoutes')

// Every DM the bot sends or receives is logged once, where Configurações → Logs e arquivos says:
// a short line for "DMs enviadas" / "DMs que não chegaram" / "DMs recebidas" (console and/or
// channels), and the whole DM in the "DMs (conversa completa)" archive, by default a mods-only
// "📬│dm-log" channel. Logging never throws: a missing channel or a Discord error only goes to the console.

const DM_LOG = log.AUTO['auto:dm-log']
const MAX = 2000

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

/** The short line for a DM: with mentions for Discord, with tags for the console. */
function botLogText({ user, direction, kind, by, status, content }, forConsole = false) {
    const name = (u) => (forConsole ? `${u.tag ?? u.username ?? 'unknown user'} (${u.id})` : who(u))
    if (direction === 'in') return `📥 DM from ${name(user)}: ${(content ?? '').replace(/\s*\n\s*/g, ' ⏎ ').slice(0, 200)}`
    const what = kind ? `the ${kind} DM` : 'a DM'
    const byMod = by ? ` (by ${name(by)})` : ''
    return NOT_DELIVERED[status] ? `📪 Couldn't send ${what} to ${name(user)}${byMod}: ${NOT_DELIVERED[status]}` : `📬 Sent ${what} to ${name(user)}${byMod}`
}

/** The log type of a DM. */
const dmType = (dm) => (dm.direction === 'in' ? 'dmReceived' : NOT_DELIVERED[dm.status] ? 'dmFailed' : 'dmSent')

/** Logs a DM. `direction`: 'out' (sent by the bot) or 'in'. `status` (out): 'sent', 'closed' or 'server-dms-off'. `by`: the mod who sent it with !dm. */
async function logDm(guild, dm) {
    const type = dmType(dm)
    log.console(type, botLogText(dm, true), type === 'dmFailed' ? 'warn' : 'info')
    if (!guild) return
    await Promise.all([log.post(type, botLogText(dm), guild), log.post('archiveDms', dmLogText(dm), guild)])
}

module.exports = { logDm, dmLogText, botLogText, dmType, serverOf, DM_LOG }
