module.exports = {
    category: 'Call',
    description: 'resets a call',
    aliases: ['callreset', 'resetcall'],
    callback: (message, args, text, client) => {

        let voiceChannel = message.member.voice.channel
        
        //if user is not in call return
        if (voiceChannel === null) return message.reply(" you need to be on a voice call to use this comand.")

        let channelName = voiceChannel.name.trim().split(/ +/g)

        var resetLimit = false
        var resetName = false

        if (voiceChannel.userLimit != 0) resetLimit = true
        if (channelName[2]) resetName = true

        if (resetName == false && resetLimit == false) return message.reply(" there's nothing to reset.")

        async function resetName_f() {
            await voiceChannel.setName(`${channelName[0]} ${channelName[1]}`);
        }

        async function resetLimit_f() {
            await voiceChannel.setUserLimit(0);
        }

        if (resetLimit == true && resetName == true) {
            resetName_f()
            resetLimit_f()
            return message.channel.send(`${message.member} has reseted the call's name and user's limit.`);
        }

        if (resetLimit == true) {
            resetLimit_f()
            return message.channel.send(`${message.member} has reseted the user's limit of the call.`);
        }

        if (resetName == true) {
            resetName_f()
            return message.channel.send(`${message.member} has reseted the call's name.`);
        }
    }
}