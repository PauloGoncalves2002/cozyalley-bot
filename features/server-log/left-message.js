const { MessageEmbed } = require("discord.js");

module.exports = (client) => {

    client.on("guildMemberRemove", (member) => {

        const channel = member.guild.channels.cache.find(c => c.name === "👎│bad-guys")

        const exitEmbed = new MessageEmbed()
            .setTitle(`A user has left CozyAlley`)
            .setTimestamp()
            .setFooter(member.guild.name, member.guild.iconURL)
            .addField(member.user.tag, member.user.id, true)
            .setColor('#ff0000')
            .setThumbnail(member.user.avatarURL())

        channel.send(exitEmbed);
    })
}