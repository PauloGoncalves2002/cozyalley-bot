const { AttachmentBuilder, ChannelType, Events, PermissionFlagsBits } = require('discord.js')
const User = require('../models/user-schema')
const { categories, channels, roles } = require('../config')
const { sleep, getAge } = require('../lib/utils')
const { syncRank } = require('../lib/xp')

// New members get a private "welcome-survey" channel (its topic is their user ID)
// and answer 5 questions. `surveyProgress` stores which question they are on.

const PERMS = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory]
const code = (text) => `\`\`\`${text}\`\`\``

const TEXT = {
    pt: {
        languageSet: 'Português definido como idioma principal!',
        skipped: 'Pergunta saltada ...',
        skipHint: code('Escreve "S" para saltar a pergunta'),
        questions: {
            1: ['**Qual é o teu género? (2/5)**', code('Escreve "M" para masculino \nEscreve "F" para feminino')],
            2: ['**De onde és? (3/5)**', code('Escreve <País, Cidade> ou <País>'), 'Ex: "Portugal, Lisboa"'],
            3: ['**Quando nasceste? (4/5)**', code('Escreve <mm-dd-aaaa> ou <mm/dd/aaaa>'), 'Ex: "12-30-2000"'],
            4: ['**Faz um breve resumo em que te descrevas, tenta mostrar o que tens de diferente dos outros (5/5)**'],
        },
        genderSet: { f: 'Género definido como feminino!', m: 'Género definido como masculino!' },
        invalidOption: (c) => `"${c}" não se encontra nas opções disponíveis!`,
        localSet: (c) => `Localização definida como "${c}"!`,
        invalidDate: (c) => `"${c}" não é uma data válida!`,
        birthdaySet: (d) => `Data de nascimento definida como "${d}"!`,
        descriptionSet: 'Descrição definida!',
        done: (gender) => [`**Pronto, está tudo! Bem vind${gender === 'f' ? 'a' : 'o'} ao CozyAlley!**`, code('Escreve qualquer coisa para acabar')],
        jokes: ['qualquer coisa', 'qualquer coisa para acabar', 'qualquer coisa pra acabar'],
        jokeReply: (c) => [' hahaha muito engraçado ', ' Mods, olhem-me este ', ` escreveu literalmente "${c}" `],
    },
    en: {
        languageSet: 'English has been set as your main language!',
        skipped: 'Question skipped...',
        skipHint: code('Type "S" to skip the question'),
        questions: {
            1: ["**What's your gender? (2/5)**", code('Type "M" for male \nType "F" for female')],
            2: ['**Where are you from? (3/5)**', code('Type <Country, City> or <Country>'), 'Ex: "England, London"'],
            3: ["**What's your birthday? (4/5)**", code('Type <mm-dd-yyyy> or <mm/dd/yyyy>'), 'Ex: "12-30-2000"'],
            4: ['**Write a small text talking about yourself, try to show what makes you different from the others (5/5)**'],
        },
        genderSet: { f: 'Your gender has been set as female!', m: 'Your gender has been set as male!' },
        invalidOption: (c) => `"${c}" isn't available as an option!`,
        localSet: (c) => `Your location has been set as "${c}"!`,
        invalidDate: (c) => `"${c}" isn't a valid date!`,
        birthdaySet: (d) => `Your birthday has been set as "${d}"!`,
        descriptionSet: 'Your description has been set!',
        done: () => ["**Alright, that's everything! Welcome to CozyAlley!**", code('Write anything to finish')],
        jokes: ['anything', 'anything to finish'],
        jokeReply: (c) => [' Lmao, so funny ', ' Mods, look at this dude', ` They literally wrote "${c}" `],
    },
}

async function sendAll(channel, lines) {
    for (const line of lines) await channel.send(line)
}

/** Saves the answer, then asks the next question (or shows the final message). */
async function advance(message, t, userDb, update, confirmation) {
    const nextStep = userDb.surveyProgress + 1
    await User.updateOne({ discordId: message.author.id }, { ...update, surveyProgress: nextStep })
    await message.channel.send(confirmation)
    await sleep(1000)

    if (nextStep === 5) return sendAll(message.channel, t.done(update.gender ?? userDb.gender))
    return sendAll(message.channel, [...t.questions[nextStep], t.skipHint])
}

async function finish(message, t) {
    const content = message.content.toLowerCase()
    if (t.jokes.includes(content)) {
        const [a, b, c] = t.jokeReply(message.content)
        await message.channel.send(a)
        await sleep(1500)
        await message.channel.send(b)
        await sleep(2000)
        await message.channel.send(c)
        await sleep(3000)
    }

    await User.updateOne({ discordId: message.author.id }, { rank: 1 })
    await message.member.roles.add(roles.ranks[0])
    await archive(message.channel, message.author.id, 'completed')
    console.log(`${message.author.tag} completed the welcome survey`)
}

const BACKUP_CHANNEL_NAME = '📁│survey-backups'

/** The channel survey transcripts are posted to: SURVEY_BACKUP_CHANNEL, or a mods-only one found/created by name. */
async function backupChannel(guild) {
    if (channels.surveyBackup) return guild.channels.fetch(channels.surveyBackup)
    const existing = guild.channels.cache.find((c) => c.name === BACKUP_CHANNEL_NAME && c.type === ChannelType.GuildText)
    if (existing) return existing
    return guild.channels.create({
        name: BACKUP_CHANNEL_NAME,
        type: ChannelType.GuildText,
        topic: 'Transcripts of finished welcome surveys',
        permissionOverwrites: [
            { id: roles.everyone, deny: [PermissionFlagsBits.ViewChannel] },
            { id: roles.mod, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory] },
        ],
    })
}

