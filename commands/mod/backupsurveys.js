const { ChannelType, PermissionFlagsBits } = require('discord.js')
const { categories } = require('../../config')
const { archiveSurvey } = require('../../lib/survey-backup')
const { sleep } = require('../../lib/utils')

// Old archived survey channels are named "<userId>-<yyyy-mm-dd>" with the topic "completed"/"uncompleted".
const ARCHIVE_NAME = /^(\d{17,20})-(\d{4}-\d{2}-\d{2})$/

module.exports = {
    description: 'Saves every channel in the old survey archive category as a text file in the survey backup channel, then deletes it',
    usage: '[confirm]',
    permissions: [PermissionFlagsBits.Administrator],
    run: async ({ message, args }) => {
        const archived = message.guild.channels.cache
            .filter((c) => c.parentId === categories.surveyArchive && c.type === ChannelType.GuildText && ARCHIVE_NAME.test(c.name))
            .sort((a, b) => a.createdTimestamp - b.createdTimestamp)

        if (archived.size === 0) return message.reply('There are no archived survey channels to back up.')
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
            const [, userId, date] = channel.name.match(ARCHIVE_NAME)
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
