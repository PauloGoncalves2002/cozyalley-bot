const { MessageEmbed } = require("discord.js");
const { stripIndents } = require("common-tags");
const { getMember, getAge, numberWithSpaces, msToTime, getXp } = require("../../functions.js");

const userXpSchema = require('../../models/userXp-schema.js')
const userSchema = require('../../models/user-schema')
const awardSchema = require('../../models/award-schema.js')
const warnSchema = require('../../models/warn-schema')

module.exports = {
    category: 'Misc',
    description: 'Shows information about the user',
    aliases: ['sobre'],
    callback: async ({message, args, text, client}) => {
        
        //get member
        const member = getMember(message, args[0]);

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

        //get xp
        const { totalXp, chatXp, callXp, awardsXp, warnsXp, affiliateXp, dailyXp, otherAccsXp } = await getXp(member.id, userSchema, userXpSchema, awardSchema, warnSchema)

        function toN(n) {
            if (n == undefined) n = 0
            return n
        }

        let totalChatN = toN(userXp.mainChatN) + toN(userXp.botChatN) + toN(userXp.findAGroupN) + toN(userXp.callChatN) + toN(userXp.othersN) + toN(userXp.funnyN) + toN(userXp.musicN) + toN(userXp.gamesN) + toN(userXp.techN) + toN(userXp.promotionN) + toN(userXp.animeN) + toN(userXp.moviesN) + toN(userXp.sportsN) + toN(userXp.politicsN)
        
////////////////////////////////////////////////////////////////////////////////////////////////////////////// embed

        const embed1 = new MessageEmbed()
            .setColor(member.displayHexColor === '#000000' ? '#ffffff' : member.displayHexColor)
            .setTitle(`${member.displayName} - Info`)
            .setThumbnail(member.user.avatarURL())
            .addField(`Gender:`, userGender, true)
            .addField(`Age:`, `${userAge} (${new Date(userbirthday).toLocaleDateString("en-GB")})`, true)
            .addField(`Localization:`, userDb.local, true)
            .addField(`Linktr.ee:`, userDb.linktree ? `[${userDb.linktree}](https://linktr.ee/${userDb.linktree})` : "undefined", true)
            .addField(`Member since:`, new Date(userDb.firstJoin).toLocaleDateString("en-GB"), true)
            //.addField(userDb.accFrom ? 'Account from:' : 'Invited by:', userDb.accFrom ? client.users.cache.get(userDb.accFrom).tag : (userDb.invitedById ? client.users.cache.get(userDb.invitedById).tag : "My self"), true)
            .addField(`About me:`, userDb.description, false)

        const embed2 = new MessageEmbed()
            .setColor(member.displayHexColor === '#000000' ? '#ffffff' : member.displayHexColor)
            .setTitle(`${member.displayName} - Stats`)
            .addField('Main chats:', stripIndents `
        **> Casual-chat:** ${numberWithSpaces(userXp.mainChatN ? userXp.mainChatN : 0)} (${numberWithSpaces(userXp.mainChatXp ? Math.round(userXp.mainChatXp) : 0)} xp)
        **> Bots-chat:** ${numberWithSpaces(userXp.botChatN ? userXp.botChatN : 0)} (${numberWithSpaces(userXp.botChatXp ? Math.round(userXp.botChatXp) : 0)} xp)
        **> Find-a-group:** ${numberWithSpaces(userXp.findAGroupN ? userXp.findAGroupN : 0)} (${numberWithSpaces(userXp.findAGroupXp ? Math.round(userXp.findAGroupXp) : 0)} xp)
        **> Call-chat:** ${numberWithSpaces(userXp.callChatN ? userXp.callChatN : 0)} (${numberWithSpaces(userXp.callChatXp ? Math.round(userXp.callChatXp) : 0)} xp)
        **> Others:** ${numberWithSpaces(userXp.othersN ? userXp.othersN : 0)} (${numberWithSpaces(userXp.othersXp ? Math.round(userXp.othersXp) : 0)} xp)
        **> TOTAL:** ${totalChatN} (${Math.round(chatXp)} xp)`, true)
            .addField('Thematic chats:', stripIndents `
        **> Funny:** ${numberWithSpaces(userXp.funnyN ? userXp.funnyN : 0)} (${numberWithSpaces(userXp.funnyXp ? Math.round(userXp.funnyXp) : 0)} xp)
        **> Music:** ${numberWithSpaces(userXp.musicN ? userXp.musicN : 0)} (${numberWithSpaces(userXp.musicXp ? Math.round(userXp.musicXp) : 0)} xp)
        **> Games:** ${numberWithSpaces(userXp.gamesN ? userXp.gamesN : 0)} (${numberWithSpaces(userXp.gamesXp ? Math.round(userXp.gamesXp) : 0)} xp)
        **> Technology:** ${numberWithSpaces(userXp.techN ? userXp.techN : 0)} (${numberWithSpaces(userXp.techXp ? Math.round(userXp.techXp) : 0)} xp)
        **> Self-promotion:** ${numberWithSpaces(userXp.promotionN ? userXp.promotionN : 0)} (${numberWithSpaces(userXp.promotionXp ? Math.round(userXp.promotionXp) : 0)} xp)
        **> Interesting-stuff:** ${numberWithSpaces(userXp.interestingN ? userXp.interestingN : 0)} (${numberWithSpaces(userXp.interestingXp ? Math.round(userXp.interestingXp) : 0)} xp)`, true)
            .addField('.', stripIndents `
        **> Anime-and-japan:** ${numberWithSpaces(userXp.animeN ? userXp.animeN : 0)} (${numberWithSpaces(userXp.animeXp ? Math.round(userXp.animeXp) : 0)} xp)
        **> Movies-and-series:** ${numberWithSpaces(userXp.moviesN ? userXp.moviesN : 0)} (${numberWithSpaces(userXp.moviesXp ? Math.round(userXp.moviesXp) : 0)} xp)
        **> Sports-and-esports:** ${numberWithSpaces(userXp.sportsN ? userXp.sportsN : 0)} (${numberWithSpaces(userXp.sportsXp ? Math.round(userXp.sportsXp) : 0)} xp)
        **> Finance-and-trading:** ${numberWithSpaces(userXp.moneyN ? userXp.moneyN : 0)} (${numberWithSpaces(userXp.moneyXp ? Math.round(userXp.moneyXp) : 0)} xp)
        **> Cars-and-motorsport:** ${numberWithSpaces(userXp.carsN ? userXp.carsN : 0)} (${numberWithSpaces(userXp.carsXp ? Math.round(userXp.carsXp) : 0)} xp)
        **> Politics-and-philosophy:** ${numberWithSpaces(userXp.politicsN ? userXp.politicsN : 0)} (${numberWithSpaces(userXp.politicsXp ? Math.round(userXp.politicsXp) : 0)} xp)`, true)
            .addField('Time in call:', `${userXp.callM ? msToTime(userXp.callM) : 0} (${numberWithSpaces(userXp.callXp ? Math.round(userXp.callXp) : 0)} xp)`, false)

        const embed3 = new MessageEmbed()
        .setColor(member.displayHexColor === '#000000' ? '#ffffff' : member.displayHexColor)
        .setTitle(`${member.displayName} - Xp`)
        .addField(`ChatXp:`, Math.round(chatXp), true)
        .addField(`CallXp:`, Math.round(callXp), true)
        .addField(`AffiliateXp:`, Math.round(affiliateXp), true)
        .addField(`AwardsXp:`, Math.round(awardsXp), true)
        .addField(`WarnsXp:`, warnsXp ? `-${Math.round(warnsXp)}` : '0', true)
        .addField(`OtherAccountsXp:`, Math.round(otherAccsXp), true)
        .addField(`DailyXp:`, Math.round(dailyXp), true)
        .addField(`TOTAL:`, Math.round(totalXp), true)

        await message.channel.send(embed1)
        await message.channel.send(embed2)
        await message.channel.send(embed3)
    
    }
}