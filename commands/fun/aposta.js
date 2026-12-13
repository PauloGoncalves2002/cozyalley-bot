const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType, EmbedBuilder, MessageFlags } = require('discord.js')
const config = require('../../config')
const rules = require('../../lib/xpRules')
const xpStore = require('../../lib/xpStore')
const { numberWithSpaces: n, logError } = require('../../lib/utils')
const { cooldowns, waitText, recordGameXp } = require('../../lib/games')

// A bet between two members: !aposta @pessoa challenges someone, who accepts with a button. A coin
// flip picks the winner, who takes the stake from the other (bet.amount, or a !daily's 100 XP when
// it's 0). Afterwards both can press "Dobrar": when both do, they flip again for twice the stake,
// up to bet.maxDoubles times. Each flip is saved at once as two XP events (+ for the winner, - for
// the loser), so the XP always matches what was shown.

const cooldown = cooldowns()
const playing = new Set() // members in a bet still open (one at a time each)

/** XP of the first flip: the setting, or a !daily when it's 0. */
const stakeOf = () => (config.bet.amount > 0 ? config.bet.amount : rules.DAILY_XP)

const coloured = (color) => new EmbedBuilder().setColor(color ?? config.color)

const row = (...buttons) => new ActionRowBuilder().addComponents(...buttons)
const button = (id, label, style, emoji) => {
    const b = new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style)
    return emoji ? b.setEmoji(emoji) : b
}

/** Whether both members still have `stake` XP. Returns the one who doesn't, or null. */
async function shortOf(ids, stake) {
    for (const id of ids) if ((await xpStore.getXp(id)).totalXp < stake) return id
    return null
}

/** Waits for button presses on `msg` until `onPress` returns true or `ms` pass with nobody pressing. */
function buttonsOn(msg, ms, onPress) {
    return new Promise((resolve) => {
        const collector = msg.createMessageComponentCollector({ componentType: ComponentType.Button, idle: ms })
        collector.on('collect', async (i) => {
            try {
                if (await onPress(i)) collector.stop('done')
            } catch (err) {
                console.error('!aposta: a button failed:', err)
                collector.stop('error')
            }
        })
        collector.on('end', (_, reason) => resolve(reason))
    })
}

const notYours = (i) => i.reply({ content: `Esta aposta não é tua. Usa \`${config.prefix}aposta @pessoa\` para desafiares alguém.`, flags: MessageFlags.Ephemeral }).catch(logError('!aposta: reply'))

