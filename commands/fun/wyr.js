const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType, EmbedBuilder, MessageFlags } = require('discord.js')
const config = require('../../config')
const { logError } = require('../../lib/utils')
const { pick, servers } = require('../../lib/games')

// "Preferias…?" (Would You Rather): a question from wyr.questions (editable in the web panel) and
// two buttons. Each member has one vote and can change it until the time (wyr.seconds) ends.

let lastQuestion = null

/** A random question, not the same as the last one when there are others. */
function nextQuestion(questions = config.wyr.questions) {
    const choices = questions.length > 1 ? questions.filter((q) => q !== lastQuestion) : questions
    lastQuestion = pick(choices)
    return lastQuestion
}

/** "███████░░░ 70%" */
function bar(votes, total) {
    const share = total ? votes / total : 0
    const full = Math.round(share * 10)
    return `${'█'.repeat(full)}${'░'.repeat(10 - full)} ${Math.round(share * 100)}%`
}

function embed(q, votes, { ended = false, endsAt } = {}) {
    const a = [...votes.values()].filter((v) => v === 'a').length
    const b = votes.size - a
    const lines = [`🅰️ **${q.a}**`, `🅱️ **${q.b}**`]
    if (ended) {
        lines.splice(1, 0, `${bar(a, votes.size)} (${a})`, '')
        lines.push(`${bar(b, votes.size)} (${b})`)
        const result = !votes.size ? 'Ninguém votou. 😶' : a === b ? 'Empate! 🤝' : `Ganhou a ${a > b ? '🅰️' : '🅱️'}!`
        lines.push('', result)
    } else lines.push('', `${votes.size} voto${votes.size === 1 ? '' : 's'} · acaba <t:${Math.floor(endsAt / 1000)}:R>`)
    return new EmbedBuilder().setColor(config.color).setTitle('🤔 Preferias…?').setDescription(lines.join('\n'))
}

function buttons(disabled = false) {
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('wyr:a').setEmoji('🅰️').setLabel('Esta').setStyle(ButtonStyle.Primary).setDisabled(disabled),
        new ButtonBuilder().setCustomId('wyr:b').setEmoji('🅱️').setLabel('Esta').setStyle(ButtonStyle.Danger).setDisabled(disabled),
    )
}

module.exports = {
    description: 'Preferias…? Uma pergunta com duas opções e votação por botões',
    aliases: ['preferias', 'wouldyourather'],
    run: async ({ message }) => {
        const cfg = config.wyr
        if (!cfg.enabled) return message.reply('O `wyr` está desligado de momento.')
        if (!cfg.questions?.length) return message.reply('Não há perguntas. Os mods podem acrescentá-las no painel web.')
        const guildId = message.guild.id
        const blocked = servers.blocked(guildId, 'wyr')
        if (blocked) return message.reply(blocked)
        servers.start(guildId, 'wyr')
        const q = nextQuestion(cfg.questions)
        const ms = cfg.seconds * 1000
        const endsAt = Date.now() + ms
        const votes = new Map() // user id -> 'a' | 'b'
        let poll
        try {
            poll = await message.reply({ embeds: [embed(q, votes, { endsAt })], components: [buttons()] })
        } catch (err) {
            servers.end(guildId, 'wyr', 0)
            throw err
        }

        const collector = poll.createMessageComponentCollector({ componentType: ComponentType.Button, time: ms })
        collector.on('collect', async (i) => {
            const choice = i.customId === 'wyr:a' ? 'a' : 'b'
            if (votes.get(i.user.id) === choice) {
                return i.reply({ content: 'Já votaste nessa.', flags: MessageFlags.Ephemeral }).catch(logError('!wyr: reply'))
            }
            votes.set(i.user.id, choice)
            await i.update({ embeds: [embed(q, votes, { endsAt })] }).catch(logError('!wyr: update'))
        })
        collector.on('end', () => {
            servers.end(guildId, 'wyr', cfg.cooldownSeconds)
            poll.edit({ embeds: [embed(q, votes, { ended: true })], components: [buttons(true)] }).catch(logError('!wyr: showing the result', { ignoreGone: true }))
        })
    },
    // for tests
    bar,
    nextQuestion,
}
