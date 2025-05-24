const { sleep } = require('../functions.js')

module.exports = (client) => {
    // Guard clause to disable the feature if DYNAMIC_CALLS_ENABLED is false
    if (client.DYNAMIC_CALLS_ENABLED === false) {
        console.log('Dynamic calls feature is disabled via settings.');
        return; // Do not proceed with the rest of the feature's logic
    }

    client.on('voiceStateUpdate', (oldState, newState) => {

        //get guild
        const { guild } = oldState

        const callNameStart = '🔊│'
        const callChatNameStart = '💬│'
        
        async function callJoin() {
            if (newState.channel.parent == 805808801386725387) {  //user joined a create call call

                //create new call
                await guild.channels.create(`${callNameStart} ${newState.member.nickname ? newState.member.nickname : newState.member.displayName}'s call`, {
                    type:'voice',
                    parent: '782340549733515316',
                }).then(async result => {

                    

                    //create call role
                    await guild.roles.create({
                        data: {
                            name: result.id,
                        }
                    })

                    //moves user to new call
                    await newState.member.voice.setChannel(guild.channels.cache.get(result.id))
                    
                    //get callRoleId
                    let callRoleId = await guild.roles.cache.find(role => role.name == result.id)
                    callRoleId = callRoleId.id

                    //creates new call chat
                    await guild.channels.create(`${callChatNameStart}${newState.member.nickname ? newState.member.nickname : newState.member.displayName} call chat`, {
                        type:'text',
                        parent: '782340549733515316',
                        topic: result.id,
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
                            id: callRoleId, //@callRoleId
                            allow: ['VIEW_CHANNEL', 'SEND_MESSAGES', 'READ_MESSAGE_HISTORY', 'EMBED_LINKS', 'ATTACH_FILES'],
                        }, {
                            id: '782340543526862915', //@mod
                            allow: ['VIEW_CHANNEL', 'SEND_MESSAGES', 'READ_MESSAGE_HISTORY'],
                        }],
                    })

                    //add role to new user
                    newState.member.roles.add(callRoleId)

                })

            } else if (newState.channel.parent == 782340549733515316) { //user joined a normal call

                

                //get callRoleId
                let callRoleId = await guild.roles.cache.find(role => role.name == newState.channelID)
                callRoleId = callRoleId.id

                //add role to new user
                newState.member.roles.add(callRoleId)

            }
        }

        async function callExit() {

            if (oldState.channel.parent != 782340549733515316) return

            if (oldState.channel.members.size == 0) {    //last user exited the call

                //delete call
                await oldState.channel.delete()

                //gets callChat
                let callChat = await guild.channels.cache.find(c => c.topic === oldState.channelID)

                //delete callChat
                await callChat.delete()

                //delete callChat role
                await guild.roles.cache.find(role => role.name == oldState.channelID).delete()
            
            } else {        //user has left the call

                //gets callChat role
                let callRoleId = await guild.roles.cache.find(role => role.name == oldState.channelID)
                callRoleId = callRoleId.id

                //remove role from user
                oldState.member.roles.remove(callRoleId)

            }
        }

        async function callChange() {
            await callExit()
            callJoin()
        }

        if (oldState.channelID === undefined || oldState.channelID === null) return callJoin();
        if (newState.channelID === null) return callExit();
        if (oldState.channelID != undefined && newState.channelID != null && oldState.channelID != newState.channelID) return callChange();

    })
}