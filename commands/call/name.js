module.exports = {
    category: 'Call',
    description: 'Sets a name for the call (no spaces)',
    aliases: ['setname', 'setcallname'],
    callback: (message, args, text, client) => {

        let voiceChannel = message.member.voice.channel
        
        //if user is not in call return
        if (voiceChannel === null) {
            return message.reply(" you need to be on a voice call to use this command.")
        }

        //if user has no args
        if (!args[0]) {
            return message.reply(" you need to specify what's the new call's name.")
        }

        let callChat = message.guild.channels.cache.find(c => c.topic === voiceChannel.id)

        callChat.setName(`💬│${args.join(" ")}-call-chat`);
        voiceChannel.setName(`🔊│ ${args.join(" ")}`);

        message.channel.send(`${message.member} has set ${message.member.voice.channel} name to ${`🔊│ ${args.join(" ")}`}.`);

    }
}