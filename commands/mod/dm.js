const { PermissionFlagsBits } = require('discord.js')
const { prefix } = require('../../config')
const { replyTemp, logError } = require('../../lib/utils')
const { trySendDm } = require('../../lib/memberDms')

// Sends a DM to a member as the bot. Like every DM the bot sends, it is copied to the DM log
// channel and noted in the bot log, with the mod who sent it (lib/dmLog.js).

const NOT_SENT = {
    closed: (tag) => `${tag} doesn't accept DMs from the bot (DMs closed or the bot is blocked).`,
    'server-dms-off': (tag) =>
        `${tag} turned off DMs from this server (User Settings → Privacy & Safety, or the server's Privacy Settings → "Direct Messages"), so Discord won't deliver it.`,
}

/** The text after the member, line breaks kept (args lose them). */
function dmText(message, args) {
    if (message.isInteraction) return args.slice(1).join(' ')
    return message.content.slice(prefix.length).trim().replace(/^\S+\s+\S+[^\S\n]*\n?/, '').trim()
}

module.exports = {
    description: 'Sends a DM to a member as the bot (copied to the DM log)',
    usage: '<@user> <text>',
    slash: {
        ephemeral: true,
        options: [
            { type: 'user', name: 'user', description: 'Who gets the DM', required: true },
            { type: 'string', name: 'text', description: 'What the DM says', required: true },
        ],
    },
    permissions: [PermissionFlagsBits.Administrator],
    dmText,
    run: async ({ message, args }) => {
        // The text is private: take the command out of the channel
        await message.delete?.().catch(logError("dm: couldn't delete the command", { ignoreGone: true }))
        const id = args[0]?.match(/^<@!?(\d{17,20})>$|^(\d{17,20})$/)?.slice(1).find(Boolean)
        const member = message.mentions.members.first() ?? (id && (await message.guild.members.fetch(id).catch(() => null)))
        if (!member) return replyTemp(message, `Who? Use \`${prefix}dm <@user> <text>\`.`)
        if (member.user.bot) return replyTemp(message, "Bots don't read DMs.")

        const attachments = [...(message.attachments?.values() ?? [])].map((a) => a.url)
        const text = [dmText(message, args), ...attachments].filter(Boolean).join('\n')
        if (!text) return replyTemp(message, 'Nothing to send?')
        if (text.length > 2000) return replyTemp(message, `Too long: ${text.length}/2000 characters.`)

        const { sent, reason } = await trySendDm(member.user, text, { guild: message.guild, kind: 'mod', by: message.author })
        console.log(`Moderation: ${message.author.tag} ${sent ? 'sent a DM to' : `couldn't DM (${reason})`} ${member.user.tag}`)
        return replyTemp(message, sent ? `✅ DM sent to ${member.user.tag}.` : `❌ ${NOT_SENT[reason](member.user.tag)}`)
    },
}
