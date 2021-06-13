//log when someone creates an invite 
module.exports = (client, instance) => {
    client.on('inviteCreate', (invite) => {

        const { MessageEmbed } = require("discord.js");
        const channel = invite.guild.channels.cache.get('782340550141280314')

        const embed = new MessageEmbed()
            .addField("Who:", `${invite.inviter.username}${invite.inviter.discriminator} (${invite.inviter.id})`)
            .addField("InviteCode:", invite.code)
            .addField("When:", Date())
            .addField("Where:", invite.channel.name)
        channel.send(embed);

    });
}