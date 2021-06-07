const { MessageEmbed } = require("discord.js");
const { stripIndents } = require("common-tags");

module.exports = {
    category: 'Mod',
    description: 'Ban a user',
    requiredPermissions: ['ADMINISTRATOR'],
    callback: ({message, args, text, client}) => {
        const logChannel = message.guild.channels.cache.find(c => c.name === "🧾│bot-log") || message.channel;

        if (message.deletable) message.delete();

        // No args
        if (!args[0]) {
            return message.reply("Please mention the user to be banned.")
                .then(m => m.delete(5000));
        }

        // No reason
        if (!args[1]) {
            return message.reply("Please mention the reason to be banned.")
                .then(m => m.delete(5000));
        }

        // No bot permissions
        if (!message.guild.me.hasPermission("BAN_MEMBERS")) {
            return message.reply("I can't do that, sorry.")
                .then(m => m.delete(5000));
        }

        const toBan = message.mentions.members.first() || message.guild.members.get(args[0]);

        // No member found
        if (!toBan) {
            return message.reply("I can't find that user, sorry.")
                .then(m => m.delete(5000));
        }

        // Can't ban urself
        if (toBan.id === message.author.id) {
            return message.reply("You can't ban yourself... lmao")
                .then(m => m.delete(5000));
        }

        // Check if the user's banable
        if (!toBan.bannable) {
            return message.reply("I can't do that, sorry.")
                .then(m => m.delete(5000));
        }

        //ban
        toBan.ban(args.slice(1).join(" "))
            .catch(err => {
                if (err) return message.channel.send(`I can't do that, sorry. ${err}`)
            });


        //send log
        const embed = new MessageEmbed()
            .setColor("#ff0000")
            .setThumbnail(toBan.user.displayAvatarURL)
            .setFooter(message.member.displayName, message.author.displayAvatarURL)
            .setTimestamp()
            .setDescription(stripIndents `**> User banned:** ${toBan} (${toBan.id})
            **> Banned by:** ${message.member} (${message.member.id})
            **> Why:** ${args.slice(1).join(" ")}`);

        logChannel.send(embed);
    }
};