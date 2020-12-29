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

        //ola simei!

        let channelName = voiceChannel.name.trim().split(/ +/g)

        //if user has no args
        if (!args[0]) {
            return message.reply(" you need to specify what's the new call's name.")
        }

        //if user removes the call name
        if (args[0] == 'remove') {
            if (!channelName[2]) {
                return message.reply(`${voiceChannel} already doesn't have a name.`)
            }
            voiceChannel.setName(`${channelName[0]} ${channelName[1]}`);
        }
        
        voiceChannel.setName(`${channelName[0]} ${channelName[1]} (${args.join(" ")})`);
        message.channel.send(`${message.member} has set ${message.member.voice.channel} name to ${`${channelName[0]} ${channelName[1]} (${args[2]})`}.`);

    }
}