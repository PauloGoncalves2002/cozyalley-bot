const { MessageEmbed } = require("discord.js");
const { stripIndents } = require("common-tags");
const warnSchema = require('../../models/warn-schema.js')

module.exports = {
    category: 'Mod',
    description: 'Warn a user',
    requiredPermissions: ['ADMINISTRATOR'],
    callback: ({message, args, text, client}) => {

        const logChannel = message.guild.channels.cache.get('782340550141280315')
        const badNewsChannel = message.guild.channels.cache.get('782340549268209677')

        // No args
        if (!args[0]) {
            return message.reply("Please mention the user to be warned.")
        }

        // No xp
        if (!args[1]) {
            return message.reply("Please specify the xp that will be taken.")
        }

        // No reason
        if (!args[2]) {
            return message.reply("Please specify the reason for the warn.")
        }

        const toWarn = message.mentions.members.first() || message.guild.members.get(args[0]);

        // No member found
        if (!toWarn) {
            return message.reply("I can't find that user, sorry.")
        }

        // Can't warn urself
        if (toWarn.id === message.author.id) {
            return message.reply("You can't warn yourself... lmao")
        }

        //warn
        const warn = {
            discordId: toWarn.id,
            warnedBy: message.member.id,
            reason: args.slice(2).join(" "),
            xp: args[1],
            timestamp: Date(),
          }
        new warnSchema(warn).save()

        //send log
        const embed = new MessageEmbed()
            .setColor("#ff9900")
            .setThumbnail(toWarn.user.displayAvatarURL)
            .setFooter(message.member.displayName, message.author.displayAvatarURL)
            .setTimestamp()
            .setDescription(stripIndents `**> User warned:** ${toWarn} (${toWarn.id})
            **> Warned by:** ${message.member} (${message.member.id})
            **> XP amount:** ${args[1]}
            **> Why:** ${args.slice(2).join(" ")}`);

        logChannel.send(embed);

        //send public log
        const embed2 = new MessageEmbed()
            .setTitle('A user has been warned')
            .setTimestamp()
            .setFooter(message.guild.name, message.guild.iconURL)
            .addField(`${toWarn.user.username}#${toWarn.user.discriminator}`, `Warned by ${message.author.tag}`, false)
            .addField('XP amount:', args[1], true)
            .addField('Reasson:', args.slice(2).join(" "), true)
            .setColor('#ff9900')
            .setThumbnail(toWarn.user.avatarURL())

        badNewsChannel.send(embed2);

        message.reply("Warn sent successfully!")
    }
};