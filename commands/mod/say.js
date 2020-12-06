module.exports = {
    requiredPermissions: ['ADMINISTRATOR'],
    callback: (message, args, text, client) => {
        message.delete();
        if (args.length < 0)
            return message.reply("Nothing to say?").then(m => m.delete(5000));

        message.channel.send(args.join(" "));
    }
}