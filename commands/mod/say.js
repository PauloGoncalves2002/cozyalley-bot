module.exports = {
    category: 'Mod',
    description: 'Says something as the bot',
    requiredPermissions: ['ADMINISTRATOR'],
    callback: ({message, args, text, client}) => {
        if (args.length == 0)
            return message.reply("Nothing to say?").then(msg => {
                    msg.delete({ timeout: 5000 })
                })
                .catch(console.error);

        message.channel.send(args.join(" "));
        message.delete();
    }
}