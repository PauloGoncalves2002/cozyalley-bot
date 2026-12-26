const mongoose = require('mongoose')

let reqString = {
    type: String,
    required: true,
}

// Live XP state: when each member's last message per channel key was (anti-spam), call timers
// and the last !daily. The *Xp, *N and callM fields stopped changing when the XP event log
// started (see lib/xpStore.js): they were copied to xpLegacy.
const userXpSchema = new mongoose.Schema({
    discordId: reqString,               //discordID
    lastDaily: Date,                    //imp stuff
    dailyStreak: Number,                //!daily on days in a row, counting the last one
    dailyXp: Number, 
    inCallSince: Date,
    mainChatXp: Number,                 //chat xp
    mainChatN: Number,
    mainChatLast: Date,
    botChatXp: Number,
    botChatN: Number,
    botChatLast: Date,
    findAGroupXp: Number,
    findAGroupN: Number,
    findAGroupLast: Date,
    funnyXp: Number,
    funnyN: Number,
    funnyLast: Date,
    musicXp: Number,
    musicN: Number,
    musicLast: Date,
    gamesXp: Number,
    gamesN: Number,
    gamesLast: Date,
    techXp: Number,
    techN: Number,
    techLast: Date,
    animeXp: Number,
    animeN: Number,
    animeLast: Date,
    moviesXp: Number,
    moviesN: Number,
    moviesLast: Date,
    sportsXp: Number,
    sportsN: Number,
    sportsLast: Date,
    politicsXp: Number,
    politicsN: Number,
    politicsLast: Date,
    promotionXp:Number,
    promotionN:Number,
    promotionLast:Date,
    carsXp:Number,
    carsN:Number,
    carsLast:Date,
    moneyXp:Number,
    moneyN:Number,
    moneyLast:Date,
    interestingXp:Number,
    interestingN:Number,
    interestingLast:Date,
    callChatXp: Number,
    callChatN: Number,
    callChatLast: Date,
    othersXp: Number,
    othersN: Number,
    othersLast: Date,
    callXp: Number,                     //call xp
    callM: Number,
})

module.exports = mongoose.model('userXps', userXpSchema)