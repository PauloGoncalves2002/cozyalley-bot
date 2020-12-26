module.exports = {
    category: 'Call',
    description: 'resets a call',
    aliases: ['callreset', 'resetcall'],
    callback: (message, args, text, client) => {

        let voiceChannel = message.member.voice.channel
        
        //if user is not in call return
        if (voiceChannel === null) return message.reply(" you need to be on a voice call to use this comand.")

        var resetLimit = false
        var resetName = false

        if (voiceChannel.userLimit != 0) resetLimit = true
        if (channelName[2]) resetName = true

        if (resetName == false && resetLimit == false) return message.reply(" there's nothing to reset.")

        function resetName() {
            voiceChannel.setName(`${channelName[0]} ${channelName[1]}`);
        }

        function resetLimit() {
            voiceChannel.setUserLimit(0);
        }

        if (resetLimit == true && resetName == true) {
            resetName()
            resetLimit()
            return message.channel.send(`${message.member} has set reset the call's name and user's limit.`);
        }

        if (resetLimit == true) {
            resetLimit()
            return message.channel.send(`${message.member} has set reset the user's limit of the call.`);
        }

        if (resetName == true) {
            resetName()
            return message.channel.send(`${message.member} has set reset the call's name.`);
        }
    }
}