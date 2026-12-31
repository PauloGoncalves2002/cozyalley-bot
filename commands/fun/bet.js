const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType, EmbedBuilder, MessageFlags } = require('discord.js')
const config = require('../../config')
const rules = require('../../lib/xpRules')
const xpStore = require('../../lib/xpStore')
const { numberWithSpaces: n, logError, sleep } = require('../../lib/utils')
const { servers, recordGameXp, GAME_TEXTS } = require('../../lib/games')
const { textsFor } = require('../../lib/commandTexts')
const poker = require('../../lib/poker')

// A mini poker between several members: someone opens it with !bet (optionally inviting @people) and
// others join with a button. Each one puts the same XP in the pot (bet.amount, or a !daily when it's
// 0) and gets 2 cards only they can see; 3 cards are on the table. Everyone then chooses, once and
// in secret, to stay (paying the same again) or to fold (losing what they put in). The last 2 cards
// come out and the best hand of 5 takes the pot. Afterwards whoever wants presses "Double" and, with
// 2 or more, they play again for twice the stake, up to bet.maxDoubles times. Each round is saved at
// once as XP events, so the XP always matches what was shown.
// One bet at a time in the server, then bet.cooldownSeconds before the next.

const TEXTS = {
    ...GAME_TEXTS,
    notEnoughXp: 'You need at least {xp} XP to bet.',
    invited: '{members}, you were invited to the bet!',
    lobbyTitle: '🃏 Mini poker!',
    doubleTitle: '🎲 Double! Round {round}',
    opened: '**{host}** opened a table. **{xp} XP** each to get cards.',
    continue: 'Whoever wants to go on puts in **{xp} XP**.',
    howTo: 'You get 2 secret cards and there are 5 on the table. After seeing 3 of them, **stay** (+{xp} XP) or **fold**. The best hand takes the pot.',
    players: '**Players ({count}/{max}):**',
    noPlayers: '*(nobody yet)*',
    pot: '💰 Pot: **{xp} XP**',
    startsIn: '💰 Pot: **{xp} XP** · starts {when}',
    tableTitle: '🃏 Stay or fold?',
    tableHelp: 'Press **My cards** to see your hand. To **stay** costs {xp} XP more; if you **fold** you lose the {xp} XP you put in. Nobody sees your choice until the end.',
    tableEnds: '💰 Pot: **{xp} XP** · ends {when} (no answer = fold)',
    myCards: 'My cards',
    stay: 'Stay (+{xp} XP)',
    fold: 'Fold',
    yourCards: 'Your cards: **{cards}**\nOn the table: {table}\nFor now you have: **{hand}**',
    youStay: "You're staying in! 🤞",
    youFold: 'You folded.',
    alreadyChose: 'You already chose.',
    showTitle: '🃏 Showdown!',
    folded: 'folded',
    wins: '# 🏆 {winner} wins!',
    tie: '# 🤝 Tie: {winners}',
    withHand: 'With **{hand}**.',
    everyoneElseFolded: 'Everyone else folded.',
    nobodyTitle: 'Everyone folded',
    nobody: 'Nobody stayed, so everyone keeps their XP.',
    highCard: 'High card ({ranks})',
    pair: 'Pair ({ranks})',
    twoPair: 'Two pair ({ranks})',
    three: 'Three of a kind ({ranks})',
    straight: 'Straight ({ranks} high)',
    flush: 'Flush ({ranks} high)',
    fullHouse: 'Full house ({ranks})',
    four: 'Four of a kind ({ranks})',
    straightFlush: 'Straight flush ({ranks} high)',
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
const HIDDEN = '🎴' // a card face down
const REVEAL_MS = 2500 // between the last cards
const PLAYER_LIMIT = 20 // so the cards are enough and the table fits in a message

/** XP each player puts in to get cards in the first round: the setting, or a !daily when it's 0. */
const stakeOf = () => (config.bet.amount > 0 ? config.bet.amount : rules.DAILY_XP)
const maxPlayers = () => Math.min(config.bet.maxPlayers, PLAYER_LIMIT)
/** XP a player needs to play a round: the stake, plus the same again to stay. */
const needs = (stake) => stake * 2
const signed = (x) => (x > 0 ? `+${n(x)}` : x < 0 ? `−${n(-x)}` : '0')
const handText = (score) => {
    const { name, ranks } = poker.describe(score)
    return t(name, { ranks })
}
/** The table cards, the ones still to come face down. */
const tableText = (table, shown) => [...table.slice(0, shown).map(poker.cardText), ...Array(table.length - shown).fill(HIDDEN)].join('  ')

const button = (id, label, style, emoji, disabled = false) => {
    const b = new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style).setDisabled(disabled)
    return emoji ? b.setEmoji(emoji) : b
}
const row = (...buttons) => new ActionRowBuilder().addComponents(...buttons)
const ephemeral = (i, content) => i.reply({ content, flags: MessageFlags.Ephemeral }).catch(logError('!bet: reply'))

