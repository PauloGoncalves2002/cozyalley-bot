const { MessageEmbed } = require("discord.js");
const { stripIndents } = require("common-tags");
const awardSchema = require('../../models/award-schema.js')

module.exports = {
    category: 'Mod',
    description: 'Award a user',
    requiredPermissions: ['ADMINISTRATOR'],
    callback: (message, args, text, client) => {

        const logChannel = message.guild.channels.cache.get('782340550141280315')

        // No args
        if (!args[0]) {
            return message.reply("Please mention the user to be awarded.")
        }

        // No xp
        if (!args[1]) {
            return message.reply("Please mention the xp that will be summed.")
        }

        // No reason
        if (!args[2]) {
            return message.reply("Please mention the reason for the award.")
        }

        const toAward = message.mentions.members.first() || message.guild.members.get(args[0]);

        // No member found
        if (!toAward) {
            return message.reply("I can't find that user, sorry.")
        }

        // Can't warn urself
        if (toAward.id === message.author.id) {
            return message.reply("You can't award yourself... lmao")
        }

        //award
        const award = {
            discordId: toAward.id,
            awardedBy: message.member.id,
            reasson: args.slice(2).join(" "),
            xp: args[1],
            timestamp: Date(),
          }
        new awardSchema(award).save()

        //send log
        const embed = new MessageEmbed()
            .setColor("#00f5f5")
            .setThumbnail(toAward.user.displayAvatarURL)
            .setFooter(message.member.displayName, message.author.displayAvatarURL)
            .setTimestamp()
            .setDescription(stripIndents `**> User awarded:** ${toAward} (${toAward.id})
            **> awarded by:** ${message.member} (${message.member.id})
            **> XP quantaty:** ${args[1]}
            **> Why:** ${args.slice(2).join(" ")}`);

        logChannel.send(embed);
    }
};