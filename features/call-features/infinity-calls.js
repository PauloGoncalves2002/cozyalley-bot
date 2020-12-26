const callNameStart = '🔊│Call'
const emptyCallName = '🔊│Empty Call'

const getActiveCalls = (guild) => {
    return guild.channels.cache.filter((channel) => {
        return channel.type === 'voice' && channel.name.split(' ')[0] == callNameStart
    })
}

const getEmptyCall = (guild) => {
    return guild.channels.cache.filter((channel) => {
        return channel.type === 'voice' && channel.name == emptyCallName
    })
}

module.exports = (client) => {
    client.on('voiceStateUpdate', (oldState, newState) => {

        //get guild
        const { guild } = oldState

        //get channel
        const joined = !!newState.channelId
        const channelId = joined ? newState.channelId : oldState.channelId
        const channel = guild.channels.cache.get(channelId)

        //get array of activeChannel(s) and emptyCall(s)
        var activeChannels = getActiveCalls(guild)
        var emptyCall = getEmptyCall(guild)

        var updateOrder = false 

        //if any activeChannel is empty delete it
        activeChannels.forEach((channel) => {
            if (channel.members.size === 0) {
                channel.delete()
                updateOrder = true
            }
        })

        //refresh arrays of channels
        activeChannels = getActiveCalls(guild)
        emptyCall = getEmptyCall(guild)

        emptyCall.forEach((channel) => {
            //if there is none emptyCall create one
            if (!channel) {
                guild.channels.create(emptyCallName, {
                    type:'voice',
                    parent: '782340549733515316',
                })
            }
            //if emptyCall is not empty change their name and create new one
            if (channel.members.size != 0) {
                channel.setName(`${callNameStart} ${(channel.position = 0) ? 1 : channel.position}`)
                guild.channels.create(emptyCallName, {
                    type:'voice',
                    parent: '782340549733515316',
                })
                updateOrder = true
            }
        })
        
        //refresh arrays of channels
        activeChannels = getActiveCalls(guild)
        emptyCall = getEmptyCall(guild)

        if (updateOrder == true) {
            //update the numbers of the channels
            activeChannels.forEach((channel) => {
                channel.setName(`${callNameStart} ${(channel.position = 0) ? 1 : channel.position}`)
            })
        }

        //debug
        console.log(`activeChannels.size = ${activeChannels.size}`)
        activeChannels.forEach((channel) => {
            console.log(`channel.rawPosition = ${channel.position}`)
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