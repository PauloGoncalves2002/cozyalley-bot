const User = require('../../models/user-schema')
const config = require('../../config')
const plexStore = require('../../lib/plexStore')
const recapStore = require('../../lib/recapStore')

// /plex: whether the member's Plex account is linked to their Discord (for the Plex part of the
// yearly recap, lib/plexRecap.js), with the link to the recap page where they link it. Linking
// is done there, with Plex's own login, so nobody can link someone else's account by its name.
// /plex esconder | mostrar hides (or shows again) their Plex part of the recap.

const TEXT = {
    pt: {
        off: 'A parte do Plex do recap está desligada.',
        linked: (name) => `🍿 A tua conta Plex${name ? ` **${name}**` : ''} está ligada: o que vês no Plex entra no teu recap.`,
        hiddenNote: 'A tua parte do Plex está **escondida** (não aparece no recap nem no top do servidor). Para a voltares a mostrar: `/plex mostrar`.',
        notLinked: 'A tua conta Plex ainda não está ligada ao Discord.',
        howTo: (url) => (url ? `Liga-a aqui, com o login do Plex: ${url}` : 'Liga-a na página do recap, no botão "Ligar o meu Plex".'),
        hide: 'Feito: a tua parte do Plex está escondida. Continua a contar para o top de filmes e séries, mas sem o teu nome.',
        show: 'Feito: a tua parte do Plex voltou ao recap. 🍿',
        needLink: 'Primeiro liga a tua conta Plex.',
    },
    en: {
        off: 'The Plex part of the recap is switched off.',
        linked: (name) => `🍿 Your Plex account${name ? ` **${name}**` : ''} is linked: what you watch on Plex goes into your recap.`,
        hiddenNote: "Your Plex part is **hidden** (it's not in your recap or the server's top). To show it again: `/plex mostrar`.",
        notLinked: "Your Plex account isn't linked to Discord yet.",
        howTo: (url) => (url ? `Link it here, with Plex's own login: ${url}` : 'Link it on the recap page, with the "Ligar o meu Plex" button.'),
        hide: 'Done: your Plex part is hidden. It still counts for the top films and series, without your name.',
        show: 'Done: your Plex part is back in the recap. 🍿',
        needLink: 'Link your Plex account first.',
    },
}

module.exports = {
    description: 'Your Plex account for the yearly recap: is it linked, and hide or show your Plex part',
    usage: '[esconder|mostrar]',
    slash: {
        options: [{ type: 'string', name: 'acao', description: 'Hide or show your Plex part of the recap', choices: ['esconder', 'mostrar'] }],
    },
    run: async ({ message, args }) => {
        const userDb = await User.findOne({ discordId: message.author.id }, { primaryLanguage: 1 }).lean()
        const t = TEXT[userDb?.primaryLanguage === 'pt' ? 'pt' : 'en']
        if (!config.recap.enabled || !plexStore.enabled()) return message.reply(t.off)
        const action = args[0]?.toLowerCase()
        const link = await plexStore.linkOf(message.author.id)
        if (action === 'esconder' || action === 'mostrar' || action === 'hide' || action === 'show') {
            if (!link) return message.reply(t.needLink)
            const hide = action === 'esconder' || action === 'hide'
            await plexStore.setHidden(link._id, hide)
            return message.reply(hide ? t.hide : t.show)
        }
        const url = recapStore.panelUrl()
        if (!link) return message.reply(`${t.notLinked}\n${t.howTo(url)}`)
        return message.reply([t.linked(link.name), link.hidden ? t.hiddenNote : null].filter(Boolean).join('\n'))
    },
}
