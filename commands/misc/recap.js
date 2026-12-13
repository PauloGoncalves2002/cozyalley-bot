const { EmbedBuilder } = require('discord.js')
const User = require('../../models/user-schema')
const config = require('../../config')
const recapStore = require('../../lib/recapStore')
const plexStore = require('../../lib/plexStore')
const { panelRole } = require('../../lib/web/discordAuth')
const { memberColor } = require('../../lib/utils')

// /recap: a member's yearly recap (lib/recap.js) in short, with the link to the whole thing in the
// web panel. Also turns the recap DM on 1 January on or off for them (/recap dm:on | dm:off).

const TEXT = {
    pt: {
        title: (y, name, self) => (self ? `O teu ${y} na CozyAlley` : `O ${y} de ${name} na CozyAlley`),
        messages: 'Mensagens',
        calls: 'Horas em call',
        days: 'Dias ativos',
        streak: 'Maior sequência',
        buddy: 'Dupla do ano',
        channel: 'Canal favorito',
        position: 'No servidor',
        topCall: (n) => `Top ${n}% em call`,
        topMsgs: (n) => `Top ${n}% em mensagens`,
        link: (url) => `**[Vê o recap completo no painel](${url})**: introdução, gráficos e imagem para partilhar.`,
        noLink: 'O recap completo está na aba Recap do painel.',
        none: (y, name, self) => (self ? `Não há recap de ${y} para ti (sem atividade nesse ano).` : `Não há recap de ${y} para ${name}.`),
        closed: (y) => `O recap de ${y} abre a ${config.recap.openDay} de dezembro às ${config.recap.openHour}h. Até lá! 👀`,
        off: 'O recap está desligado.',
        onlyMods: 'Só os mods podem ver o recap de outros membros.',
        dmOn: 'Feito: vais receber o recap por DM a 1 de janeiro. 📬',
        dmOff: 'Feito: não vais receber o recap por DM. Continua disponível com `/recap` e no painel.',
        days_: (n) => `${n} dias`,
        partial: 'O ano ainda não acabou: os números vão mudando.',
        plex: 'Plex',
        plexValue: (h, show) => `${h} h vistas${show ? ` · série do ano: ${show}` : ''}`,
        noSurvey: 'Primeiro acaba o questionário de boas-vindas. 🙂',
    },
    en: {
        title: (y, name, self) => (self ? `Your ${y} at CozyAlley` : `${name}'s ${y} at CozyAlley`),
        messages: 'Messages',
        calls: 'Hours in calls',
        days: 'Active days',
        streak: 'Longest streak',
        buddy: 'Call buddy of the year',
        channel: 'Favourite channel',
        position: 'In the server',
        topCall: (n) => `Top ${n}% in calls`,
        topMsgs: (n) => `Top ${n}% in messages`,
        link: (url) => `**[See your whole recap in the panel](${url})**: intro, charts and an image to share.`,
        noLink: 'Your whole recap is in the Recap tab of the web panel.',
        none: (y, name, self) => (self ? `There's no ${y} recap for you (no activity that year).` : `There's no ${y} recap for ${name}.`),
        closed: (y) => `The ${y} recap opens on December ${config.recap.openDay} at ${config.recap.openHour}:00. Stay tuned! 👀`,
        off: 'The recap is switched off.',
        onlyMods: "Only mods can see other members' recaps.",
        dmOn: "Done: you'll get your recap by DM on 1 January. 📬",
        dmOff: "Done: you won't get the recap by DM. It's still here with `/recap` and in the panel.",
        days_: (n) => `${n} days`,
        partial: "The year isn't over yet: the numbers keep changing.",
        plex: 'Plex',
        plexValue: (h, show) => `${h} h watched${show ? ` · series of the year: ${show}` : ''}`,
        noSurvey: 'Finish the welcome survey first. 🙂',
    },
}

/** The year, member and DM switch from the command's words, in any order: "2025", "@someone", "dm off". */
function parseArgs(args) {
    const out = { year: null, member: null, dm: null }
    for (const arg of args) {
        const word = arg.toLowerCase()
        if (/^\d{4}$/.test(word)) out.year = Number(word)
        else if (/^(<@!?)?\d{17,20}>?$/.test(arg)) out.member = arg.match(/\d{17,20}/)[0]
        else if (word === 'on' || word === 'off') out.dm = word
    }
    return out
}

const fmt = (n, lang) => Math.round(n).toLocaleString(lang === 'pt' ? 'pt-PT' : 'en-US')

