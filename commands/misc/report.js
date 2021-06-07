module.exports = {
    category: 'Misc',
    description: 'Report a user',
    callback: ({message, arguments, text, client}) => {

        const { MessageEmbed } = require("discord.js");
        const { stripIndents } = require("common-tags");
        const channel = message.guild.channels.cache.find(c => c.name === "⛔│reports-and-suggests")

        // If the bot can delete the message, do so
        if (message.deletable) message.delete();

        // Either a mention or ID
        let rMember = message.mentions.members.first();

        // No person found
        if (!rMember)
            return message.channel.send("User not found")
                .then(m => m.delete(5000));;

        // The member has BAN_MEMBERS or is a bot
        if (rMember.user.bot)
            return message.channel.send("You can't report bots ... lmao")
                .then(m => m.delete(5000));

        // If there's no argument
        if (!arguments[1])
            return message.channel.send("You need to justify your report")
                .then(m => m.delete(5000));

        // No channel found
        if (!channel)
            return message.channel.send("I can't find the reports channel, sorry")
                .then(m => m.delete(5000));

        const embed = new MessageEmbed()
            .setColor("#ff0000")
            .setTimestamp()
            .setFooter(message.guild.name, message.guild.iconURL)
            .setDescription(stripIndents `**> Member:** ${rMember} (${rMember.user.id})
    **> Reported by:** ${message.member}
    **> Reported in:** ${message.channel}
    **> Reason:** ${arguments.slice(1).join(" ")}`);

        channel.send(embed);
        return message.channel.send("Report send")
            .then(m => m.delete(5000));
    }
}