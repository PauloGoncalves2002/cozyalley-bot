const { MessageEmbed } = require("discord.js");
const { stripIndents } = require("common-tags");

module.exports = {
    category: 'Mod',
    description: 'Kick a user',
    requiredPermissions: ['ADMINISTRATOR'],
    callback: ({message, args, text, client}) => {
        const logChannel = message.guild.channels.cache.find(c => c.name === "🧾│bot-log") || message.channel;

        if (message.deletable) message.delete();

        // No args
        if (!args[0]) {
            return message.reply("Please mention the user to be kick.")
                .then(m => m.delete(5000));
        }

        // No reason
        if (!args[1]) {
            return message.reply("Please mention the reason to be kick.")
                .then(m => m.delete(5000));
        }

        // No bot permissions
        if (!message.guild.me.hasPermission("KICK_MEMBERS")) {
            return message.reply("I can't do that, sorry.")
                .then(m => m.delete(5000));
        }

        const toKick = message.mentions.members.first() || message.guild.members.get(args[0]);

        // No member found
        if (!toKick) {
            return message.reply("I can't find that user, sorry.")
                .then(m => m.delete(5000));
        }

        // Can't ban urself
        if (toKick.id === message.author.id) {
            return message.reply("You can't kick yourself... lmao")
                .then(m => m.delete(5000));
        }

        // Check if the user's kickble
        if (!toKick.bannable) {
            return message.reply("I can't do that, sorry.")
                .then(m => m.delete(5000));
        }

        //kick
        toKick.kick(args.slice(1).join(" "))
            .catch(err => {
                if (err) return message.channel.send(`I can't do that, sorry. ${err}`)
            });


        //send log
        const embed = new MessageEmbed()
            .setColor("#ff0000")
            .setThumbnail(toKick.user.displayAvatarURL)
            .setFooter(message.member.displayName, message.author.displayAvatarURL)
            .setTimestamp()
            .setDescription(stripIndents `**> User kicked:** ${toKick} (${toKick.id})
            **> kicked by:** ${message.member} (${message.member.id})
            **> Why:** ${args.slice(1).join(" ")}`);

        logChannel.send(embed);
    }
};