module.exports = {
    description: 'Desafia alguém para uma aposta de XP numa moeda ao ar (o vencedor leva o XP do outro)',
    usage: '<@pessoa>',
    aliases: ['apostar', 'bet', 'coinflip', 'desafio'],
    slash: { options: [{ type: 'user', name: 'pessoa', description: 'Quem desafias', required: true }] },
    run: async ({ message }) => {
        const cfg = config.bet
        if (!cfg.enabled) return message.reply('A `aposta` está desligada de momento.')
        const challenger = message.member
        const opponent = message.mentions.members?.first()
        const stake = stakeOf()
        if (!opponent) return message.reply(`Desafia alguém: \`${config.prefix}aposta @pessoa\`. Cada um aposta ${n(stake)} XP e quem ganhar a moeda ao ar leva o do outro.`)
        if (opponent.id === challenger.id) return message.reply('Não podes apostar contra ti próprio. 😅')
        if (opponent.user.bot) return message.reply('Os bots não apostam XP.')

        for (const m of [challenger, opponent]) {
            if (playing.has(m.id)) return message.reply(`${m.id === challenger.id ? 'Ainda tens' : `${m.displayName} ainda tem`} uma aposta a decorrer.`)
        }
        const left = cooldown.left(challenger.id)
        if (left) return message.reply(`Calma! Podes voltar a apostar daqui a ${waitText(left)}.`)
        const poor = await shortOf([challenger.id, opponent.id], stake)
        if (poor) return message.reply(poor === challenger.id ? `Precisas de pelo menos ${n(stake)} XP para apostar.` : `${opponent.displayName} não tem ${n(stake)} XP para apostar.`)

        const players = [challenger, opponent]
        for (const m of players) playing.add(m.id)
        try {
            // 1. The challenge: only the opponent can accept or refuse
            const seconds = cfg.acceptSeconds
            const challenge = await message.reply({
                content: `${opponent}`,
                embeds: [coloured().setTitle('🪙 Desafio de aposta').setDescription(`**${challenger.displayName}** desafia **${opponent.displayName}** para uma moeda ao ar a **${n(stake)} XP**.\n🪙 Cara: ${challenger.displayName} · Coroa: ${opponent.displayName}\nQuem ganhar leva o XP do outro. Tens ${seconds} segundos para aceitar.`)],
                components: [row(button('accept', 'Aceitar', ButtonStyle.Success, '✅'), button('refuse', 'Recusar', ButtonStyle.Danger))],
                allowedMentions: { users: [opponent.id] },
            })
            let accepted = null
            const reason = await buttonsOn(challenge, seconds * 1000, async (i) => {
                if (i.user.id === challenger.id && i.customId === 'refuse') {
                    accepted = false
                    await i.update({ content: '', embeds: [coloured(0x99aab5).setTitle('Desafio cancelado').setDescription(`${challenger.displayName} cancelou o desafio.`)], components: [] })
                    return true
                }
                if (i.user.id !== opponent.id) return void (await notYours(i))
                accepted = i.customId === 'accept'
                if (!accepted) await i.update({ content: '', embeds: [coloured(0x99aab5).setTitle('Desafio recusado').setDescription(`${opponent.displayName} recusou a aposta.`)], components: [] })
                else await i.deferUpdate()
                return true
            })
            if (!accepted) {
                if (reason === 'idle') await challenge.edit({ content: '', embeds: [coloured(0x99aab5).setTitle('Desafio expirado').setDescription(`${opponent.displayName} não respondeu a tempo.`)], components: [] }).catch(logError('!aposta: closing the challenge', { ignoreGone: true }))
                return
            }
            cooldown.start(challenger.id, cfg.cooldownMinutes * 60_000)

            // 2. Flips: the first, then "Dobrar" while both want and can
            let current = stake
            let round = 0
            const totals = new Map(players.map((m) => [m.id, 0]))
            for (;;) {
                const poorNow = round > 0 && (await shortOf(players.map((m) => m.id), current))
                if (poorNow) {
                    await challenge.edit({ embeds: [coloured().setTitle('Aposta terminada').setDescription(`${players.find((m) => m.id === poorNow).displayName} já não tem ${n(current)} XP para dobrar.\n\n${summary(players, totals)}`)], components: [] }).catch(logError('!aposta: update'))
                    return
                }
                const winner = players[Math.random() < 0.5 ? 0 : 1]
                const loser = players.find((m) => m !== winner)
                await recordGameXp(winner, 'aposta', current)
                await recordGameXp(loser, 'aposta', -current)
                totals.set(winner.id, totals.get(winner.id) + current)
                totals.set(loser.id, totals.get(loser.id) - current)
                round++

                const canDouble = round <= cfg.maxDoubles
                const lines = [`🪙 Saiu **${winner === challenger ? 'cara' : 'coroa'}**: **${winner.displayName}** ganha **${n(current)} XP** a ${loser.displayName}!`]
                if (round > 1) lines.push('', summary(players, totals))
                if (canDouble) lines.push('', `Dobrar? Se os dois carregarem em **Dobrar**, a próxima moeda vale **${n(current * 2)} XP** (${round}/${cfg.maxDoubles + 1}).`)
                await challenge.edit({
                    content: '',
                    embeds: [coloured(0x57f287).setTitle(round === 1 ? '🪙 Moeda ao ar' : `🪙 Dobrar (${round - 1}/${cfg.maxDoubles})`).setDescription(lines.join('\n'))],
                    components: canDouble ? [row(button('double', `Dobrar (${n(current * 2)} XP)`, ButtonStyle.Success, '🎲'), button('stop', 'Parar', ButtonStyle.Secondary))] : [],
                }).catch(logError('!aposta: update'))
                if (!canDouble) return

                // Both must press "Dobrar"; either can stop
                const wants = new Set()
                let stopped = null
                const end = await buttonsOn(challenge, seconds * 1000, async (i) => {
                    const player = players.find((m) => m.id === i.user.id)
                    if (!player) return void (await notYours(i))
                    if (i.customId === 'stop') {
                        stopped = player
                        await i.deferUpdate()
                        return true
                    }
                    if (wants.has(player.id)) return void (await i.reply({ content: 'Já carregaste em Dobrar. Falta o outro.', flags: MessageFlags.Ephemeral }).catch(logError('!aposta: reply')))
                    wants.add(player.id)
                    if (wants.size === 2) {
                        await i.deferUpdate()
                        return true
                    }
                    const other = players.find((m) => m.id !== player.id)
                    await i.reply({ content: `${player} quer dobrar para ${n(current * 2)} XP. ${other}, carregas em **Dobrar**?`, allowedMentions: { users: [other.id] } })
                    return false
                })
                if (wants.size < 2) {
                    const why = stopped ? `${stopped.displayName} parou a aposta.` : end === 'idle' ? 'Não dobraram a tempo.' : 'Aposta terminada.'
                    await challenge.edit({ embeds: [coloured().setTitle('Aposta terminada').setDescription(`${why}\n\n${summary(players, totals)}`)], components: [] }).catch(logError('!aposta: update'))
                    return
                }
                current *= 2
            }
        } finally {
            for (const m of players) playing.delete(m.id)
        }
    },
    // for tests
    stakeOf,
}

/** "Fulano: +200 XP · Sicrano: -200 XP" */
function summary(players, totals) {
    const fmt = (x) => (x > 0 ? `+${n(x)}` : x < 0 ? `-${n(-x)}` : '0')
    return `**Resultado:** ${players.map((m) => `${m.displayName} ${fmt(totals.get(m.id))} XP`).join(' · ')}`
}
