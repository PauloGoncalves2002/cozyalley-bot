module.exports = (client, instance) => {

    const { MessageEmbed } = require("discord.js");

    client.on('message', (message) => {

        if (message.author.bot == true) return;
        if (!message.guild) return;
        if (message.content == '') return;

        const channel = message.guild.channels.cache.find(c => c.name === "🧾│chat-log")

        const embed = new MessageEmbed()
            .addField("From:", `${message.author} (${message.author.id})`)
            .addField("Where:", message.channel)
            .addField("When:", message.createdAt)
            .addField("What:", message.content)
        channel.send(embed);
    })
}