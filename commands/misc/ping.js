module.exports = {
    description: 'Measures the delay of the bot',
    texts: { wait: 'Calculating ping...', result: 'Bot latency: {bot}ms, API latency: {api}ms' },
    run: async ({ client, message, t }) => {
        const reply = await message.reply(t('wait'))
        const ping = reply.createdTimestamp - message.createdTimestamp
        return reply.edit(t('result', { bot: ping, api: client.ws.ping }))
    },
}
