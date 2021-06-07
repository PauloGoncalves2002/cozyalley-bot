module.exports = {
    category: 'Misc',
    description: 'Give a suggestion for the server',
    aliases: ['suggestion','sugerir','sugestão','sugestao'],
    callback: ({message, arguments, text, client}) => {

        const { MessageEmbed } = require("discord.js");
        const { stripIndents } = require("common-tags");
        const channel = message.guild.channels.cache.find(c => c.name === "⛔│reports-and-suggests")

        // If the bot can delete the message, do so
        if (message.deletable) message.delete();

        // If there's no argument
        if (!arguments[0])
            return message.channel.send("Soo... what do you want to suggest?")
                .then(m => m.delete(5000));

        // No channel found
        if (!channel)
            return message.channel.send("I can't find the suggests channel, sorry")
                .then(m => m.delete(5000));

        const embed = new MessageEmbed()
            .setColor("#00ff00")
            .setTimestamp()
            .setFooter(message.guild.name, message.guild.iconURL)
            .setDescription(stripIndents `**> Suggested by:** ${message.member}
    **> What:** ${arguments.slice(0).join(" ")}`);

        channel.send(embed);
        return message.channel.send("Suggestion sent")
            .then(m => m.delete(5000));
    }
}