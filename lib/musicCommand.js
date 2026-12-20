/**
 * Wraps a music command that needs an active queue: replies when nothing is
 * playing and turns DisTube errors into a chat message.
 */
module.exports = (definition) => ({
    ...definition,
    texts: { nothingPlaying: 'There is nothing playing right now.', ...definition.texts },
    run: async ({ client, message, args, text, t }) => {
        const queue = client.distube.getQueue(message.guild)
        if (!queue) return message.reply(t('nothingPlaying'))
        try {
            return await definition.run({ client, message, args, text, queue, t })
        } catch (err) {
            console.error(`Music: "${message.content.slice(0, 100)}" by ${message.author.tag} failed: ${err.message}`)
            return message.reply(err.message)
        }
    },
})
