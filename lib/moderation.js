const { EmbedBuilder } = require('discord.js')
const { isDev } = require('../config')
const log = require('./logRoutes')

/** In dev mode everything is posted in the channel the command came from, never in public channels. */
const outputChannel = (message, channelId) => (isDev ? message.channel : message.guild.channels.cache.get(channelId))

/**
 * Posts a moderation log embed where `type` goes (Configurações → Logs e arquivos). In dev mode,
 * in the command's channel instead. Returns the messages sent.
 */
async function postLog(message, type, embed) {
    if (!log.hasChannels(type)) return []
    if (isDev) return [await message.channel.send({ embeds: [embed] })]
    return log.post(type, { embeds: [embed] }, message.guild)
}
const { replyTemp } = require('./utils')
const xpStore = require('./xpStore')

/** Resolves the member targeted by a mod command (mention or ID). */
const getTarget = (message, arg) => message.mentions.members.first() || message.guild.members.cache.get(arg)

/**
 * Shared flow for !award and !warn: saves the record, logs it in the mod log and
 * announces it publicly.
 */
async function giveXpRecord({ message, args, Model, byField, verb, color, publicChannelId, t }) {
    const [, xpArg] = args
    const reason = args.slice(2).join(' ')
    const xp = Number(xpArg)

    if (!args[0]) return message.reply(t('noUser'))
    if (!xpArg || !Number.isFinite(xp) || xp <= 0) return message.reply(t('noXp'))
    if (!reason) return message.reply(t('noReason'))

    const target = getTarget(message, args[0])
    if (!target) return message.reply(t('notFound'))
    if (target.id === message.author.id) return message.reply(t('self'))

    await new Model({ discordId: target.id, [byField]: message.member.id, reason, xp, timestamp: new Date() }).save()
    xpStore.invalidate()
    log.console('modXp', `Moderation: ${target.user.tag} (${target.id}) ${verb} ${xp} XP by ${message.author.tag} - ${reason}`)

    const logEmbed = new EmbedBuilder()
        .setColor(color)
        .setThumbnail(target.user.displayAvatarURL())
        .setFooter({ text: message.member.displayName, iconURL: message.author.displayAvatarURL() })
        .setTimestamp()
        .setDescription(
            [
                `**> User ${verb}:** ${target} (${target.id})`,
                `**> ${verb[0].toUpperCase() + verb.slice(1)} by:** ${message.member} (${message.member.id})`,
                `**> XP amount:** ${xp}`,
                `**> Why:** ${reason}`,
            ].join('\n'),
        )
    await postLog(message, 'modXp', logEmbed)

    const announcement = new EmbedBuilder()
        .setTitle(t('announceTitle'))
        .setColor(color)
        .setTimestamp()
        .setThumbnail(target.user.displayAvatarURL())
        .setFooter({ text: message.guild.name, iconURL: message.guild.iconURL() ?? undefined })
        .addFields(
            { name: target.user.tag, value: t('announceBy', { mod: message.author.tag }) },
            { name: t('announceXp'), value: String(xp), inline: true },
            { name: t('announceReason'), value: reason.slice(0, 1024), inline: true },
        )
    await outputChannel(message, publicChannelId)?.send({ embeds: [announcement] })

    return message.reply(t('done'))
}

/** Shared flow for !ban and !kick. */
async function removeMember({ message, args, action, t }) {
    const past = action === 'ban' ? 'banned' : 'kicked'
    const reason = args.slice(1).join(' ')
    if (message.deletable) await message.delete()

    if (!args[0]) return replyTemp(message, t('noUser'))
    if (!reason) return replyTemp(message, t('noReason'))

    const target = getTarget(message, args[0])
    if (!target) return replyTemp(message, t('notFound'))
    if (target.id === message.author.id) return replyTemp(message, t('self'))
    if (!(action === 'ban' ? target.bannable : target.kickable)) return replyTemp(message, t('cant'))

    try {
        if (action === 'ban') await target.ban({ reason })
        else await target.kick(reason)
    } catch (err) {
        console.error(`Moderation: ${message.author.tag} couldn't ${action} ${target.user.tag}: ${err.message}`)
        return replyTemp(message, `${t('cant')} ${err.message}`)
    }
    log.console('moderation', `Moderation: ${target.user.tag} (${target.id}) ${past} by ${message.author.tag} - ${reason}`)

    const embed = new EmbedBuilder()
        .setColor('#ff0000')
        .setThumbnail(target.user.displayAvatarURL())
        .setFooter({ text: message.member.displayName, iconURL: message.author.displayAvatarURL() })
        .setTimestamp()
        .setDescription(
            [
                `**> User ${past}:** ${target} (${target.id})`,
                `**> ${past[0].toUpperCase() + past.slice(1)} by:** ${message.member} (${message.member.id})`,
                `**> Why:** ${reason}`,
            ].join('\n'),
        )
    // Not posted in any log channel (or none worked): the mod still sees it went through, where they ran the command
    const posted = await postLog(message, 'moderation', embed)
    return posted[0] ?? message.channel.send({ embeds: [embed] })
}

module.exports = { giveXpRecord, removeMember }
