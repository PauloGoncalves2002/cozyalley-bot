const { MessageEmbed } = require("discord.js");
const { stripIndents } = require("common-tags");
const { getMember, getAge, formatDate, getXp, numberWithSpaces, millisToMinutes } = require("../../functions.js");
//const { getCallTime, getMsgCount, getUserInfo, getRank, getWarn } = require("../../database.js");
//const msToHms = require('ms-to-hms')

const userXpSchema = require('../../models/userXp-schema.js')
const userSchema = require('../../models/user-schema')
const awardSchema = require('../../models/award-schema.js')
const warnSchema = require('../../models/warn-schema')

module.exports = {
    category: 'Misc',
    description: 'Shows information about the user',
    aliases: ['sobre'],
    callback: async (message, args, text, client) => {
        
        //get member
        const member = getMember(message, args.join(" "));

        //if member.bot return
        if (member.user.bot) return message.reply(" you can't do that with bots ...")

////////////////////////////////////////////////////////////////////////////////////////////////////////////// database

        //get userDB
        let userDb = await userSchema.findOne({
            discordId: member.id
        })
        
        //if !userDB return
        if (!userDb) return console.log ('ERROR on getMessageXp - userDb does not exist')
        
        //get userXp
        let userXp = await userXpSchema.findOne({
            discordId: member.id
        })
        
        // if !userXp create one
        if (!userXp) {
            const user = {
                discordId: member.id
            }
        
            await new userXpSchema(user).save()

            userXp = await userXpSchema.findOne({
                discordId: member.id
            })
        }

////////////////////////////////////////////////////////////////////////////////////////////////////////////// vars

        //gender set
        switch (userDb.gender) {
            case 'm':
                var userGender = "Male"
                break;
            case 'f':
                var userGender = "Female"
                break;
            default:
                var userGender = "undefined"
        }

        //age set
        if (userDb.birthday) {
            var userbirthday = userDb.birthday
            var userAge = getAge(userbirthday)
        }

////////////////////////////////////////////////////////////////////////////////////////////////////////////// embed


        const embed1 = new MessageEmbed()
            .setColor(member.displayHexColor === '#000000' ? '#ffffff' : member.displayHexColor)
            .setTitle(member.displayName)
            .setThumbnail(member.user.avatarURL())
            .addField(`Gender:`, userGender, true)
            .addField(`Age:`, `${userAge} (${new Date(userbirthday).toLocaleDateString("en-GB")})`, true)
            .addField(`Localization:`, userDb.local, true)
            .addField(`Linktr.ee:`, userDb.linktree ? `[${userDb.linktree}](https://linktr.ee/${userDb.linktree})` : "undefined", true)
            .addField(`Member since:`, new Date(userDb.firstJoin).toLocaleDateString("en-GB"), true)
            .addField(userDb.accFrom ? 'Account from:' : 'Invited by:', userDb.accFrom ? client.users.cache.get(userDb.accFrom).tag : (userDb.invitedById ? client.users.cache.get(userDb.invitedById).tag : "My self"), true)
            .addField(`About me:`, userDb.description, false)
/*
        const embed2 = new MessageEmbed()
            .setColor(member.displayHexColor === '#000000' ? '#ffffff' : member.displayHexColor)
            .addField('Informações sobre o usuario (GamerTuga):', stripIndents `
        **> Rank:** ${userRank}
        **> Apelido:** ${member.displayName}
        **> Entrou em:** ${formatDate(member.joinedAt)}`, true)
            .addField('Informações sobre o usuario (Discord):', stripIndents `
        **> ID:** ${member.user.id}
        **> Tag:** ${member.user.tag}
        **> Criado em:** ${formatDate(member.user.createdAt)}`, true)

        const embed3 = new MessageEmbed()
            .setColor(member.displayHexColor === '#000000' ? '#ffffff' : member.displayHexColor)
            .setTitle("Statisticas")
            .addField('Numero de mensagens:', stripIndents `
        **> Geral:** ${userMsgCount.geral} (${numberWithSpaces(userMsgCount.geral * 10)} xp)
        **> Chat do bot:** ${userMsgCount.chatBot} (${numberWithSpaces(userMsgCount.chatBot * 10 * 0.5)} xp)
        **> Quem quer jogar:** ${userMsgCount.qqj} (${numberWithSpaces(userMsgCount.qqj * 10 * 2)} xp)
        **> Chat dos mudos:** ${userMsgCount.chatMudos} (${numberWithSpaces(userMsgCount.chatMudos * 10 * 0.5)} xp)
        **> Outros:** ${userMsgCount.others} (${numberWithSpaces(userMsgCount.others * 10 * 0.1)} xp)
        **> Total:** ${userMsgCount.geral + userMsgCount.chatBot + userMsgCount.qqj + userMsgCount.chatMudos + userMsgCount.others} (${numberWithSpaces(userXp[1])} xp)`, true)
            .addField('Tempo em chamada:', stripIndents `
        **> Sala 1:** ${msToHms(userCallTime.s1)} (${numberWithSpaces(millisToMinutes(userCallTime.s1) * 5)} xp)
        **> Sala 2:** ${msToHms(userCallTime.s2)} (${numberWithSpaces(millisToMinutes(userCallTime.s2) * 5)} xp)
        **> Sala 3:** ${msToHms(userCallTime.s3)} (${numberWithSpaces(millisToMinutes(userCallTime.s3) * 5)} xp)
        **> Sala 4:** ${msToHms(userCallTime.s4)} (${numberWithSpaces(millisToMinutes(userCallTime.s4) * 5)} xp)
        **> Sala 5:** ${msToHms(userCallTime.s5)} (${numberWithSpaces(millisToMinutes(userCallTime.s5) * 5)} xp)
        **> Radio:** ${msToHms(userCallTime.radio)} (${numberWithSpaces(millisToMinutes(userCallTime.radio) * 5 * 0.1)} xp)
        **> Afk:** ${msToHms(userCallTime.afk)}  (${numberWithSpaces(Math.floor(millisToMinutes(userCallTime.afk) * 5 * 0.01))} xp)
        **> Total:** ${msToHms(userCallTime.s1 + userCallTime.s2 + userCallTime.s3 + userCallTime.s4 + userCallTime.s5 + userCallTime.radio + userCallTime.others)} (${numberWithSpaces(userXp[0])} xp)`, true)
*/
        await message.channel.send(embed1)
        //await message.channel.send(embed2)
        //await message.channel.send(embed3)
    
    }
}