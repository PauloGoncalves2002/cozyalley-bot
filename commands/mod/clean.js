const { MessageEmbed } = require('discord.js')

module.exports = {
    category: 'Mod',
    description: 'Cleans the chat',
    requiredPermissions: ['ADMINISTRATOR'],
    callback: ({message, args}) => {

        
        const logChannel = message.guild.channels.cache.find(c => c.name === "🧾│bot-log") || message.channel;

        //no arg
        if (!args[0]) return message.reply("How much messages do I have to clean?")

        //nan
        function isNumber(n) { return !isNaN(parseFloat(n)) && !isNaN(n - 0) }
        if (!isNumber(args[0])) return message.reply(`"${args[0]}" is not a number!`)

        //more than 50
        if (args[0] > 50) return message.reply(`\`${args[0]}\` is too much, plese say a number lower than 50!`)

        let deleteAmount;

        if (parseInt(args[0]) > 50) {
            deleteAmount = 50;
        } else {
            deleteAmount = parseInt(args[0]) + 1;
        }

        const embed = new MessageEmbed()
            .setDescription(`\`${args[0]}\` messages deleted!`)
            .setColor('0xffb3eb')
            .setFooter(`By: ${message.author.username}#${message.author.discriminator}`)

        message.channel.bulkDelete(deleteAmount, true)
            .then(deleted => message.channel.send(embed),
            
        )

        //send log
        // const embed = new MessageEmbed()
        //     .setColor("#ff0000")
        //     .setTitle('Messages deleted')
        //     .setTimestamp()
        //     .setDescription(stripIndents `**> Number of deleted messages:** ${args[0]}
        //     **> Cleaned by:** ${message.member} (${message.member.id})`);

        // logChannel.send(embed);
    }
}