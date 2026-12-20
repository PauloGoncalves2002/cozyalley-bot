const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType, EmbedBuilder, MessageFlags } = require('discord.js')
const config = require('../../config')
const rules = require('../../lib/xpRules')
const xpStore = require('../../lib/xpStore')
const { numberWithSpaces: n, logError, sleep } = require('../../lib/utils')
const { servers, recordGameXp, GAME_TEXTS } = require('../../lib/games')
const { textsFor } = require('../../lib/commandTexts')

// A bet between several members: someone opens it with !bet (optionally inviting @people),
// others join with a button, and once the time is up (or the host starts it) a draw with a bit of
// suspense picks one winner, who takes the whole pot. Each player bets the same XP (bet.amount, or
// a !daily when it's 0). Afterwards whoever wants presses "Dobrar" and, with 2 or more, they play
// again for twice the stake ("Double"), up to bet.maxDoubles times. Each draw is saved at once as XP events
// (+ for the winner, - for each other player), so the XP always matches what was shown.
// One bet at a time in the server, then bet.cooldownSeconds before the next.

const TEXTS = {
    ...GAME_TEXTS,
    notEnoughXp: 'You need at least {xp} XP to bet.',
    invited: '{members}, you were invited to the bet!',
    lobbyTitle: '🎲 Bet open!',
    doubleTitle: '🎲 Double! Round {round}',
    opened: '**{host}** opened a bet of **{xp} XP** per person.',
    continue: 'Whoever wants to go on bets **{xp} XP**.',
    rules: 'When the time is up, a draw picks **one winner who takes the whole pot**.',
    players: '**Players ({count}/{max}):**',
    noPlayers: '*(nobody yet)*',
    pot: '💰 Pot: **{xp} XP**',
    startsIn: '💰 Pot: **{xp} XP** · starts {when}',
    drawing: '🎰 Drawing…',
    drawn: '🎰 And the winner is…',
    wins: '# 🏆 {winner} wins!',
    prize: 'Takes the pot: **+{xp} XP** ({count} × {stake}).',
    betTotal: '**Bet total:**',
    betTotalField: 'Bet total',
    join: 'Join',
    leave: 'Leave',
    startNow: 'Start now',
    double: 'Double ({xp} XP)',
    stop: 'Stop',
    onlyHost: 'Only who opened the bet can start it.',
    needTwo: 'You need at least 2 players.',
    notIn: "You're not in this bet.",
    notGoingOn: "Ok, you're not going on.",
    hostStays: 'You opened the bet, so you stay in it. 😉',
    alreadyIn: "You're already in the bet.",
    alreadyDoubled: 'You already pressed Double.',
    onlyLastRound: "Only last round's players can double.",
    full: 'The bet is full.',
    noBots: "Bots don't bet.",
    notEnoughToJoin: 'You need at least {xp} XP to join.',
    cancelledTitle: 'Bet cancelled',
    endedTitle: 'Bet over',
    cancelled: 'Nobody else joined, so the bet was cancelled.',
    ended: 'Fewer than 2 people wanted to double, so the bet is over.',
    leftOut: 'Left out for not having enough XP: {members}',
    doubleAsk: '{members}, want to double? Press **Double** to play for {xp} XP.',
}
const t = textsFor('bet', TEXTS)

const GOLD = 0xf1c40f
const GREY = 0x99aab5

/** XP each player bets in the first round: the setting, or a !daily when it's 0. */
const stakeOf = () => (config.bet.amount > 0 ? config.bet.amount : rules.DAILY_XP)

const button = (id, label, style, emoji, disabled = false) => {
    const b = new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style).setDisabled(disabled)
    return emoji ? b.setEmoji(emoji) : b
}
const row = (...buttons) => new ActionRowBuilder().addComponents(...buttons)
const ephemeral = (i, content) => i.reply({ content, flags: MessageFlags.Ephemeral }).catch(logError('!bet: reply'))

/** The steps of the draw: names lit up one after the other, slowing down, ending on the winner. */
function spinSteps(count, winnerIndex) {
    const steps = Math.min(Math.max(7, count + 3), 12) // 7 to 12 steps, about 10 to 20 seconds
    const start = (((winnerIndex - (steps - 1)) % count) + count) % count // so the last step is the winner
    return Array.from({ length: steps }, (_, i) => (start + i) % count)
}

/** The delay before each step of the draw: fast at first, slower at the end (Discord allows ~5 edits per 5 s). */
const stepDelay = (i, total) => 1100 + Math.round(1400 * (i / Math.max(total - 1, 1)) ** 2)

