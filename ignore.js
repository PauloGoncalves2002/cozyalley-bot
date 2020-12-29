const channelName = '🔊│Empty Call'

var splitStr = str.split(' ');
var arg = splitStr[0];

const getVoiceChannels = (guild) => {
    return guild.channels.cache.filter((channel) => {
        return channel.type === 'voice' && channel.name === channelName
    })
}

module.exports = (client, instance) => {
    client.on('voiceStateUpdate', (oldState, newState) => {
        const { guild } = oldState
        const joined = !!newState.channelID

        const channelId = joined ? newState.channelID : oldState.channelID
        let channel = guild.channels.cache.get(channelId)

        console.log(
            `${newState.channelID} vs ${oldState.channelID} (${channel.name})`
        )

        if (channel.name === channelName) {
            if (joined) {
                const channels = getVoiceChannels(guild)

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

                    guild.channels.create(channelName, {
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
                channel.name === channelName &&
                channel.members.size === 0 &&
                getVoiceChannels(guild).size > 1
            ) {
                channel.delete()
            }
        }
    })
}





voice comands
    disable mics
    temp ban from Call
    set limit
    set name
    





    module.exports = (client, instance) => {
    client.on('voiceStateUpdate', (oldMember, newMember) => {
        const { guild } = oldMember

        const emptyCall = '🔊│Empty Call'
        const callNameTemplate = '🔊│Call'

        async function callJoin() {

            let channel = guild.channels.cache.get(newMember.channelID)

            if (channel.name == emptyCall) {
                if (channel.members.size != 0) channel.setName(callNameTemplate)
            }

        }

        async function callExit() {

            let channel = guild.channels.cache.get(oldMember.channelID)

            if (channel.name == callNameTemplate) {
                if (channel.members.size == 0) channel.setName(emptyCall)
            }
        }

        async function callChange() {

        }

        if (oldMember.channelID === undefined || oldMember.channelID === null) return callJoin();
        if (newMember.channelID === null) return callExit();
        if (oldMember.channelID != undefined && newMember.channelID != null && oldMember.channelID != newMember.channelID) return callChange();

    });
}

// var channelName2 = channel.name
// var channelNameArray = channelName2.split(' ');
// var channelNameFirstArg = channelNameArray[0];

// var channelNameArray = channel.name.split(' ');
// var channelNameFirstArg = channelNameArray[0];


/////////////////////////////////////////////////////////////////////////////////////////////////////////////////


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


/*

pega todas as salas comecadas por call
if (alguma ta vazia)
{deletar e reorganirar = true}
if (empty call nao tiver vazia)
{mudar nome e reorganizar = true}
if (reorganizar == true)
{reorganizar calls e  roles de calls}
if (n houver empty call)
{criar empty call}

*/