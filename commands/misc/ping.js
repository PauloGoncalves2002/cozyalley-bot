module.exports = {
    description: 'Measures the delay of the bot',
    run: async ({ client, message }) => {
        const reply = await message.reply('Calculating ping...')
        const ping = reply.createdTimestamp - message.createdTimestamp
        return reply.edit(`Bot latency: ${ping}ms, API latency: ${client.ws.ping}ms`)
    },
}