function lobbyEmbed(host, players, stake, endsAt, round) {
    const pot = stake * players.length
    const title = round === 0 ? t('lobbyTitle') : t('doubleTitle', { round: round + 1 })
    return new EmbedBuilder()
        .setColor(config.color)
        .setTitle(title)
        .setDescription([
            round === 0 ? t('opened', { host: host.displayName, xp: n(stake) }) : t('continue', { xp: n(stake) }),
            t('rules'),
            '',
            t('players', { count: players.length, max: config.bet.maxPlayers }),
            players.map((m) => `• ${m.displayName}`).join('\n') || t('noPlayers'),
            '',
            t('startsIn', { xp: n(pot), when: `<t:${Math.floor(endsAt / 1000)}:R>` }),
        ].join('\n'))
}

function spinEmbed(players, lit, stake, last) {
    return new EmbedBuilder()
        .setColor(last ? GOLD : GREY)
        .setTitle(last ? t('drawn') : t('drawing'))
        .setDescription([
            players.map((m, i) => (i === lit ? `👉 **${m.displayName}** 👈` : `▫️ ${m.displayName}`)).join('\n'),
            '',
            t('pot', { xp: n(stake * players.length) }),
        ].join('\n'))
}

function resultEmbed(winner, players, stake, totals, round) {
    const prize = stake * (players.length - 1)
    const fmt = (x) => (x > 0 ? `+${n(x)}` : x < 0 ? `−${n(-x)}` : '0')
    const lines = [
        t('wins', { winner: winner.displayName }),
        t('prize', { xp: n(prize), count: players.length - 1, stake: n(stake) }),
        '',
        ...players.filter((m) => m !== winner).map((m) => `❌ ${m.displayName}: −${n(stake)} XP`),
    ]
    if (round > 0) {
        lines.push('', t('betTotal'), ...[...totals].sort((a, b) => b[1].xp - a[1].xp).map(([, t]) => `${t.member.displayName}: ${fmt(t.xp)} XP`))
    }
    return new EmbedBuilder().setColor(GOLD).setThumbnail(winner.displayAvatarURL()).setDescription(lines.join('\n'))
}

/** Players who still have `stake` XP (the others are told and left out). */
async function withXp(players, stake) {
    const ok = []
    const out = []
    for (const m of players) ((await xpStore.getXp(m.id)).totalXp >= stake ? ok : out).push(m)
    return { ok, out }
}

/** The lobby message: who's in, the pot and the buttons. */
function lobbyView({ host, players, stake, round, endsAt }) {
    const buttons =
        round === 0
            ? row(button('join', t('join'), ButtonStyle.Success, '🎟️'), button('leave', t('leave'), ButtonStyle.Secondary), button('go', t('startNow'), ButtonStyle.Primary, '▶️', players.length < 2))
            : row(button('join', t('double', { xp: n(stake) }), ButtonStyle.Success, '🎲'), button('leave', t('stop'), ButtonStyle.Secondary))
    return { embeds: [lobbyEmbed(host, players, stake, endsAt, round)], components: [buttons] }
}

/**
 * Collects players on the lobby message until its time ends, the room is full or the host starts.
 * In the first round anyone may join; later, only last round's players (`allowed`), with "Double".
 */
function gather(msg, lobby) {
    const { host, players, stake, round, allowed, endsAt } = lobby
    const first = round === 0
    const update = (i) => i.update(lobbyView(lobby))
    return new Promise((resolve) => {
        const collector = msg.createMessageComponentCollector({ componentType: ComponentType.Button, time: Math.max(endsAt - Date.now(), 1000) })
        collector.on('collect', async (i) => {
            try {
                const inside = players.some((m) => m.id === i.user.id)
                if (i.customId === 'go') {
                    if (i.user.id !== host.id) return ephemeral(i, t('onlyHost'))
                    if (players.length < 2) return ephemeral(i, t('needTwo'))
                    await i.deferUpdate()
                    return collector.stop('go')
                }
                if (i.customId === 'leave') {
                    if (!inside) return ephemeral(i, first ? t('notIn') : t('notGoingOn'))
                    if (first && i.user.id === host.id) return ephemeral(i, t('hostStays'))
                    players.splice(players.findIndex((m) => m.id === i.user.id), 1)
                    return update(i)
                }
                // Join / Double
                if (inside) return ephemeral(i, first ? t('alreadyIn') : t('alreadyDoubled'))
                if (!first && !allowed.has(i.user.id)) return ephemeral(i, t('onlyLastRound'))
                if (players.length >= config.bet.maxPlayers) return ephemeral(i, t('full'))
                if (i.user.bot) return ephemeral(i, t('noBots'))
                if ((await xpStore.getXp(i.user.id)).totalXp < stake) return ephemeral(i, t('notEnoughToJoin', { xp: n(stake) }))
                players.push(i.member ?? (await msg.guild.members.fetch(i.user.id)))
                await update(i)
                if (players.length >= config.bet.maxPlayers || (!first && players.length === allowed.size)) collector.stop('full')
            } catch (err) {
                console.error('!bet: a button failed:', err)
            }
        })
        collector.on('end', () => resolve())
    })
}

