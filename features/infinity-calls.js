const channelName = '🔊│'

const getVoiceChannels = (guild) => {
    return guild.channels.cache.filter((channel) => {
        return channel.type === 'voice' && channel.name.split(' ')[0] === channelName
    })
}

module.exports = (client) => {
    client.on('voiceStateUpdate', (oldState, newState) => {
        const { guild } = oldState
        const joined = !!newState.channelID

        const channelId = joined ? newState.channelID : oldState.channelID
        let channel = guild.channels.cache.get(channelId)
        const channels = getVoiceChannels(guild)
        console.log(channels)

        if (channel.name.split(' ')[0] === channelName) {
            if (joined) {

                let hasEmpty = false

                channels.forEach((channel) => {
                    if (!hasEmpty && channel.members.size === 0) {
                        hasEmpty = true
                    }
                })

                if (!hasEmpty) {
                    const {
                        type,
                        userLimit,
                        bitrate,
                        parentID,
                        permissionOverwrites,
                        rawPosition,
                    } = channel

                    guild.channels.create(`${channelName} Empty Call`, {
                        type,
                        bitrate,
                        userLimit,
                        parent: parentID,
                        permissionOverwrites,
                        position: rawPosition,
                    })
                }
            } else if (
                channel.members.size === 0 &&
                getVoiceChannels(guild).size > 1
            ) {
                channel.delete()
            }
        } else if (oldState.channelID) {
            channel = guild.channels.cache.get(oldState.channelID)
            if (
                channel.name.split(' ')[0] === channelName &&
                channel.members.size === 0 &&
                getVoiceChannels(guild).size > 1
            ) {
                channel.delete()
            }
        }

        channels.forEach((channel) => {
            if (channel.members.size === 0) {
                channel.setName(`${channelName} Empty Call`)
            } else {
                channel.setName(`${channelName} Call ${channel.rawPosition}`)
            }
        })
    })
}