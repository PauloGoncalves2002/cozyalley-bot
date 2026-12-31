const crypto = require('node:crypto')

// The poker of !bet: a deck, what a hand is worth and how the pot is split. No Discord here.
// A card is { r, s }: rank 2 to 14 (11 J, 12 Q, 13 K, 14 A) and suit 0 to 3.

const SUITS = ['♠️', '♥️', '♦️', '♣️']
const FACES = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' }
// Weakest to strongest: the position is the first number of a hand's score
const HANDS = ['highCard', 'pair', 'twoPair', 'three', 'straight', 'flush', 'fullHouse', 'four', 'straightFlush']

const rankText = (r) => FACES[r] ?? String(r)
const cardText = ({ r, s }) => `${rankText(r)}${SUITS[s]}`
const cardsText = (cards) => cards.map(cardText).join('  ')

/** A new shuffled deck of 52 cards. */
function shuffledDeck(randomInt = crypto.randomInt) {
    const deck = Array.from({ length: 52 }, (_, i) => ({ r: 2 + (i % 13), s: Math.floor(i / 13) }))
    for (let i = deck.length - 1; i > 0; i--) {
        const j = randomInt(i + 1)
        ;[deck[i], deck[j]] = [deck[j], deck[i]]
    }
    return deck
}

/** Compares two scores: above 0 when `a` is the better one, 0 on a tie. */
function compare(a, b) {
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
        const d = (a[i] ?? 0) - (b[i] ?? 0)
        if (d) return d
    }
    return 0
}

/** The score of exactly 5 cards: [position in HANDS, ranks that break ties, best first]. */
function scoreFive(cards) {
    const counts = new Map()
    for (const { r } of cards) counts.set(r, (counts.get(r) ?? 0) + 1)
    const groups = [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0]) // pairs etc. first, then high cards
    const ranks = groups.map(([r]) => r)
    const shape = groups.map(([, c]) => c).join('')
    const flush = cards.every((c) => c.s === cards[0].s)
    let straight = 0 // its highest card
    if (ranks.length === 5) {
        if (ranks[0] - ranks[4] === 4) straight = ranks[0]
        else if (ranks.join() === '14,5,4,3,2') straight = 5 // the ace counts as 1
    }
    const of = (name, ...rest) => [HANDS.indexOf(name), ...rest]
    if (straight && flush) return of('straightFlush', straight)
    if (shape === '41') return of('four', ...ranks)
    if (shape === '32') return of('fullHouse', ...ranks)
    if (flush) return of('flush', ...ranks)
    if (straight) return of('straight', straight)
    if (shape === '311') return of('three', ...ranks)
    if (shape === '221') return of('twoPair', ...ranks)
    if (shape === '2111') return of('pair', ...ranks)
    return of('highCard', ...ranks)
}

/** The best score that 5 of these cards (5 to 7) make. */
function bestScore(cards) {
    let best = null
    const choose = (from, picked) => {
        if (picked.length === 5) {
            const score = scoreFive(picked)
            if (!best || compare(score, best) > 0) best = score
            return
        }
        for (let i = from; i <= cards.length - (5 - picked.length); i++) choose(i + 1, [...picked, cards[i]])
    }
    choose(0, [])
    return best
}

/** The name of a score's hand (one of HANDS) and the ranks that matter in it, e.g. "K, 7". */
function describe([hand, ...ranks]) {
    const name = HANDS[hand]
    const shown = name === 'twoPair' || name === 'fullHouse' ? 2 : 1
    return { name, ranks: ranks.slice(0, shown).map(rankText).join(', ') }
}

/** The indexes of the best scores (several on a tie). */
function winnersOf(scores) {
    const best = scores.reduce((a, b) => (compare(b, a) > 0 ? b : a))
    return scores.flatMap((s, i) => (compare(s, best) === 0 ? [i] : []))
}

/**
 * XP each player ends up winning (+) or losing (-), adding up to 0. `paid`: what each put in the
 * pot; `winners`: indexes of who splits it. What can't be split evenly goes to the first winners.
 */
function settle(paid, winners) {
    const pot = paid.reduce((a, b) => a + b, 0)
    const share = Math.floor(pot / winners.length)
    const rest = pot % winners.length
    return paid.map((p, i) => {
        const w = winners.indexOf(i)
        return (w < 0 ? 0 : share + (w < rest ? 1 : 0)) - p
    })
}

module.exports = { HANDS, cardText, cardsText, shuffledDeck, compare, bestScore, describe, winnersOf, settle }