const totalsText = (totals) => [...totals.values()].sort((a, b) => b.xp - a.xp).map((t) => `${t.member.displayName}: ${t.xp > 0 ? '+' : t.xp < 0 ? '−' : ''}${n(Math.abs(t.xp))} XP`).join('\n')

module.exports = {
    description: 'Opens an XP bet: whoever wants joins and a draw decides who takes the pot',
    usage: '[@invited]',
    texts: TEXTS,
    aliases: ['aposta', 'apostar', 'desafio', 'sorteio'],
    slash: { options: [{ type: 'user', name: 'invite', description: 'Someone to ping (anyone can join)' }] },
    run: async ({ message }) => {
        const cfg = config.bet
        const { guild } = message
        const host = message.member
        const blocked = servers.blocked(guild.id, 'aposta', { t })
        if (blocked) return message.reply(blocked)
        let stake = stakeOf()
        if ((await xpStore.getXp(host.id)).totalXp < stake) return message.reply(t('notEnoughXp', { xp: n(stake) }))

        servers.start(guild.id, 'aposta')
        let played = false
        try {
            const invited = [...(message.mentions.members?.values() ?? [])].filter((m) => m.id !== host.id && !m.user.bot)
            let lobby = { host, players: [host], stake, round: 0, endsAt: Date.now() + cfg.joinSeconds * 1000 }
            let msg = await message.reply({
                ...lobbyView(lobby),
                content: invited.length ? t('invited', { members: invited.join(' ') }) : '',
                allowedMentions: { users: invited.map((m) => m.id) },
            })
            const totals = new Map() // id -> { member, xp } over every round

            for (;;) {
                await gather(msg, lobby)
                const { ok: playing, out } = await withXp(lobby.players, stake)
                if (playing.length < 2) {
                    const first = lobby.round === 0
                    const embed = new EmbedBuilder()
                        .setColor(GREY)
                        .setTitle(first ? t('cancelledTitle') : t('endedTitle'))
                        .setDescription(first ? t('cancelled') : t('ended'))
                    if (!first) embed.addFields({ name: t('betTotalField'), value: totalsText(totals) })
                    await msg.edit({ content: '', embeds: [embed], components: [] }).catch(logError('!bet: update', { ignoreGone: true }))
                    return
                }
                played = true
                const winnerIndex = Math.floor(Math.random() * playing.length)
                const winner = playing[winnerIndex]

                // The draw: a light goes round the names and slows down until it stops on the winner
                const note = out.length ? t('leftOut', { members: out.map((m) => m.displayName).join(', ') }) : ''
                const steps = spinSteps(playing.length, winnerIndex)
                for (let i = 0; i < steps.length; i++) {
                    await msg.edit({ content: note, embeds: [spinEmbed(playing, steps[i], stake, i === steps.length - 1)], components: [], allowedMentions: { parse: [] } }).catch(logError('!bet: draw', { ignoreGone: true }))
                    await sleep(stepDelay(i, steps.length))
                }

                // The XP first, then the result, so what's shown is what was saved
                const prize = stake * (playing.length - 1)
                await recordGameXp(winner, 'aposta', prize)
                for (const m of playing) if (m !== winner) await recordGameXp(m, 'aposta', -stake)
                for (const m of playing) {
                    const t = totals.get(m.id) ?? { member: m, xp: 0 }
                    t.xp += m === winner ? prize : -stake
                    totals.set(m.id, t)
                }
                await msg.edit({ content: `🎉 ${winner}`, embeds: [resultEmbed(winner, playing, stake, totals, lobby.round)], components: [], allowedMentions: { users: [winner.id] } }).catch(logError('!bet: result', { ignoreGone: true }))
                if (lobby.round >= cfg.maxDoubles) return

                // "Double": a new message under the result, for this round's players only
                stake *= 2
                lobby = { host, players: [], stake, round: lobby.round + 1, allowed: new Set(playing.map((m) => m.id)), endsAt: Date.now() + cfg.joinSeconds * 1000 }
                msg = await message.channel.send({ ...lobbyView(lobby), content: t('doubleAsk', { members: playing.join(' '), xp: n(stake) }), allowedMentions: { users: playing.map((m) => m.id) } })
            }
        } finally {
            servers.end(guild.id, 'aposta', played ? cfg.cooldownSeconds : 0)
        }
    },
    // for tests
    stakeOf,
    spinSteps,
    stepDelay,
}
