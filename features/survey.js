const { ChannelType, Events, PermissionFlagsBits } = require('discord.js')
const User = require('../models/user-schema')
const config = require('../config')
const { categories, roles } = config
const { sleep, getAge } = require('../lib/utils')
const { syncRank } = require('../lib/xp')
const xpStore = require('../lib/xpStore')
const { archiveSurvey } = require('../lib/survey-backup')
const { sendWelcomeDm, sendDm } = require('../lib/memberDms')
const { fetchAllMembers } = require('../lib/members')
const log = require('../lib/logRoutes')

// New members get a private "welcome-survey" channel (its topic is their user ID)
// and answer 5 questions. `surveyProgress` stores which question they are on.

const PERMS = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory]
const code = (text) => `\`\`\`${text}\`\`\``
const DAY = 86_400_000
const HOUR = 3_600_000
const SNOWFLAKE = /^\d{17,20}$/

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
    const answered = Object.keys(update).join(', ') || 'skipped'
    log('survey', `Survey: ${message.author.tag} answered question ${userDb.surveyProgress + 1}/5 (${answered})`)
    await message.channel.send(confirmation)
    await sleep(1000)

    if (nextStep === 5) return sendAll(message.channel, t.done(update.gender ?? userDb.gender))
    return sendAll(message.channel, [...t.questions[nextStep], t.skipHint])
}

async function finish(message, t, userDb) {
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
    xpStore.invalidate() // now counts as an invite
    await message.member.roles.add(roles.ranks[0])
    await archiveSurvey(message.channel, message.author.id, 'completed')
    log('survey', `${message.author.tag} completed the welcome survey`)
    await sendWelcomeDm(message.member, userDb) // the new member bonus and how to see their XP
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
        log('survey', `Survey: ${message.author.tag} chose ${answer.toUpperCase()}`)
        await message.channel.send(lang.languageSet)
        await sleep(1000)
        return sendAll(message.channel, [...lang.questions[1], lang.skipHint])
    }

    if (step === 5) return finish(message, t, userDb)
    if (answer === 's') return advance(message, t, userDb, {}, t.skipped)

    switch (step) {
        case 1: // gender
            if (!t.genderSet[answer]) {
                log('survey', `Survey: ${message.author.tag} gave an invalid gender option`)
                return message.channel.send(t.invalidOption(content))
            }
            return advance(message, t, userDb, { gender: answer }, t.genderSet[answer])
        case 2: // location
            return advance(message, t, userDb, { local: content }, t.localSet(content))
        case 3: {
            // birthday
            const date = new Date(content)
            if (getAge(date) === undefined) {
                log('survey', `Survey: ${message.author.tag} gave an invalid date`)
                return message.channel.send(t.invalidDate(content))
            }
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
        console.error(`survey: answer from ${message.author.tag} failed:`, err) // also posted to the errors channel
    }
}

// --- Survey channels left behind, and members who never finish ------------------------------

const archiving = new Set() // survey channel IDs being archived, so two paths can't archive one twice
const kicking = new Set() // member IDs being kicked here, so the leave handler leaves their channel to us
const cantKick = new Set() // member IDs already reported as not kickable (reported once, not every hour)

/** The survey channels of the server: in the survey category, with a member ID as topic. */
const surveyChannels = (guild) => guild.channels.cache.filter((c) => c.parentId === categories.survey && SNOWFLAKE.test(c.topic ?? ''))

/** Archives a survey channel and starts the member's survey over (also their language). Once per channel. */
async function closeSurvey(channel, memberId, status, Users = User) {
    if (archiving.has(channel.id)) return false
    archiving.add(channel.id)
    try {
        await Users.updateOne({ discordId: memberId }, { $set: { surveyProgress: 0 }, $unset: { primaryLanguage: 1 } })
        await archiveSurvey(channel, memberId, status)
        return true
    } finally {
        archiving.delete(channel.id)
    }
}

const kickDm = (days) =>
    `**CozyAlley:** you were removed from the server because the welcome survey wasn't finished in ${days} days. You can come back anytime with an invite and do it again.\n` +
    `**CozyAlley:** o bot tirou-te do servidor porque o inquérito de boas-vindas não foi acabado em ${days} dias. Podes voltar quando quiseres com um convite e fazê-lo outra vez.`

