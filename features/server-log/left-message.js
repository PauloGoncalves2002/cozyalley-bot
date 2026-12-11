const { EmbedBuilder, Events } = require('discord.js')
const { channels, logging } = require('../../config')
const { logError } = require('../../lib/utils')
const history = require('../../lib/history')

module.exports = (client) => {
    client.on(Events.GuildMemberRemove, async (member) => {
        history.recordMemberEvent(member.id, 'leave', member.user.tag) // for the timeline in the web panel
        const footer = { text: member.guild.name, iconURL: member.guild.iconURL() ?? undefined }

        // Public "bad news" channel
        const publicEmbed = new EmbedBuilder()
            .setTitle('A user has left CozyAlley')
            .setColor('#ff0000')
            .setTimestamp()
            .setFooter(footer)
            .setThumbnail(member.user.displayAvatarURL())
            .setDescription(member.user.tag)
        await member.guild.channels.cache.get(channels.badNews)?.send({ embeds: [publicEmbed] }).catch(logError(`left-message: couldn't post to #badNews for ${member.user.tag}`))

        // Joins & leaves log
        const logEmbed = new EmbedBuilder()
            .setTitle('A user has left CozyAlley')
            .setColor('#ff0000')
            .setTimestamp()
            .setFooter(footer)
            .setThumbnail(member.user.displayAvatarURL())
            .addFields({ name: member.user.tag, value: member.id })
        if (logging.channelJoinsLeaves) await member.guild.channels.cache.get(channels.joinsAndLeavesLog)?.send({ embeds: [logEmbed] }).catch(logError(`left-message: couldn't post to #joinsAndLeavesLog for ${member.user.tag}`))
    })
}