/** Every message in the channel, oldest first. */
async function fetchAllMessages(channel) {
    const all = []
    let before
    for (;;) {
        const batch = await channel.messages.fetch({ limit: 100, before })
        all.push(...batch.values())
        if (batch.size < 100) break
        before = batch.last().id
    }
    return all.reverse()
}

function transcript(messages) {
    return messages
        .map((m) => {
            const extras = [...m.attachments.values()].map((a) => a.url)
            if (m.embeds.length) extras.push(`[${m.embeds.length} embed(s)]`)
            const text = [m.content, ...extras].filter(Boolean).join('\n')
            return `[${m.createdAt.toISOString()}] ${m.author.tag}: ${text}`
        })
        .join('\n')
}

/** Posts the survey channel's messages as a text file to the backup channel, then deletes the survey channel. */
async function archive(channel, userId, status) {
    const messages = await fetchAllMessages(channel)
    const user = await channel.client.users.fetch(userId).catch(() => null)
    const date = new Date().toISOString().slice(0, 10)
    const backup = await backupChannel(channel.guild)
    await backup.send({
        content: `Welcome survey of <@${userId}> (${user?.tag ?? 'unknown user'}, ${userId}) - **${status}** - ${date}`,
        files: [new AttachmentBuilder(Buffer.from(transcript(messages), 'utf8'), { name: `${userId}-${date}.txt` })],
        allowedMentions: { parse: [] },
    })
    await channel.delete(`Welcome survey ${status}, transcript saved in #${backup.name}`)
}

async function handleAnswer(message, userDb) {
    const content = message.content.trim()
    const answer = content.toLowerCase()
    const t = TEXT[userDb.primaryLanguage]
    const step = userDb.surveyProgress

    // Step 0: language
    if (!t) {
        if (!TEXT[answer]) return message.channel.send(`"${content}" isn't a supported language...`)
        const lang = TEXT[answer]
        await User.updateOne({ discordId: message.author.id }, { primaryLanguage: answer, surveyProgress: 1 })
        await message.channel.send(lang.languageSet)
        await sleep(1000)
        return sendAll(message.channel, [...lang.questions[1], lang.skipHint])
    }

    if (step === 5) return finish(message, t)
    if (answer === 's') return advance(message, t, userDb, {}, t.skipped)

    switch (step) {
        case 1: // gender
            if (!t.genderSet[answer]) return message.channel.send(t.invalidOption(content))
            return advance(message, t, userDb, { gender: answer }, t.genderSet[answer])
        case 2: // location
            return advance(message, t, userDb, { local: content }, t.localSet(content))
        case 3: {
            // birthday
            const date = new Date(content)
            if (getAge(date) === undefined) return message.channel.send(t.invalidDate(content))
            return advance(message, t, userDb, { birthday: date }, t.birthdaySet(date.toLocaleDateString('en-GB')))
        }
        case 4: // description
            return advance(message, t, userDb, { description: content }, t.descriptionSet)
    }
}

const queues = new Map() // member ID -> promise of the answer being handled

async function processAnswer(message) {
    try {
        // The channel may have been archived (deleted) by the previous answer
        if (message.channel.topic !== message.author.id || !message.guild.channels.cache.has(message.channel.id)) return
        const userDb = await User.findOne({ discordId: message.author.id })
        if (!userDb) throw new Error(`no database entry for ${message.author.tag}`)
        await handleAnswer(message, userDb)
    } catch (err) {
        console.error('survey:', err)
        message.guild.channels.cache.get(channels.errors)?.send(`survey.js: ${err.message}`).catch(() => {})
    }
}

module.exports = (client) => {
    client.on(Events.GuildMemberAdd, (member) =>
        startSurvey(member).catch((err) => console.error(`survey: couldn't start for ${member.user.tag}:`, err)),
    )

    async function startSurvey(member) {
        if (member.user.bot) return

        const userDb = await User.findOne({ discordId: member.id })
        if (userDb?.surveyProgress > 4) return syncRank(member, userDb) // returning member

        await User.updateOne(
            { discordId: member.id },
            { $set: { surveyProgress: 0 }, $setOnInsert: { firstJoin: new Date() } },
            { upsert: true },
        )

        const surveyChannel = await member.guild.channels.create({
            name: '📝│welcome-survey',
            type: ChannelType.GuildText,
            parent: categories.survey,
            topic: member.id,
            permissionOverwrites: [
                { id: roles.everyone, deny: PERMS },
                { id: member.id, allow: PERMS },
                { id: roles.mod, allow: PERMS },
            ],
        })

        await sendAll(surveyChannel, [
            `${member}`,
            code("Type 'EN' to set your main language to English (1/5)"),
            code("Escreve 'PT' para definir o teu idioma principal para Português (1/5)"),
        ])
    }

    client.on(Events.MessageCreate, async (message) => {
        if (message.author.bot || !message.guild || message.channel.topic !== message.author.id) return

        // Answers from the same member are handled one at a time, so quick messages can't skip a question
        const id = message.author.id
        const next = (queues.get(id) ?? Promise.resolve()).then(() => processAnswer(message))
        queues.set(id, next)
        await next
        if (queues.get(id) === next) queues.delete(id)
    })

    client.on(Events.GuildMemberRemove, async (member) => {
        const surveyChannel = member.guild.channels.cache.find((c) => c.topic === member.id)
        if (!surveyChannel) return

        try {
            await User.updateOne({ discordId: member.id }, { surveyProgress: 0 })
            await archive(surveyChannel, member.id, 'uncompleted')
        } catch (err) {
            console.error(`survey: couldn't archive the survey of ${member.user.tag}:`, err)
        }
    })
}
