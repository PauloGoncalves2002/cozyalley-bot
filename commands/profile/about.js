const { EmbedBuilder } = require('discord.js')
const User = require('../../models/user-schema')
const { prefix } = require('../../config')
const { getMember, getAge, memberColor } = require('../../lib/utils')
const { fieldOf } = require('../../lib/profile')
const { currentName } = require('../../lib/commandSettings')
const { execute } = require('../../lib/commandHandler')
const xpStore = require('../../lib/xpStore')
const names = require('../../lib/names')

const GENDERS = { m: 'Male', f: 'Female' }
const date = (d) => (d ? new Date(d).toLocaleDateString('en-GB') : 'unknown')

// !profile: who someone is. It was called !about, so its settings in the panel are kept under
// "about" (and "profile" is the old id of !editprofile, see lib/commandSettings.js).

/** The words of an edit written the old way ("!profile [@member] <field> <value>"), or null. */
function editArgs(args) {
    const [field, value] = /^(<@!?\d{17,20}>|\d{17,20})$/.test(args[0] ?? '') ? args.slice(1) : args
    return value && fieldOf(field) ? args : null
}

module.exports = {
    editArgs, // exported for tests
    id: 'about',
    name: 'profile',
    description: 'Shows who a member is (age, location, description, who invited them...)',
    usage: '[user]',
    aliases: ['perfil', 'about', 'sobre'],
    slash: { options: [{ type: 'user', name: 'user', description: 'Whose profile to show (yours, if empty)' }] },
    texts: {
        notFound: 'Couldn\'t find a member called "{name}" in the server.',
        bot: "You can't do that with bots...",
        noSurvey: "{member} hasn't completed the welcome survey yet.",
        infoTitle: '{member} - Profile',
        editHint: 'Change it with {command}',
        noDescription: 'nothing yet',
    },
    run: async ({ client, message, args, t }) => {
        const member = getMember(message, args.join(' '))
        // Editing used to be here too: pass it on to !editprofile, with that command's own settings
        const edit = !member && editArgs(args)
        const command = edit && [...client.commands.values()].find((c) => c.id === 'editprofile')
        if (command) return execute({ client, command, message, args: edit })
        if (!member) return message.reply({ content: t('notFound', { name: args.join(' ') }), allowedMentions: { parse: [] } })
        if (member.user.bot) return message.reply(t('bot'))

        const userDb = await User.findOne({ discordId: member.id })
        if (!userDb) return message.reply(t('noSurvey', { member: member.displayName }))

        const invites = await xpStore.getInvites(member.id)
        const shown = await names.who(message.client, [invites.inviter, userDb.accFrom]) // people who left: by name

        const age = getAge(userDb.birthday)
        const info = new EmbedBuilder()
            .setColor(memberColor(member))
            .setTitle(t('infoTitle', { member: member.displayName }))
            .setThumbnail(member.user.displayAvatarURL())
            .addFields(
                { name: 'Gender:', value: GENDERS[userDb.gender] ?? 'unknown', inline: true },
                { name: 'Age:', value: age === undefined ? 'unknown' : `${age} (${date(userDb.birthday)})`, inline: true },
                { name: 'Location:', value: userDb.local || 'unknown', inline: true },
                {
                    name: 'Linktr.ee:',
                    value: userDb.linktree ? `[${userDb.linktree}](https://linktr.ee/${userDb.linktree})` : 'unknown',
                    inline: true,
                },
                { name: 'Member since:', value: date(userDb.firstJoin), inline: true },
                { name: 'Invited by:', value: invites.inviter ? shown.get(invites.inviter) ?? `<@${invites.inviter}>` : '-', inline: true },
                { name: 'About me:', value: (userDb.description || t('noDescription')).slice(0, 1024) },
            )
        if (userDb.accFrom) info.addFields({ name: 'Secondary account of:', value: shown.get(userDb.accFrom) ?? `<@${userDb.accFrom}>` })

        if (member.id === message.author.id) info.setFooter({ text: t('editHint', { command: `${prefix}${currentName('editprofile')}` }) })

        return message.channel.send({ embeds: [info], allowedMentions: { parse: [] } })
    },
}
