module.exports = (client, instance) => {

    const { MessageEmbed } = require("discord.js");

    client.on("guildMemberRemove", (member) => {

        const channel = member.guild.channels.cache.find(c => c.name === "👎│bad-guys")

        const exitEmbed = new MessageEmbed()
            .setTitle(`A user has left CozyAlley`)
            .addField(`Who?`, member.user.tag, true)
            .setColor('#ff0000')
            .setThumbnail(member.user.avatarURL())
        channel.send(exitEmbed);
    })
}