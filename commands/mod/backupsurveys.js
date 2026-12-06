const { ChannelType, OverwriteType, PermissionFlagsBits } = require('discord.js')
const { categories } = require('../../config')
const { archiveSurvey } = require('../../lib/survey-backup')
const { sleep } = require('../../lib/utils')

// Archived survey channels usually start with the member's ID and have the topic "completed"/"uncompleted".
// Since 2026 they are "<userId>-<yyyy-mm-dd>"; older versions of the bot used "<userId>-<Date()>",
// which Discord turned into e.g. "<userId>-sun-mar-07-2021-084827-gmt0000-coordinated-universal-time".
const ARCHIVE_NAME = /^(\d{17,20})-(.+)$/
const FINISHED = ['completed', 'uncompleted']
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/** The member a survey channel belonged to: the ID its name starts with, else the member with a permission overwrite. */
function surveyMember(channel) {
    const fromName = channel.name.match(ARCHIVE_NAME)?.[1]
    if (fromName) return fromName
    return channel.permissionOverwrites.cache.find((o) => o.type === OverwriteType.Member)?.id ?? null
}

/** The archive date written in the channel name, or the channel's creation date if it can't be read. */
function archiveDate(rest = '', channel) {
    const iso = rest.match(/^(\d{4}-\d{2}-\d{2})$/)
    if (iso) return iso[1]
    const old = rest.match(/^[a-z]{3}-([a-z]{3})-(\d{2})-(\d{4})/)
    const month = old ? MONTHS.indexOf(old[1]) : -1
    if (month !== -1) return `${old[3]}-${String(month + 1).padStart(2, '0')}-${old[2]}`
    return channel.createdAt.toISOString().slice(0, 10)
}

module.exports = {
    archiveDate, // exported for tests
    surveyMember,
    description: 'Saves every finished survey channel (archive category, or left in the survey category) as a text file in the survey backup channel, then deletes it',
    usage: '[confirm]',
    permissions: [PermissionFlagsBits.Administrator],
    run: async ({ message, args }) => {
        const archiveCategories = message.guild.channels.cache.filter(
            (c) => c.type === ChannelType.GuildCategory && (categories.surveyArchives.includes(c.id) || /survey archive/i.test(c.name)),
        )
        const inCategory = message.guild.channels.cache.filter((c) => archiveCategories.has(c.parentId))
        // Finished surveys that never made it out of the survey category (surveys in progress have a member ID as topic)
        const leftInSurvey = message.guild.channels.cache.filter(
            (c) => c.parentId === categories.survey && c.type === ChannelType.GuildText && FINISHED.includes(c.topic),
        )
        const archived = inCategory
            .filter((c) => c.type === ChannelType.GuildText)
            .concat(leftInSurvey)
            .sort((a, b) => a.createdTimestamp - b.createdTimestamp)
        const skipped = inCategory.filter((c) => !archived.has(c.id)).map((c) => `#${c.name}`)
        const skippedNote = skipped.length ? `\n\`${skipped.length}\` channels that aren't text channels will be left alone: ${skipped.join(', ')}` : ''

        if (archived.size === 0) {
            return message.reply(`There are no finished survey channels to back up.${skippedNote}`.slice(0, 2000))
        }
        if (args[0]?.toLowerCase() !== 'confirm') {
            const noMember = archived.filter((c) => !surveyMember(c)).size
            const noMemberNote = noMember
                ? `\n\`${noMember}\` of them don't say which member they belong to in their name; the member will be taken from their first message.`
                : ''
            return message.reply(
                (`There are \`${archived.size}\` finished survey channels (\`${archived.size - leftInSurvey.size}\` in ` +
                    `${archiveCategories.map((c) => `<#${c.id}>`).join(', ') || 'no archive category'}, ` +
                    `\`${leftInSurvey.size}\` left in <#${categories.survey}>). Each one will be saved as a text file in the survey ` +
                    `backup channel and then **deleted**. Type \`${message.content.split(/\s+/)[0]} confirm\` to go ahead.` +
                    noMemberNote +
                    skippedNote).slice(0, 2000),
            )
        }

        const progress = await message.reply(`Backing up \`${archived.size}\` survey channels...`)
        let done = 0
        const failed = []
        for (const channel of archived.values()) {
            const userId = surveyMember(channel)
            const date = archiveDate(channel.name.match(ARCHIVE_NAME)?.[2], channel)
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

        const summary = `Done: \`${done}\` survey channels backed up and deleted.${skippedNote}`
        const errors = failed.length ? `\n\`${failed.length}\` failed and were kept:\n${failed.join('\n')}`.slice(0, 1800) : ''
        return progress.edit(summary + errors).catch(() => message.channel.send(summary + errors))
    },
}
