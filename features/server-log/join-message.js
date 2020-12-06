module.exports = (client, instance) => {

    const { MessageEmbed } = require("discord.js");

    client.on("guildMemberAdd", (member) => {

        console.log(member)
        const channel = member.guild.channels.cache.find(c => c.name === "👍│good-guys")

        const joinEmbed = new MessageEmbed()
            .setTitle(`A user has joined CozyAlley`)
            .addField(`Who?`, member.user.tag, true)
            .setColor('#00ff00')
            .setThumbnail(member.user.avatarURL())
        channel.send(joinEmbed);
    })
}