const User = require('../../models/user-schema')
const { prefix } = require('../../config')
const log = require('../../lib/logRoutes')

// Linktree usernames: letters, numbers, dots and underscores
const USERNAME = /^[A-Za-z0-9._]{1,50}$/

/** Takes "name", "@name" or a linktr.ee link and returns the username, or null if it isn't valid. */
function parseLinktree(input = '') {
    const name = input
        .trim()
        .replace(/^(https?:\/\/)?(www\.)?linktr\.ee\//i, '')
        .replace(/^@/, '')
        .replace(/[/?#].*$/, '')
    return USERNAME.test(name) ? name : null
}

module.exports = {
    parseLinktree, // exported for tests
    description: 'Sets the Linktree shown in your !about',
    usage: '<username | link | remove>',
    aliases: ['linktr.ee', 'setlinktree'],
    run: async ({ message, args }) => {
        const userDb = await User.findOne({ discordId: message.author.id })
        if (!userDb) return message.reply('You need to finish the welcome survey first.')

        if (!args[0]) {
            const current = userDb.linktree ? `Your Linktree is <https://linktr.ee/${userDb.linktree}>.` : "You haven't set a Linktree yet."
            return message.reply(`${current} Use \`${prefix}linktree <username | link | remove>\` to change it.`)
        }

        if (['remove', 'delete', 'none', 'off'].includes(args[0].toLowerCase())) {
            await User.updateOne({ discordId: message.author.id }, { $unset: { linktree: 1 } })
            log('commands', `Linktree: ${message.author.tag} removed theirs`)
            return message.reply('Linktree removed.')
        }

        const linktree = parseLinktree(args[0])
        if (!linktree) return message.reply(`"${args[0].slice(0, 100)}" isn't a valid Linktree username or link.`)
        await User.updateOne({ discordId: message.author.id }, { linktree })
        log('commands', `Linktree: ${message.author.tag} set theirs to ${linktree}`)
        return message.reply(`Linktree set to <https://linktr.ee/${linktree}>!`)
    },
}