function lobbyEmbed(host, players, stake, endsAt, round) {
    const pot = stake * players.length
    const title = round === 0 ? t('lobbyTitle') : t('doubleTitle', { round: round + 1 })
    return new EmbedBuilder()
        .setColor(config.color)
        .setTitle(title)
        .setDescription([
            round === 0 ? t('opened', { host: host.displayName, xp: n(stake) }) : t('continue', { xp: n(stake) }),
            t('howTo', { xp: n(stake) }),
            '',
            t('players', { count: players.length, max: maxPlayers() }),
            players.map((m) => `• ${m.displayName}`).join('\n') || t('noPlayers'),
            '',
            t('startsIn', { xp: n(pot), when: `<t:${Math.floor(endsAt / 1000)}:R>` }),
        ].join('\n'))
}

/** Deals a round: 2 cards to each player and 5 to the table. */
function deal(players, stake, deck = poker.shuffledDeck()) {
    return { stake, seats: players.map((member, i) => ({ member, cards: deck.slice(i * 2, i * 2 + 2), choice: null })), table: deck.slice(players.length * 2, players.length * 2 + 5) }
}

/** The table while everyone chooses: who already did, but not what. */
function tableView({ seats, table, stake }, endsAt) {
    const embed = new EmbedBuilder()
        .setColor(config.color)
        .setTitle(t('tableTitle'))
        .setDescription([
            `# ${tableText(table, 3)}`,
            t('tableHelp', { xp: n(stake) }),
            '',
            seats.map((s) => `${s.choice ? '✅' : '⏳'} ${s.member.displayName}`).join('\n'),
            '',
            t('tableEnds', { xp: n(stake * seats.length), when: `<t:${Math.floor(endsAt / 1000)}:R>` }),
        ].join('\n'))
    const buttons = row(
        button('cards', t('myCards'), ButtonStyle.Primary, '🃏'),
        button('stay', t('stay', { xp: n(stake) }), ButtonStyle.Success),
        button('fold', t('fold'), ButtonStyle.Danger),
    )
    return { embeds: [embed], components: [buttons] }
}

/** Waits until everyone chose to stay or fold, or the time is up (no answer = fold). */
function choose(msg, game, endsAt) {
    const { seats, table } = game
    const updates = [] // finished before going on, so a late one can't bring the buttons back
    return new Promise((resolve) => {
        const collector = msg.createMessageComponentCollector({ componentType: ComponentType.Button, time: Math.max(endsAt - Date.now(), 1000) })
        collector.on('collect', async (i) => {
            try {
                const seat = seats.find((s) => s.member.id === i.user.id)
                if (!seat) return ephemeral(i, t('notIn'))
                if (i.customId === 'cards') {
                    const flop = table.slice(0, 3)
                    return ephemeral(i, t('yourCards', { cards: poker.cardsText(seat.cards), table: poker.cardsText(flop), hand: handText(poker.bestScore([...seat.cards, ...flop])) }))
                }
                if (!['stay', 'fold'].includes(i.customId)) return await i.deferUpdate() // a late click on "Join"
                if (seat.choice) return ephemeral(i, t('alreadyChose'))
                seat.choice = i.customId
                const done = seats.every((s) => s.choice)
                const update = i.update(tableView(game, endsAt)).catch(logError('!bet: choice'))
                updates.push(update)
                await update
                if (done) collector.stop('done')
                await i.followUp({ content: t(seat.choice === 'stay' ? 'youStay' : 'youFold'), flags: MessageFlags.Ephemeral }).catch(logError('!bet: reply'))
            } catch (err) {
                console.error('!bet: a button failed:', err)
            }
        })
        collector.on('end', async () => {
            for (const s of seats) s.choice ??= 'fold'
            await Promise.all(updates)
            resolve()
        })
    })
}

/** Who won a round, with what, and the XP each seat wins or loses. null when nobody stayed. */
function outcome({ seats, table, stake }) {
    const staying = seats.filter((s) => s.choice === 'stay')
    if (!staying.length) return null
    const scores = staying.map((s) => poker.bestScore([...s.cards, ...table]))
    const best = poker.winnersOf(scores)
    const winners = best.map((i) => staying[i])
    const paid = seats.map((s) => (s.choice === 'stay' ? stake * 2 : stake))
    const xp = poker.settle(paid, winners.map((s) => seats.indexOf(s)))
    return { winners, hand: staying.length > 1 ? scores[best[0]] : null, xp }
}

/** The hands of who stayed, with `shown` cards on the table. */
function showEmbed({ seats, table, stake }, shown) {
    const pot = seats.reduce((sum, s) => sum + (s.choice === 'stay' ? stake * 2 : stake), 0)
    const line = (s) => {
        if (s.choice !== 'stay') return `▫️ ${s.member.displayName}: ${t('folded')}`
        return `👉 **${s.member.displayName}**: ${poker.cardsText(s.cards)} · ${handText(poker.bestScore([...s.cards, ...table.slice(0, shown)]))}`
    }
    return new EmbedBuilder()
        .setColor(shown === table.length ? GOLD : GREY)
        .setTitle(t('showTitle'))
        .setDescription([`# ${tableText(table, shown)}`, seats.map(line).join('\n'), '', t('pot', { xp: n(pot) })].join('\n'))
}

