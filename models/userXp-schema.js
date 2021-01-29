const mongoose = require('mongoose')

let reqString = {
    type: String,
    required: true,
}

const userXpSchema = mongoose.Schema({
    discordId: reqString,               //discordID
    lastDaily: Date,                    //imp stuff
    lastDRank: Date,
    inCallSince: Date,
    mainChatXp: Number,                 //chat xp
    mainChatN: Number,
    botChatXp: Number,
    botChatN: Number,
    findAGroupXp: Number,
    findAGroupN: Number,
    funnyXp: Number,
    funnyN: Number,
    musicXp: Number,
    musicN: Number,
    gamesXp: Number,
    gamesN: Number,
    techXp: Number,
    techN: Number,
    animeXp: Number,
    animeN: Number,
    moviesXp: Number,
    moviesN: Number,
    sportsXp: Number,
    sportsN: Number,
    politicsXp: Number,
    politicsN: Number,
    callChatXp: Number,
    callChatN: Number,
    othersXp: Number,
    othersN: Number,
    callXp: Number,                     //call xp
    callM: Number,
})

module.exports = mongoose.model('userXps', userXpSchema)