/**
 * Goes through the survey channels: the ones of members no longer in the server (they left while
 * the bot was offline or restarting) are archived, and members who joined more than
 * config.survey.kickAfterDays days ago without finishing are kicked (0 = never).
 */
async function checkSurveys(guild, { now = Date.now(), Users = User, members } = {}) {
    const channels = surveyChannels(guild)
    if (!channels.size) return
    members ??= await fetchAllMembers(guild)
    const days = Number(config.survey?.kickAfterDays) || 0

    for (const channel of channels.values()) {
        const id = channel.topic
        try {
            const member = members.get(id)
            if (!member) {
                if (await closeSurvey(channel, id, 'uncompleted', Users)) log('survey', `Survey: member ${id} is no longer in the server, survey archived`)
                continue
            }
            if (!days || member.user.bot || !member.joinedTimestamp || now - member.joinedTimestamp < days * DAY) continue
            if (!member.kickable) {
                if (!cantKick.has(id)) console.error(`Survey: can't kick ${member.user.tag}, who hasn't finished the survey in ${days} days (missing "Kick Members" permission or their role is above the bot's)`)
                cantKick.add(id)
                continue
            }

            kicking.add(id)
            try {
                await sendDm(member.user, kickDm(days), { guild, kind: 'survey kick' }).catch((err) => console.error(`Survey: couldn't DM ${member.user.tag} before the kick:`, err))
                await member.kick(`Welcome survey not finished in ${days} days`)
                log('surveyKick', `Survey: kicked ${member.user.tag}, who hadn't finished the survey ${days} days after joining`)
                await closeSurvey(channel, id, `kicked (not finished in ${days} days)`, Users)
            } finally {
                kicking.delete(id)
            }
        } catch (err) {
            console.error(`survey: check of survey channel #${channel.name} (member ${id}) failed:`, err)
        }
    }
}

module.exports = (client) => {
    client.on(Events.GuildMemberAdd, (member) =>
        startSurvey(member).catch((err) => console.error(`survey: couldn't start for ${member.user.tag}:`, err)),
    )

    async function startSurvey(member) {
        if (member.user.bot) return

        // A survey channel left from an earlier join (e.g. they left while the bot was offline)
        for (const old of surveyChannels(member.guild).filter((c) => c.topic === member.id).values()) {
            await closeSurvey(old, member.id, 'uncompleted')
        }

        const userDb = await User.findOne({ discordId: member.id })
        if (userDb?.surveyProgress > 4) {
            log('survey', `Survey: ${member.user.tag} returned with the survey done, restoring rank ${userDb.rank}`)
            return syncRank(member, userDb)
        }

        await User.updateOne(
            { discordId: member.id },
            // The language is asked again too: with one left from an earlier try, the first answer was ignored
            { $set: { surveyProgress: 0 }, $unset: { primaryLanguage: 1 }, $setOnInsert: { firstJoin: new Date() } },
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
        log('survey', `Survey: started for ${member.user.tag} in #${surveyChannel.name} (${surveyChannel.id})`)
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
        if (kicking.has(member.id)) return // kicked by checkSurveys, which archives the channel itself
        const surveyChannel = member.guild.channels.cache.find((c) => c.topic === member.id)
        if (!surveyChannel) return

        try {
            if (await closeSurvey(surveyChannel, member.id, 'uncompleted')) log('survey', `Survey: ${member.user.tag} left before finishing, survey archived`)
        } catch (err) {
            console.error(`survey: couldn't archive the survey of ${member.user.tag}:`, err)
        }
    })

    // Hourly, and shortly after startup (after a restart the leaves it missed are caught here)
    const check = () => {
        for (const guild of client.guilds.cache.values()) {
            checkSurveys(guild).catch((err) => console.error(`survey: check of ${guild.name} failed:`, err))
        }
    }
    client.once(Events.ClientReady, () => {
        setTimeout(check, 30_000).unref()
        setInterval(check, HOUR).unref()
    })
}

module.exports.checkSurveys = checkSurveys
module.exports.kickDm = kickDm
