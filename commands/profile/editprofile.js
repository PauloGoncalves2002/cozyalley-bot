const { EmbedBuilder } = require('discord.js')
const User = require('../../models/user-schema')
const { prefix } = require('../../config')
const { memberColor } = require('../../lib/utils')
const { currentName } = require('../../lib/commandSettings')
const { FIELDS, fieldOf, isModMember, profileOf, editProfile } = require('../../lib/profile')

// !editprofile: edits a member's profile (gender, location, birthday, description, language,
// Linktree). Everyone edits their own; mods can edit anyone's. Also in the web panel (Perfil).
// Without a field it shows the current values and how to change them. !profile (about.js) is the
// one for seeing who someone is.

const MENTION = /^<@!?(\d{17,20})>$|^(\d{17,20})$/
const GENDERS = { m: 'Male', f: 'Female' }
const LANGUAGES = { pt: 'Português', en: 'English' }

function show(field, value) {
    if (value == null) return '-'
    if (field === 'gender') return GENDERS[value] ?? value
    if (field === 'language') return LANGUAGES[value] ?? value
    if (field === 'birthday') return value.split('-').reverse().join('-') // dd-mm-yyyy
    if (field === 'linktree') return `[${value}](https://linktr.ee/${value})`
    return String(value).slice(0, 1024)
}

function profileEmbed(member, profile, t) {
    return new EmbedBuilder()
        .setColor(memberColor(member))
        .setTitle(t('title', { member: member.displayName }))
        .setThumbnail(member.user.displayAvatarURL())
        .addFields(Object.entries(FIELDS).map(([key, { label }]) => ({ name: label, value: show(key, profile[key]), inline: key !== 'description' })))
}

const help = (mod) =>
    `Use \`${prefix}${currentName('editprofile')} <field> <value>\` to change yours (\`-\` removes it). Fields: ${Object.keys(FIELDS).map((f) => `\`${f}\``).join(', ')}.\n` +
    'Gender: M or F · Birthday: day-month-year, e.g. 30-12-2000 (once set, only a mod can change it) · Language: PT or EN.' +
    (mod ? `\nMods: \`${prefix}${currentName('editprofile')} @member <field> <value>\`.` : '')

module.exports = {
    description: "Edits your profile (gender, location, birthday, description, Linktree...). Mods can edit anyone's",
    usage: '[@user] [field] [value]',
    aliases: ['profileedit', 'editarperfil'],
    slash: {
        ephemeral: true,
        options: [
            { type: 'user', name: 'user', description: 'Whose profile (yours, if empty). Only mods can edit someone else' },
            { type: 'string', name: 'field', description: 'What to change', choices: Object.keys(FIELDS) },
            { type: 'string', name: 'value', description: 'The new value ("-" removes it)' },
        ],
    },
    texts: {
        notFound: "Couldn't find that member in the server.",
        bot: "Bots don't have a profile.",
        noSurveySelf: "You haven't started the welcome survey yet.",
        noSurvey: "{member} hasn't started the welcome survey yet.",
        unknownField: 'Unknown field "{field}". {help}',
        unchanged: 'Nothing changed: it already had that value.',
        updatedSelf: 'Your profile was updated.',
        updated: "{member}'s profile was updated.",
        title: '{member} - Profile',
    },
    run: async ({ message, args, t }) => {
        const mod = isModMember(message.member)
        let target = message.member
        const id = args[0]?.match(MENTION)?.slice(1).find(Boolean)
        if (id) {
            target = message.guild.members.cache.get(id) ?? (await message.guild.members.fetch(id).catch(() => null))
            if (!target) return message.reply(t('notFound'))
            args = args.slice(1)
        }
        if (target.user.bot) return message.reply(t('bot'))

        // No field: show the profile
        if (!args.length) {
            const userDb = await User.findOne({ discordId: target.id }).lean()
            if (!userDb) return message.reply(target.id === message.author.id ? t('noSurveySelf') : t('noSurvey', { member: target.displayName }))
            const editable = target.id === message.author.id || mod
            return message.reply({ embeds: [profileEmbed(target, profileOf(userDb), t)], content: editable ? help(mod) : undefined })
        }

        const field = fieldOf(args[0])
        if (!field) return message.reply(t('unknownField', { field: args[0].slice(0, 50), help: help(mod) }))
        const value = args.slice(1).join(' ')
        const result = await editProfile(target.id, { [field]: value }, { id: message.author.id, tag: message.author.tag, mod })
        if (!result.ok) return message.reply(result.error)
        if (!result.changed.length) return message.reply(t('unchanged'))
        const content = target.id === message.author.id ? t('updatedSelf') : t('updated', { member: target.displayName })
        return message.reply({ content, embeds: [profileEmbed(target, result.profile, t)] })
    },
}
