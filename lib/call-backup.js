const log = require('./logRoutes')
const { fetchAllMessages, transcriptFile } = require('./transcripts')

// A dynamic call's text chat is deleted with the call. Before that, its messages are saved as a
// text file in the archive channels set in Configurações → Logs e arquivos (by default a mods-only
// "📁│call-backups" channel), like finished welcome surveys.

const MAX_NAMES = 20 // members named in the message (Discord caps a message at 2000 characters)

/**
 * Posts the call chat's messages as a text file to the archive channels. Returns the first archive
 * message, or null when the chat had no messages or call archives are off (nothing is posted then).
 * `callName` is the voice channel's name, when it is still known.
 */
async function archiveCallChat(chat, callName = null, date = new Date().toISOString().slice(0, 10)) {
    if (!log.hasChannels('archiveCalls')) return null
    const messages = await fetchAllMessages(chat)
    if (!messages.length) return null
    const people = [...new Map(messages.filter((m) => !m.author.bot).map((m) => [m.author.id, m.author])).values()]
    const shown = people.slice(0, MAX_NAMES).map((u) => `<@${u.id}> (${u.tag})`)
    if (people.length > MAX_NAMES) shown.push(`+${people.length - MAX_NAMES} more`)
    const who = shown.length ? shown.join(', ') : 'only bots'
    const saved = await log.post('archiveCalls', {
        content: `Chat of **${callName ?? chat.name}** - ${date} - ${messages.length} message(s) by ${who}`,
        files: [transcriptFile(messages, `call-${chat.topic ?? chat.id}-${date}.txt`)],
    }, chat.guild)
    if (!saved.length) throw new Error(`couldn't save the chat of ${callName ?? chat.name} in any archive channel`)
    return saved[0]
}

// Unknown Channel: already deleted (by hand or by a racing event)
const UNKNOWN_CHANNEL = 10003

/**
 * Saves the call chat's messages to the backup channel, then deletes the chat. If saving fails the
 * chat is kept, so nothing is lost: the dynamic calls startup check tries again, since its call is
 * gone by then.
 */
async function archiveAndDeleteChat(chat, callName = null) {
    if (!chat) return
    try {
        await archiveCallChat(chat, callName)
        await chat.delete(`Call ${callName ?? chat.name} ended, chat saved as a text file`)
    } catch (err) {
        if (err.code === UNKNOWN_CHANNEL) return
        console.error(`dynamic-calls: couldn't save the chat of ${callName ?? chat.name}, so it was kept:`, err)
    }
}

module.exports = { archiveCallChat, archiveAndDeleteChat }
