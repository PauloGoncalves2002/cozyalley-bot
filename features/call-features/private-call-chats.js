module.exports = (client) => {
    client.on('voiceStateUpdate', (oldState, newState) => {

        //get guild
        const { guild } = oldState

        async function callJoin() {

            let callChat = guild.channels.cache.find(c => c.topic === newState.channelID)

            //if there is no call chat, create one
            if (!callChat) {
                await guild.channels.create(`💬│${newState.member.nickname ? newState.member.nickname : newState.member.displayName} call chat`, {
                    type:'text',
                    parent: '782340549733515316',
                    topic: newState.channelID,
                    permissionOverwrites: [{
                        id: '782340543526862914', //@diamond
                        deny: ['VIEW_CHANNEL', 'SEND_MESSAGES', 'READ_MESSAGE_HISTORY'],
                    }, {
                        id: '782340543526862913', //@ruby
                        deny: ['VIEW_CHANNEL', 'SEND_MESSAGES', 'READ_MESSAGE_HISTORY'],
                    }, {
                        id: '782340543526862912', //@esmerald
                        deny: ['VIEW_CHANNEL', 'SEND_MESSAGES', 'READ_MESSAGE_HISTORY'],
                    }, {
                        id: '782340543526862911', //@gold
                        deny: ['VIEW_CHANNEL', 'SEND_MESSAGES', 'READ_MESSAGE_HISTORY'],
                    }, {
                        id: '782340543526862910', //@silver
                        deny: ['VIEW_CHANNEL', 'SEND_MESSAGES', 'READ_MESSAGE_HISTORY'],
                    }, {
                        id: '782340543526862909', //@bronze
                        deny: ['VIEW_CHANNEL', 'SEND_MESSAGES', 'READ_MESSAGE_HISTORY'],
                    }, {
                        id: '791285917952245760', //@copper
                        deny: ['VIEW_CHANNEL', 'SEND_MESSAGES', 'READ_MESSAGE_HISTORY'],
                    }, {
                        id: '782340543350308894', //@everyone
                        deny: ['VIEW_CHANNEL', 'SEND_MESSAGES', 'READ_MESSAGE_HISTORY'],
                    }, {
                        id: '782340543526862915', //@mod
                        allow: ['VIEW_CHANNEL', 'SEND_MESSAGES', 'READ_MESSAGE_HISTORY'],
                    }],
                })
            }

            callChat = guild.channels.cache.find(c => c.topic === newState.channelID)

            //add new user to call chat
            callChat.edit({
                permissionOverwrites: [{
                    id: newState.id,
                    allow: ['VIEW_CHANNEL', 'SEND_MESSAGES', 'READ_MESSAGE_HISTORY'],
                }],
            })
        }

        async function callExit() {

            let callChat = guild.channels.cache.find(c => c.topic === oldState.channelID)

            //if there is no user on the call, delete call chat
            if (!oldState.channel || oldState.channel.members.size === 0) {
                callChat.delete()
            } else {    //else, remove user from call chat
                callChat.edit({
                    permissionOverwrites: [{
                        id: oldState.id,
                        deny: ['VIEW_CHANNEL', 'SEND_MESSAGES', 'READ_MESSAGE_HISTORY'],
                    }],
                })
            }
        }

        async function callChange() {
            callJoin()
            callExit()
        }

        if (oldState.channelID === undefined || oldState.channelID === null) return callJoin();
        if (newState.channelID === null) return callExit();
        if (oldState.channelID != undefined && newState.channelID != null && oldState.channelID != newState.channelID) return callChange();

    })
}