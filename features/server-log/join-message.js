const { EmbedBuilder, Events } = require('discord.js')
const User = require('../../models/user-schema')
const { channels, logging } = require('../../config')
const { logError } = require('../../lib/utils')
const history = require('../../lib/history')

module.exports = (client) => {
    client.on(Events.GuildMemberAdd, async (member) => {
        // If the database can't be read, the news still goes out (as a join)
        const userDb = await User.findOne({ discordId: member.id }).catch(logError(`join-message: couldn't read ${member.user.tag} from the database`))
        history.recordMemberEvent(member.id, userDb ? 'return' : 'join', member.user.tag) // for the timeline in the web panel
        const title = userDb ? 'A user has returned to CozyAlley' : 'A user has joined CozyAlley'
        const footer = { text: member.guild.name, iconURL: member.guild.iconURL() ?? undefined }

        // Public "good news" channel
        const publicEmbed = new EmbedBuilder()
            .setTitle(title)
            .setColor('#00ff00')
            .setTimestamp()
            .setFooter(footer)
            .setThumbnail(member.user.displayAvatarURL())
            .addFields({
                name: member.user.tag,
                value: userDb?.firstJoin
                    ? `In CozyAlley since ${new Date(userDb.firstJoin).toLocaleDateString('en-GB')}`
                    : 'Welcome!',
            })
        await member.guild.channels.cache.get(channels.goodNews)?.send({ embeds: [publicEmbed] }).catch(logError(`join-message: couldn't post to #goodNews for ${member.user.tag}`))

        // Joins & leaves log
        const logEmbed = new EmbedBuilder()
            .setTitle(title)
            .setColor('#00ff00')
            .setTimestamp()
            .setFooter(footer)
            .setThumbnail(member.user.displayAvatarURL())
            .addFields({ name: member.user.tag, value: member.id })
        if (logging.channelJoinsLeaves) await member.guild.channels.cache.get(channels.joinsAndLeavesLog)?.send({ embeds: [logEmbed] }).catch(logError(`join-message: couldn't post to #joinsAndLeavesLog for ${member.user.tag}`))
    })
}
