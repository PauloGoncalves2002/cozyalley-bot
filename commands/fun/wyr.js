const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType, EmbedBuilder, MessageFlags } = require('discord.js')
const config = require('../../config')
const { logError } = require('../../lib/utils')
const { pick, servers, GAME_TEXTS } = require('../../lib/games')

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

function embed(t, q, votes, { ended = false, endsAt } = {}) {
    const a = [...votes.values()].filter((v) => v === 'a').length
    const b = votes.size - a
    const lines = [`🅰️ **${q.a}**`, `🅱️ **${q.b}**`]
    if (ended) {
        lines.splice(1, 0, `${bar(a, votes.size)} (${a})`, '')
        lines.push(`${bar(b, votes.size)} (${b})`)
        const result = !votes.size ? t('noVotes') : a === b ? t('tie') : t('won', { option: a > b ? '🅰️' : '🅱️' })
        lines.push('', result)
    } else lines.push('', t(votes.size === 1 ? 'oneVote' : 'votes', { count: votes.size, ends: `<t:${Math.floor(endsAt / 1000)}:R>` }))
    return new EmbedBuilder().setColor(config.color).setTitle(t('title')).setDescription(lines.join('\n'))
}

function buttons(t, disabled = false) {
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('wyr:a').setEmoji('🅰️').setLabel(t('button')).setStyle(ButtonStyle.Primary).setDisabled(disabled),
        new ButtonBuilder().setCustomId('wyr:b').setEmoji('🅱️').setLabel(t('button')).setStyle(ButtonStyle.Danger).setDisabled(disabled),
    )
}

module.exports = {
    description: 'Would you rather…? A question with two options and voting with buttons',
    aliases: ['preferias', 'wouldyourather'],
    texts: {
        ...GAME_TEXTS,
        noQuestions: 'There are no questions. Mods can add them in the web panel.',
        title: '🤔 Would you rather…?',
        button: 'This one',
        oneVote: '{count} vote · ends {ends}',
        votes: '{count} votes · ends {ends}',
        noVotes: 'Nobody voted. 😶',
        tie: "It's a tie! 🤝",
        won: '{option} wins!',
        already: 'You already voted for that one.',
    },
    run: async ({ message, t }) => {
        const cfg = config.wyr
        if (!cfg.questions?.length) return message.reply(t('noQuestions'))
        const guildId = message.guild.id
        const blocked = servers.blocked(guildId, 'wyr', { t })
        if (blocked) return message.reply(blocked)
        servers.start(guildId, 'wyr')
        const q = nextQuestion(cfg.questions)
        const ms = cfg.seconds * 1000
        const endsAt = Date.now() + ms
        const votes = new Map() // user id -> 'a' | 'b'
        let poll
        try {
            poll = await message.reply({ embeds: [embed(t, q, votes, { endsAt })], components: [buttons(t)] })
        } catch (err) {
            servers.end(guildId, 'wyr', 0)
            throw err
        }

        const collector = poll.createMessageComponentCollector({ componentType: ComponentType.Button, time: ms })
        collector.on('collect', async (i) => {
            const choice = i.customId === 'wyr:a' ? 'a' : 'b'
            if (votes.get(i.user.id) === choice) {
                return i.reply({ content: t('already'), flags: MessageFlags.Ephemeral }).catch(logError('!wyr: reply'))
            }
            votes.set(i.user.id, choice)
            await i.update({ embeds: [embed(t, q, votes, { endsAt })] }).catch(logError('!wyr: update'))
        })
        collector.on('end', () => {
            servers.end(guildId, 'wyr', cfg.cooldownSeconds)
            poll.edit({ embeds: [embed(t, q, votes, { ended: true })], components: [buttons(t, true)] }).catch(logError('!wyr: showing the result', { ignoreGone: true }))
        })
    },
    // for tests
    bar,
    nextQuestion,
}
