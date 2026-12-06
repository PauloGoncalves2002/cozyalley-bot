const { ChannelType, PermissionFlagsBits } = require('discord.js')
const { categories } = require('../../config')
const { archiveSurvey } = require('../../lib/survey-backup')
const { sleep } = require('../../lib/utils')

// Archived survey channels start with the member's ID and have the topic "completed"/"uncompleted".
// Since 2026 they are "<userId>-<yyyy-mm-dd>"; older versions of the bot used "<userId>-<Date()>",
// which Discord turned into e.g. "<userId>-sun-mar-07-2021-084827-gmt0000-coordinated-universal-time".
const ARCHIVE_NAME = /^(\d{17,20})-(.+)$/
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/** The archive date written in the channel name, or the channel's creation date if it can't be read. */
function archiveDate(rest, channel) {
    const iso = rest.match(/^(\d{4}-\d{2}-\d{2})$/)
    if (iso) return iso[1]
    const old = rest.match(/^[a-z]{3}-([a-z]{3})-(\d{2})-(\d{4})/)
    const month = old ? MONTHS.indexOf(old[1]) : -1
    if (month !== -1) return `${old[3]}-${String(month + 1).padStart(2, '0')}-${old[2]}`
    return channel.createdAt.toISOString().slice(0, 10)
}

module.exports = {
    archiveDate, // exported for tests
    description: 'Saves every channel in the old survey archive category as a text file in the survey backup channel, then deletes it',
    usage: '[confirm]',
    permissions: [PermissionFlagsBits.Administrator],
    run: async ({ message, args }) => {
        const inCategory = message.guild.channels.cache.filter((c) => c.parentId === categories.surveyArchive)
        const archived = inCategory
            .filter((c) => c.type === ChannelType.GuildText && ARCHIVE_NAME.test(c.name))
            .sort((a, b) => a.createdTimestamp - b.createdTimestamp)

        if (archived.size === 0) {
            const others = [...inCategory.values()].slice(0, 5).map((c) => `#${c.name}`)
            return message.reply(
                `There are no archived survey channels to back up in <#${categories.surveyArchive}> ` +
                    `(\`${inCategory.size}\` channels there${others.length ? `, e.g. ${others.join(', ')}` : ''}).`,
            )
        }
        if (args[0]?.toLowerCase() !== 'confirm') {
            return message.reply(
                `There are \`${archived.size}\` archived survey channels. Each one will be saved as a text file in the survey ` +
                    `backup channel and then **deleted**. Type \`${message.content.split(/\s+/)[0]} confirm\` to go ahead.`,
            )
        }

        const progress = await message.reply(`Backing up \`${archived.size}\` survey channels...`)
        let done = 0
        const failed = []
        for (const channel of archived.values()) {
            const [, userId, rest] = channel.name.match(ARCHIVE_NAME)
            const date = archiveDate(rest, channel)
            try {
                await archiveSurvey(channel, userId, channel.topic || 'unknown', date)
                done++
            } catch (err) {
                console.error(`backupsurveys: couldn't back up #${channel.name}:`, err)
                failed.push(`#${channel.name}: ${err.message}`)
            }
            if ((done + failed.length) % 10 === 0) await progress.edit(`Backing up... \`${done + failed.length}/${archived.size}\``).catch(() => {})
            await sleep(1000) // go easy on Discord's rate limits
        }

        const summary = `Done: \`${done}\` survey channels backed up and deleted.`
        const errors = failed.length ? `\n\`${failed.length}\` failed and were kept:\n${failed.join('\n')}`.slice(0, 1800) : ''
        return progress.edit(summary + errors).catch(() => message.channel.send(summary + errors))
    },
}
