const { MessageEmbed } = require("discord.js");
const userSchema = require('../../models/user-schema.js')
const { getInviter } = require('../../functions.js')

module.exports = (client) => {

    client.on("guildMemberAdd", async (member) => {

        const channel = member.guild.channels.cache.get('782340549268209676')

        let userDB = await userSchema.findOne({
            discordId: member.user.id
            })
        
        let inviter = await getInviter(client, member)

        const joinEmbed = new MessageEmbed()
            .setTitle(userDB ? `A user has returned to CozyAlley` : `A user has joined CozyAlley`)
            .setTimestamp()
            .setFooter(member.guild.name, member.guild.iconURL)
            .addField(member.user.tag, userDB ? `In CozyAlley since ${userDB.firstJoin}` :  `Invited by ${inviter.user.tag}`, true)
            .setColor('#00ff00')
            .setThumbnail(member.user.avatarURL())

        channel.send(joinEmbed);
    })
}

//to do
//send inviter to invite log