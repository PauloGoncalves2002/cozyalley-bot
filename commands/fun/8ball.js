const config = require('../../config')
const { stableRandom, servers } = require('../../lib/games')

// The magic ball: Sim or Não, rarely Complicado. The answer depends only on who asks and the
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

/** 'Sim', 'Não' or 'Complicado' for this member and question. */
function answer(userId, question, complicatedChance = config.eightBall.complicatedChance) {
    const r = stableRandom(`${userId}:${normalize(question)}`)
    if (r * 100 < complicatedChance) return 'Complicado'
    // The rest split evenly between Sim and Não
    const rest = (r * 100 - complicatedChance) / (100 - complicatedChance)
    return rest < 0.5 ? 'Sim' : 'Não'
}

const EMOJI = { Sim: '✅', Não: '❌', Complicado: '🤔' }

module.exports = {
    description: 'A bola mágica responde Sim ou Não à tua pergunta',
    usage: '<pergunta>',
    aliases: ['bola', 'bolamagica', 'poligrafo'],
    run: async ({ message, text }) => {
        if (!config.eightBall.enabled) return message.reply('O `8ball` está desligado de momento.')
        const question = text.trim()
        if (!normalize(question)) return message.reply(`Faz uma pergunta, por exemplo: \`${config.prefix}8ball vou ganhar hoje?\``)
        const blocked = servers.blocked(message.guild.id, '8ball', { exclusive: false })
        if (blocked) return message.reply(blocked)
        servers.end(message.guild.id, '8ball', config.eightBall.cooldownSeconds) // the server-wide cooldown starts now
        const result = answer(message.author.id, question)
        return message.reply({ content: `🎱 ${EMOJI[result]} **${result}.**`, allowedMentions: { repliedUser: false } })
    },
    // for tests
    answer,
    normalize,
}
