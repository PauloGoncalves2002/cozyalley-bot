const { MessageEmbed } = require("discord.js");

module.exports = (client) => {

    client.on("guildMemberRemove", (member) => {

        //bad news
        const channel = member.guild.channels.cache.get('782340549268209677')

        const exitEmbed = new MessageEmbed()
            .setTitle(`A user has left CozyAlley`)
            .setTimestamp()
            .setFooter(member.guild.name, member.guild.iconURL)
            .setDescription(member.user.tag)
            .setColor('#ff0000')
            .setThumbnail(member.user.avatarURL())

        channel.send(exitEmbed);

        //joins and leaves log
        const channel2 = member.guild.channels.cache.get('795687642645790740')

        const exitEmbed2 = new MessageEmbed()
            .setTitle(`A user has left CozyAlley`)
            .setTimestamp()
            .setFooter(member.guild.name, member.guild.iconURL)
            .addField(member.user.tag, member.user.id, true)
            .setColor('#ff0000')
            .setThumbnail(member.user.avatarURL())

        channel2.send(exitEmbed2);

    })
}