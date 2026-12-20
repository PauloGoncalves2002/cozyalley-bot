const { EmbedBuilder } = require('discord.js')
const { color } = require('../../config')
const { version, latestRelease } = require('../../lib/version')

const commitLink = (sha) => `[\`${sha.slice(0, 7)}\`](https://github.com/${version.repo}/commit/${sha})`

module.exports = {
    description: 'Shows the version of the bot and whether it is up to date',
    aliases: ['v', 'versao'],
    texts: {
        noCheck: "Couldn't check GitHub right now.",
        upToDate: '✅ Up to date with the latest release.',
        outdated: "⚠️ Version [v{version}]({url}) is out. The new image may still be building, or the container hasn't been updated yet.",
        commit: 'Commit:',
        commitDate: 'Commit date:',
        since: 'Running since:',
        status: 'Status:',
        unknown: 'unknown',
    },
    run: async ({ message, t }) => {
        const status = await latestRelease()
        let upToDate
        if (!status) upToDate = t('noCheck')
        else if (status.upToDate) upToDate = t('upToDate')
        else upToDate = t('outdated', { version: status.latest, url: status.url })

        const embed = new EmbedBuilder()
            .setColor(color)
            .setTitle(`CozyAlley Bot v${version.number}`)
            .addFields(
                { name: t('commit'), value: version.commit ? commitLink(version.commit) : t('unknown'), inline: true },
                {
                    name: t('commitDate'),
                    value: version.date ? `<t:${Math.floor(version.date.getTime() / 1000)}:f>` : t('unknown'),
                    inline: true,
                },
                { name: t('since'), value: `<t:${Math.floor((Date.now() - process.uptime() * 1000) / 1000)}:R>`, inline: true },
                { name: t('status'), value: upToDate },
            )
        return message.channel.send({ embeds: [embed] })
    },
}
