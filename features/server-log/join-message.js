const { MessageEmbed } = require("discord.js");
const userSchema = require('../../models/user-schema.js')
//const { getInviter } = require('../getInviter.js')

module.exports = (client) => {

    client.on("guildMemberAdd", async (member) => {

        //good news
        const channel = member.guild.channels.cache.get('782340549268209676')

        let userDB = await userSchema.findOne({
            discordId: member.user.id
            })

        let inviter = 'error'//await getInviter(member)
        inviter = client.users.cache.get(inviter)
        
        const joinEmbed = new MessageEmbed()
            .setTitle(userDB ? `A user has returned to CozyAlley` : `A user has joined CozyAlley`)
            .setTimestamp()
            .setFooter(member.guild.name, member.guild.iconURL)
            .addField(member.user.tag, userDB ? `In CozyAlley since ${new Date(userDB.firstJoin).toLocaleDateString("en-GB")}` :  `Invited by ${inviter ? inviter.tag : "error"}`, true)
            .setColor('#00ff00')
            .setThumbnail(member.user.avatarURL())

        channel.send(joinEmbed);

        //joins and leaves log
        const channel2 = member.guild.channels.cache.get('795687642645790740')

        const joinEmbed2 = new MessageEmbed()
            .setTitle(userDB ? `A user has returned to CozyAlley` : `A user has joined CozyAlley`)
            .setTimestamp()
            .setFooter(member.guild.name, member.guild.iconURL)
            .addField(member.user.tag, member.user.id)
            .addField(`Invited by ${inviter ? inviter.tag : 'error'}`, inviter ? inviter.id : 'error')
            .setColor('#00ff00')
            .setThumbnail(member.user.avatarURL())

        channel2.send(joinEmbed2);
    })
}