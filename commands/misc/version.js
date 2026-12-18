const { EmbedBuilder } = require('discord.js')
const { color } = require('../../config')
const { version, latestRelease } = require('../../lib/version')

const commitLink = (sha) => `[\`${sha.slice(0, 7)}\`](https://github.com/${version.repo}/commit/${sha})`

module.exports = {
    description: 'Shows the version of the bot and whether it is up to date',
    aliases: ['v', 'versao'],
    run: async ({ message }) => {
        const status = await latestRelease()
        let upToDate
        if (!status) upToDate = "Couldn't check GitHub right now."
        else if (status.upToDate) upToDate = '✅ Up to date with the latest release.'
        else
            upToDate =
                `⚠️ Version [v${status.latest}](${status.url}) is out. ` +
                'The new image may still be building, or the container hasn\'t been updated yet.'

        const embed = new EmbedBuilder()
            .setColor(color)
            .setTitle(`CozyAlley Bot v${version.number}`)
            .addFields(
                { name: 'Commit:', value: version.commit ? commitLink(version.commit) : 'unknown', inline: true },
                {
                    name: 'Commit date:',
                    value: version.date ? `<t:${Math.floor(version.date.getTime() / 1000)}:f>` : 'unknown',
                    inline: true,
                },
                { name: 'Running since:', value: `<t:${Math.floor((Date.now() - process.uptime() * 1000) / 1000)}:R>`, inline: true },
                { name: 'Status:', value: upToDate },
            )
        return message.channel.send({ embeds: [embed] })
    },
}
