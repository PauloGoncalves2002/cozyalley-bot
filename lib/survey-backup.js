const { logError } = require('./utils')
const log = require('./logRoutes')
const { fetchAllMessages, transcriptFile } = require('./transcripts')

// Finished welcome surveys are kept as text files in a backup channel instead of as channels,
// since a category holds at most 50 channels. Which channels is set in Configurações → Logs e
// arquivos (by default a mods-only "📁│survey-backups" channel).

/**
 * Posts the survey channel's messages as a text file to the backup channel, then deletes the survey
 * channel. With no channel for survey archives (Configurações → Logs e arquivos) the channel is only deleted.
 */
async function archiveSurvey(channel, userId, status, date = new Date().toISOString().slice(0, 10)) {
    if (!log.hasChannels('archiveSurveys')) return channel.delete(`Welcome survey ${status} (survey archives are off)`)
    const messages = await fetchAllMessages(channel)
    // Survey channels start with the bot mentioning the member; else take the first member who wrote there
    userId ??= messages[0]?.mentions.users.first()?.id ?? messages.find((m) => !m.author.bot)?.author.id ?? null
    const user = userId ? await channel.client.users.fetch(userId).catch(logError(`Survey backup: couldn't fetch user ${userId}`, { ignoreGone: true })) : null
    const who = userId ? `<@${userId}> (${user?.tag ?? 'unknown user'}, ${userId})` : `unknown member (#${channel.name})`
    const saved = await log.post('archiveSurveys', {
        content: `Welcome survey of ${who} - **${status}** - ${date}`,
        files: [transcriptFile(messages, `${userId ?? channel.id}-${date}.txt`)],
    }, channel.guild)
    // Not saved anywhere: keep the channel, so nothing is lost
    if (!saved.length) throw new Error(`couldn't save the survey of ${who} in any archive channel, so the channel was kept`)
    await channel.delete(`Welcome survey ${status}, transcript saved as a text file`)
}

module.exports = { archiveSurvey }
