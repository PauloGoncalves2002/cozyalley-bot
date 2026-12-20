const config = require('../../config')
const { stableRandom, servers, GAME_TEXTS } = require('../../lib/games')

// The magic ball: yes or no, rarely "it's complicated". The answer depends only on who asks and the
// question (written any way: case, accents and punctuation don't matter), so asking again gives
// the same answer.

/** The question reduced to its words, so "É verdade?" and "e verdade" are the same question. */
const normalize = (text) =>
    text
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()

/** 'yes', 'no' or 'complicated' (the names of the texts) for this member and question. */
function answer(userId, question, complicatedChance = config.eightBall.complicatedChance) {
    const r = stableRandom(`${userId}:${normalize(question)}`)
    if (r * 100 < complicatedChance) return 'complicated'
    // The rest split evenly between yes and no
    const rest = (r * 100 - complicatedChance) / (100 - complicatedChance)
    return rest < 0.5 ? 'yes' : 'no'
}

/** The question as the member wrote it (line breaks and spacing kept), from the message itself when there is one. */
function original(message, fallback) {
    if (message.isInteraction) return fallback
    const raw = message.content.trim().replace(/^\S+\s*/, '') // drop "!8ball"
    return raw || fallback
}

/** The question as a quote, cut to fit. */
function quote(text) {
    const clipped = text.length > 300 ? `${text.slice(0, 299)}…` : text
    return clipped.split('\n').map((line) => `> ${line}`).join('\n')
}

const EMOJI = { yes: '✅', no: '❌', complicated: '🤔' }

module.exports = {
    description: 'The magic ball answers your question with yes or no',
    usage: '<question>',
    aliases: ['bola', 'bolamagica', 'poligrafo'],
    texts: {
        ...GAME_TEXTS,
        noQuestion: 'Ask a question, for example: `{prefix}8ball will I win today?`',
        answer: '{question}\n🎱 {emoji} **{answer}.**',
        yes: 'Yes',
        no: 'No',
        complicated: "It's complicated",
    },
    run: async ({ message, text, t }) => {
        const question = text.trim()
        if (!normalize(question)) return message.reply(t('noQuestion', { prefix: config.prefix }))
        const blocked = servers.blocked(message.guild.id, '8ball', { exclusive: false, t })
        if (blocked) return message.reply(blocked)
        servers.end(message.guild.id, '8ball', config.eightBall.cooldownSeconds) // the server-wide cooldown starts now
        const result = answer(message.author.id, question)
        return message.reply({ content: t('answer', { question: quote(original(message, question)), emoji: EMOJI[result], answer: t(result) }), allowedMentions: { parse: [], repliedUser: false } })
    },
    // for tests
    answer,
    normalize,
    original,
    quote,
}
