// All server-specific IDs and settings live here, so they can be changed in one place.
module.exports = {
    prefix: '!',
    color: 0xffb3eb,

    channels: {
        botLog: '782340550141280315',
        goodNews: '782340549268209676',
        badNews: '782340549268209677',
        joinsAndLeavesLog: '795687642645790740',
        messagesLog: '782340550141280312',
        callLog: '782340550141280313',
        inviteLog: '782340550141280314',
        errors: '782340550342344705',
        createCall: '805808994551726131',
        reportsName: '⛔│reports-and-suggests',
    },

    categories: {
        createCall: '805808801386725387',
        calls: '782340549733515316',
        thematicChats: '782340549495619617',
        survey: '782340551483588611',
        surveyArchive: '782340550921289794',
    },

    roles: {
        everyone: '782340543350308894',
        mod: '782340543526862915',
        // Rank roles, index 0 = rank 1 (copper) ... index 6 = rank 7 (diamond)
        ranks: [
            '791285917952245760', // copper
            '782340543526862909', // bronze
            '782340543526862910', // silver
            '782340543526862911', // gold
            '782340543526862912', // emerald
            '782340543526862913', // ruby
            '782340543526862914', // diamond
        ],
    },

    // XP per message by channel. `key` is the field prefix in the userXp model
    // (e.g. 'mainChat' -> mainChatXp / mainChatN / mainChatLast).
    xpChannels: {
        '782340549495619614': { key: 'mainChat', xp: 10 },
        '782340549495619615': { key: 'botChat', xp: 5 },
        '782340549495619616': { key: 'findAGroup', xp: 50 },
        '782340549495619622': { key: 'funny' },
        '782340549495619620': { key: 'music' },
        '782340549495619619': { key: 'games' },
        '782340549495619621': { key: 'tech' },
        '782340549495619618': { key: 'anime' },
        '782347436441600036': { key: 'movies' },
        '782347990940647465': { key: 'sports' },
        '782340549733515314': { key: 'politics' },
        '808363098368639076': { key: 'promotion' },
        '832527123285671966': { key: 'money' },
        '832527893334720552': { key: 'cars' },
    },
    thematicXp: 20,
    callChatXp: 2,
    otherChatXp: 1,

    memeSubreddits: ['dankmemes', 'meme', 'comedyheaven', 'hmmm', 'shitposting', 'chadposting'],
}
