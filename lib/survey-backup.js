const { channels, logging } = require('../config')
const { logError } = require('./utils')
const { backupChannel, fetchAllMessages, transcriptFile } = require('./transcripts')

// Finished welcome surveys are kept as text files in a backup channel instead of as channels,
// since a category holds at most 50 channels.

const BACKUP = { name: '📁│survey-backups', topic: 'Transcripts of finished welcome surveys' }

/**
 * Posts the survey channel's messages as a text file to the backup channel, then deletes the survey
 * channel. With survey archives switched off (Configurações → Logs) the channel is only deleted.
 */
async function archiveSurvey(channel, userId, status, date = new Date().toISOString().slice(0, 10)) {
    if (!logging.archiveSurveys) return channel.delete(`Welcome survey ${status} (survey archives are off)`)
    const messages = await fetchAllMessages(channel)
    // Survey channels start with the bot mentioning the member; else take the first member who wrote there
    userId ??= messages[0]?.mentions.users.first()?.id ?? messages.find((m) => !m.author.bot)?.author.id ?? null
    const user = userId ? await channel.client.users.fetch(userId).catch(logError(`Survey backup: couldn't fetch user ${userId}`, { ignoreGone: true })) : null
    const who = userId ? `<@${userId}> (${user?.tag ?? 'unknown user'}, ${userId})` : `unknown member (#${channel.name})`
    const backup = await backupChannel(channel.guild, { ...BACKUP, id: channels.surveyBackup })
    await backup.send({
        content: `Welcome survey of ${who} - **${status}** - ${date}`,
        files: [transcriptFile(messages, `${userId ?? channel.id}-${date}.txt`)],
        allowedMentions: { parse: [] },
    })
    await channel.delete(`Welcome survey ${status}, transcript saved in #${backup.name}`)
}

module.exports = { archiveSurvey }
