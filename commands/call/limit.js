module.exports = {
    category: 'Call',
    description: 'Sets a user limit on the call',
    aliases: ['setlimit', 'setcalllimit'],
    callback: (message, args, text, client) => {

        let voiceChannel = message.member.voice.channel
        
        //if user is not in call return
        if (voiceChannel === null) {
            return message.reply(" you need to be on a voice call to use this command.")
        }

        //if user has no args
        if (!args[0]) {
            return message.reply(" you need to specify the new user limit.")
        }

        //if user sets limit to 1
        if (args[0] == 1) {
            return message.reply(" you can't set the limit to 1.")
        }

        //if user sets limit to 0
        if (args[0] == 0 || args[0] == 'remove') {
            if (voiceChannel.userLimit == 0) {
                return message.reply(`${voiceChannel} already doesn't have a user's limit.`)
            } else {
                    voiceChannel.setUserLimit(0);
                    return message.channel.send(`${message.member} removed ${message.member.voice.channel} user's limit.`);
            }
        }

        //if user sets the same limit
        if (args[0] == voiceChannel.userLimit) {
            return message.reply(" that's already the user's limit.")
        }

        //if user sets the limit to auto
        if (args[0] == 'auto' || args[0] == 'automatic') {
            if (voiceChannel.members.size == 1) {
                return message.reply(" you can't set the limit to 1.")
            }
            voiceChannel.setUserLimit(voiceChannel.members.size);
            return message.channel.send(`${message.member} has set ${message.member.voice.channel} user's limit to auto (${voiceChannel.members.size} users at the time).`);
        }

        voiceChannel.setUserLimit(args[0]);
        message.channel.send(`${message.member} has set ${message.member.voice.channel} user's limit to ${args[0]}.`);

    }
}
