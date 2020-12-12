const { MessageEmbed } = require("discord.js");

module.exports = (client) => {

    client.on("guildMemberAdd", (member) => {

        const channel = member.guild.channels.cache.find(c => c.name === "👍│good-guys")

        const joinEmbed = new MessageEmbed()
            .setTitle(`A user has joined CozyAlley`)
            .setTimestamp()
            .setFooter(member.guild.name, member.guild.iconURL)
            .addField(member.user.tag, member.user.id, true)
            .setColor('#00ff00')
            .setThumbnail(member.user.avatarURL())

        channel.send(joinEmbed);
    })
}