module.exports = {
    description: 'Your yearly recap (messages, calls, call buddy...) with the link to the whole thing',
    usage: '[year] [@member] [dm on|off]',
    aliases: ['wrapped', 'resumo'],
    slash: {
        options: [
            { type: 'integer', name: 'ano', description: 'Which year (the latest, if empty)', min: 2015, max: 2100 },
            { type: 'user', name: 'membro', description: "Whose recap (mods only; you, if empty)" },
            { type: 'string', name: 'dm', description: 'Get the recap by DM on 1 January?', choices: ['on', 'off'] },
        ],
    },
    run: async ({ message, args }) => {
        const userDb = await User.findOne({ discordId: message.author.id }, { primaryLanguage: 1, rank: 1 }).lean()
        const lang = userDb?.primaryLanguage === 'pt' ? 'pt' : 'en'
        const t = TEXT[lang]
        if (!config.recap.enabled) return message.reply(t.off)
        const { year: askedYear, member: askedMember, dm } = parseArgs(args)

        if (dm) {
            if (!userDb) return message.reply(t.noSurvey)
            await User.updateOne({ discordId: message.author.id }, { $set: { recapDm: dm === 'on' } })
            return message.reply(dm === 'on' ? t.dmOn : t.dmOff)
        }

        const isMod = message.member && panelRole(message.member, config.roles.mod) === 'mod'
        if (askedMember && askedMember !== message.author.id && !isMod) return message.reply(t.onlyMods)
        const targetId = askedMember ?? message.author.id
        const target = await message.guild.members.fetch(targetId).catch(() => null)
        const name = target?.displayName ?? targetId
        const self = targetId === message.author.id

        const now = recapStore.serverNow()
        // The latest year that is open (the current one from the end of December)
        const year = askedYear ?? (recapStore.isOpen(now.year) ? now.year : now.year - 1)
        if (!recapStore.isOpen(year) && !isMod) return message.reply(t.closed(year))

        const recap = await recapStore.recapOf(targetId, year)
        const plexLink = await plexStore.linkOf(targetId).catch(() => null)
        const plex = plexLink ? await plexStore.recapOf(plexLink._id, year).catch(() => null) : null
        const plexField = plex && !plex.unavailable && { name: `🍿 ${t.plex}`, value: t.plexValue(fmt(plex.ms / 3_600_000, lang), plex.shows[0]?.title ?? null) }
        if (!recap && plexField) {
            const url = recapStore.panelUrl(year)
            const embed = new EmbedBuilder()
                .setColor(target ? memberColor(target) : config.color)
                .setTitle(t.title(year, name, self))
                .setDescription([url ? t.link(url) : t.noLink, plex.partial ? `-# ${t.partial}` : null].filter(Boolean).join('\n'))
                .addFields(plexField)
            if (url) embed.setURL(url)
            return message.reply({ embeds: [embed], allowedMentions: { parse: [] } })
        }
        if (!recap) return message.reply({ content: t.none(year, name, self), allowedMentions: { parse: [] } })

        const partner = recap.partners[0]
        const partnerName = partner ? (await message.guild.members.fetch(partner.id).catch(() => null))?.displayName ?? null : null
        const top = recap.position.call.top <= recap.position.messages.top ? t.topCall(recap.position.call.top) : t.topMsgs(recap.position.messages.top)
        const url = recapStore.panelUrl(year)
        const embed = new EmbedBuilder()
            .setColor(target ? memberColor(target) : config.color)
            .setTitle(t.title(year, name, self))
            .setDescription([url ? t.link(url) : t.noLink, recap.partial ? `-# ${t.partial}` : null].filter(Boolean).join('\n'))
            .addFields(
                { name: t.messages, value: fmt(recap.messages, lang), inline: true },
                { name: t.calls, value: `${fmt(recap.callMs / 3_600_000, lang)} h`, inline: true },
                { name: t.days, value: String(recap.activeDays), inline: true },
                { name: t.streak, value: t.days_(recap.streak), inline: true },
                { name: t.position, value: top, inline: true },
                { name: t.channel, value: recap.channels[0] ? recapStore.channelName(recap.channels[0].key) : '—', inline: true },
            )
        if (partnerName) embed.addFields({ name: t.buddy, value: `${partnerName} · ${fmt(partner.ms / 3_600_000, lang)} h` })
        if (plexField) embed.addFields(plexField)
        if (target) embed.setThumbnail(target.user.displayAvatarURL())
        if (url) embed.setURL(url)
        return message.reply({ embeds: [embed], allowedMentions: { parse: [] } })
    },
    parseArgs,
}
