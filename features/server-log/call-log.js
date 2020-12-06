module.exports = (client, instance) => {
    client.on('voiceStateUpdate', (oldMember, newMember) => {

        const { MessageEmbed } = require("discord.js");
        const channel = newMember.guild.channels.cache.find(c => c.name === "🧾│call-log")

        async function callJoin() {
            const callJoinEmbed = new MessageEmbed()
                .addField("Who:", `${newMember.member} (${newMember.id})`)
                .addField("Where:", newMember.channel)
                .addField("When:", Date())
                .addField("What:", "Joined the channel")
            channel.send(callJoinEmbed);
        }

        async function callExit() {
            const callExitnEmbed = new MessageEmbed()
                .addField("Who:", `${oldMember.member} (${oldMember.id})`)
                .addField("Where:", oldMember.channel)
                .addField("When:", Date())
                .addField("What:", "Left the channel")
            channel.send(callExitnEmbed);
        }

        async function callChange() {
            const callChangeEmbed = new MessageEmbed()
                .addField("Who:", `${newMember.member} (${newMember.id})`)
                .addField("Where(old):", oldMember.channel)
                .addField("Where(new):", newMember.channel)
                .addField("When:", Date())
                .addField("What:", "Changed channel")
            channel.send(callChangeEmbed);
        }

        if (oldMember.channelID === undefined || oldMember.channelID === null) return callJoin();
        if (newMember.channelID === null) return callExit();
        if (oldMember.channelID != undefined && newMember.channelID != null && oldMember.channelID != newMember.channelID) return callChange();

    });
}