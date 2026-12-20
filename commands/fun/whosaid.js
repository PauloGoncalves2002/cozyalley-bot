const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, ComponentType, EmbedBuilder, MessageFlags, PermissionFlagsBits, SnowflakeUtil } = require('discord.js')
const config = require('../../config')
const { numberWithSpaces: n, logError } = require('../../lib/utils')
const { servers, pick, recordGameXp, GAME_TEXTS } = require('../../lib/games')
const { fetchAllMembers } = require('../../lib/members')

// "Quem disse?": the bot shows an old message from one of the chats with XP (config.xpChannels),
// medium or long only (whoSaid.minLength), and four names. The first to press the right name wins
// whoSaid.reward XP; everyone gets one guess, and the author can't play (unless whoSaid.authorCanPlay).

const DAY = 86_400_000
const ATTEMPTS = 8
const OPTIONS = 4

const LINK = /https?:\/\//i
const ONLY_MENTIONS_OR_EMOJI = /^(?:\s|<a?:\w+:\d+>|<[@#][!&]?\d+>)*$/

/** Whether a message is a good one to guess: a member's, long enough, plain text. */
// What Discord shows instead of the messages of suspended or deleted accounts
const REMOVED = /message[s]? (?:was |were )?removed from a (?:suspended|deleted) account|mensage(?:m|ns) (?:removida|apagada)s? de uma conta (?:suspensa|eliminada|apagada)/i
const isRemoved = (msg) => REMOVED.test(msg.content ?? '') || /^deleted_user_/i.test(msg.author?.username ?? '') || msg.author?.username === 'Deleted User'

function usable(msg, { minLength, members, hideRemoved = config.whoSaid.hideRemoved }) {
    if (msg.author.bot || msg.system || !msg.content) return false
    if (hideRemoved && isRemoved(msg)) return false
    const text = msg.content.trim()
    if (text.length < minLength || text.startsWith(config.prefix)) return false
    if (LINK.test(text) || ONLY_MENTIONS_OR_EMOJI.test(text)) return false
    return members.has(msg.author.id) // still in the server, so their name can be a button
}

/** The text channels a message can come from: the chats with XP the bot can read. */
function sourceChannels(guild) {
    const me = guild.members.me
    return Object.keys(config.xpChannels)
        .map((id) => guild.channels.cache.get(id))
        .filter((c) => c && c.type === ChannelType.GuildText && c.permissionsFor(me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory]))
}

/** A random old message that's good to guess, or null after a few tries. */
async function findMessage(guild, cfg) {
    const channels = sourceChannels(guild)
    if (!channels.length) return null
    const members = guild.members.cache
    const newest = Date.now() - cfg.minAgeDays * DAY
    for (let i = 0; i < ATTEMPTS; i++) {
        const channel = pick(channels)
        const oldest = channel.createdTimestamp
        if (oldest >= newest) continue
        const at = oldest + Math.random() * (newest - oldest)
        const around = SnowflakeUtil.generate({ timestamp: Math.floor(at) }).toString()
        const batch = await channel.messages.fetch({ around, limit: 100 }).catch(() => null)
        if (!batch?.size) continue
        const good = [...batch.values()].filter((m) => m.createdTimestamp <= newest && usable(m, { minLength: cfg.minLength, members }))
        if (good.length) return { msg: pick(good), batch }
    }
    return null
}

/** The four names: the author and three others, from the same conversation when possible. */
function optionsFor(msg, batch, guild) {
    const others = new Set()
    for (const m of batch.values()) if (!m.author.bot && m.author.id !== msg.author.id && guild.members.cache.has(m.author.id)) others.add(m.author.id)
    const pool = [...others].sort(() => Math.random() - 0.5)
    if (pool.length < OPTIONS - 1) {
        const rest = [...guild.members.cache.values()].filter((m) => !m.user.bot && m.id !== msg.author.id && !others.has(m.id)).sort(() => Math.random() - 0.5)
        pool.push(...rest.slice(0, OPTIONS - 1 - pool.length).map((m) => m.id))
    }
    return [msg.author.id, ...pool.slice(0, OPTIONS - 1)].sort(() => Math.random() - 0.5)
}

/** The quote, as a block quote, cut to fit. */
function quote(text) {
    const clipped = text.length > 1500 ? `${text.slice(0, 1499)}…` : text
    return clipped.split('\n').map((line) => `> ${line}`).join('\n')
}

const nameOf = (guild, id, t) => (guild.members.cache.get(id)?.displayName ?? t('someone')).slice(0, 80)

module.exports = {
    description: 'Guess who wrote an old message of the server and win XP',
    aliases: ['quemdisse', 'quemfoi'],
    texts: {
        ...GAME_TEXTS,
        notFound: "I couldn't find a good message to guess. Try again in a bit.",
        title: '🕵️ Who said it?',
        question: '{quote}\n\nIn {channel}, {date}. You have **{seconds} seconds**, one guess each.',
        prize: ' The first to get it right wins **{xp} XP**.',
        someone: 'Someone',
        isAuthor: "You wrote this, so you can't play. 🤫",
        guessed: 'You already made your guess.',
        wrong: 'Wrong! ❌',
        answer: 'It was **{author}**, in {channel}, {date}. [See the message]({url})',
        winner: '🏆 {winner} got it first!',
        winnerXp: '🏆 {winner} got it first and wins **{xp} XP**!',
        nobodyRight: 'Nobody got it right. 😅',
        nobodyAnswered: 'Nobody answered in time.',
    },
    run: async ({ message, t }) => {
        const cfg = config.whoSaid
        const { guild } = message
        const blocked = servers.blocked(guild.id, 'quemdisse', { t })
        if (blocked) return message.reply(blocked)

        servers.start(guild.id, 'quemdisse')
        let played = false
        try {
            await fetchAllMembers(guild).catch(() => null) // so every author still here can be a button
            const found = await findMessage(guild, cfg)
            if (!found) return message.reply(t('notFound'))
            played = true
            const { msg, batch } = found
            const options = optionsFor(msg, batch, guild)
            const date = `<t:${Math.floor(msg.createdTimestamp / 1000)}:D>`

            const question = new EmbedBuilder()
                .setColor(config.color)
                .setTitle(t('title'))
                .setDescription(t('question', { quote: quote(msg.content), channel: msg.channel, date, seconds: cfg.seconds }) + (cfg.reward ? t('prize', { xp: n(cfg.reward) }) : ''))
            const row = (disabled = false, reveal = false) =>
                new ActionRowBuilder().addComponents(
                    options.map((id) =>
                        new ButtonBuilder()
                            .setCustomId(`who:${id}`)
                            .setLabel(nameOf(guild, id, t))
                            .setStyle(reveal && id === msg.author.id ? ButtonStyle.Success : ButtonStyle.Secondary)
                            .setDisabled(disabled),
                    ),
                )
            const game = await message.reply({ embeds: [question], components: [row()], allowedMentions: { parse: [] } })

            const guessed = new Set()
            let winner = null
            await new Promise((resolve) => {
                const collector = game.createMessageComponentCollector({ componentType: ComponentType.Button, time: cfg.seconds * 1000 })
                collector.on('collect', async (i) => {
                    const reply = (content) => i.reply({ content, flags: MessageFlags.Ephemeral }).catch(logError('!quemdisse: reply'))
                    if (i.user.id === msg.author.id && !cfg.authorCanPlay) return reply(t('isAuthor'))
                    if (guessed.has(i.user.id)) return reply(t('guessed'))
                    guessed.add(i.user.id)
                    if (i.customId !== `who:${msg.author.id}`) return reply(t('wrong'))
                    winner = i.member ?? (await guild.members.fetch(i.user.id))
                    collector.stop('won')
                    await i.deferUpdate().catch(logError('!quemdisse: deferUpdate'))
                })
                collector.on('end', () => resolve())
            })

            const author = msg.member ?? guild.members.cache.get(msg.author.id)
            const lines = [quote(msg.content), '', t('answer', { author: author?.displayName ?? msg.author.username, channel: msg.channel, date, url: msg.url }), '']
            if (winner) {
                if (cfg.reward) await recordGameXp(winner, 'quemdisse', cfg.reward)
                lines.push(cfg.reward ? t('winnerXp', { winner, xp: n(cfg.reward) }) : t('winner', { winner }))
            } else lines.push(guessed.size ? t('nobodyRight') : t('nobodyAnswered'))
            const result = EmbedBuilder.from(question).setDescription(lines.join('\n')).setColor(winner ? 0x57f287 : 0x99aab5)
            await game.edit({ embeds: [result], components: [row(true, true)], allowedMentions: { parse: [] } }).catch(logError('!quemdisse: showing the answer', { ignoreGone: true }))
        } finally {
            servers.end(guild.id, 'quemdisse', played ? cfg.cooldownSeconds : 0) // no cooldown when no message was found
        }
    },
    // for tests
    usable,
}