function resultEmbed({ seats, table }, { winners, hand, xp }, totals, round) {
    const names = winners.map((s) => s.member.displayName).join(', ')
    const line = (s, i) => {
        // The cards of a hand won without a showdown stay secret, as in real poker
        const cards = s.choice !== 'stay' ? t('folded') : hand ? poker.cardsText(s.cards) : ''
        return `${winners.includes(s) ? '🏆' : '❌'} ${s.member.displayName}${cards && ` (${cards})`}: ${signed(xp[i])} XP`
    }
    const lines = [
        winners.length > 1 ? t('tie', { winners: names }) : t('wins', { winner: names }),
        hand ? t('withHand', { hand: handText(hand) }) : t('everyoneElseFolded'),
        ...(hand ? ['', poker.cardsText(table)] : []),
        '',
        ...seats.map(line),
    ]
    if (round > 0) lines.push('', t('betTotal'), totalsText(totals))
    return new EmbedBuilder().setColor(GOLD).setThumbnail(winners[0].member.displayAvatarURL()).setDescription(lines.join('\n'))
}

/** Players who have the XP for a round (the others are told and left out). */
async function withXp(players, stake) {
    const ok = []
    const out = []
    for (const m of players) ((await xpStore.getXp(m.id)).totalXp >= needs(stake) ? ok : out).push(m)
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
                if (players.length >= maxPlayers()) return ephemeral(i, t('full'))
                if (i.user.bot) return ephemeral(i, t('noBots'))
                if ((await xpStore.getXp(i.user.id)).totalXp < needs(stake)) return ephemeral(i, t('notEnoughToJoin', { xp: n(needs(stake)) }))
                players.push(i.member ?? (await msg.guild.members.fetch(i.user.id)))
                await update(i)
                if (players.length >= maxPlayers() || (!first && players.length === allowed.size)) collector.stop('full')
            } catch (err) {
                console.error('!bet: a button failed:', err)
            }
        })
        collector.on('end', () => resolve())
    })
}

const totalsText = (totals) => [...totals.values()].sort((a, b) => b.xp - a.xp).map((t) => `${t.member.displayName}: ${signed(t.xp)} XP`).join('\n')

module.exports = {
    description: 'Opens a mini poker for XP: 2 secret cards each, stay or fold, and the best hand takes the pot',
    usage: '[@invited]',
    texts: TEXTS,
    aliases: ['poker', 'aposta', 'apostar', 'desafio', 'sorteio'],
    slash: { options: [{ type: 'user', name: 'invite', description: 'Someone to ping (anyone can join)' }] },
    run: async ({ message }) => {
        const cfg = config.bet
        const { guild } = message
        const host = message.member
        const blocked = servers.blocked(guild.id, 'aposta', { t })
        if (blocked) return message.reply(blocked)
        let stake = stakeOf()
        if ((await xpStore.getXp(host.id)).totalXp < needs(stake)) return message.reply(t('notEnoughXp', { xp: n(needs(stake)) }))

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
                const note = out.length ? t('leftOut', { members: out.map((m) => m.displayName).join(', ') }) : ''
                const show = (what, view) => msg.edit({ content: note, components: [], allowedMentions: { parse: [] }, ...view }).catch(logError(`!bet: ${what}`, { ignoreGone: true }))

                const game = deal(playing, stake)
                const endsAt = Date.now() + cfg.decideSeconds * 1000
                const chosen = choose(msg, game, endsAt) // listening before the buttons are there
                await show('table', tableView(game, endsAt))
                await chosen

                const result = outcome(game)
                if (!result) {
                    const embed = new EmbedBuilder().setColor(GREY).setTitle(t('nobodyTitle')).setDescription(t('nobody'))
                    if (lobby.round > 0) embed.addFields({ name: t('betTotalField'), value: totalsText(totals) })
                    await show('result', { embeds: [embed] })
                    return
                }
                // The showdown: the hands, then the last two cards one by one
                if (result.hand) {
                    for (let shown = 3; shown <= game.table.length; shown++) {
                        await show('showdown', { embeds: [showEmbed(game, shown)] })
                        await sleep(REVEAL_MS)
                    }
                }

                // The XP first, then the result, so what's shown is what was saved
                for (const [i, m] of playing.entries()) {
                    const xp = result.xp[i]
                    if (xp !== 0) await recordGameXp(m, 'aposta', xp)
                    totals.set(m.id, { member: m, xp: (totals.get(m.id)?.xp ?? 0) + xp })
                }
                const winners = result.winners.map((s) => s.member)
                await show('result', { content: `🎉 ${winners.join(' ')}`, embeds: [resultEmbed(game, result, totals, lobby.round)], allowedMentions: { users: winners.map((m) => m.id) } })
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
    deal,
    outcome,
}
