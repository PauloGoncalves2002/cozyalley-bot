const { categories } = require('../../config')

module.exports = {
    description: 'Sets a name for the call',
    usage: '<name>',
    aliases: ['setname', 'setcallname'],
    run: async ({ message, text }) => {
        const voiceChannel = message.member.voice.channel
        if (!voiceChannel) return message.reply('You need to be on a voice call to use this command.')
        if (voiceChannel.parentId !== categories.calls) return message.reply('This only works in calls created by the bot.')
        if (!text) return message.reply("You need to specify the call's new name.")

        const callChat = message.guild.channels.cache.find((c) => c.topic === voiceChannel.id)
        await callChat?.setName(`💬│${text}-call-chat`)
        await voiceChannel.setName(`🔊│ ${text}`)

        return message.channel.send(`${message.member} has set the name of the call to 🔊│ ${text}.`)
    },
}
