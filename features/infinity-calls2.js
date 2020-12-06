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