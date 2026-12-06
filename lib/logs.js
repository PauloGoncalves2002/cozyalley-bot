const { EventEmitter } = require('node:events')
const { format } = require('node:util')

// Every console.log/info/warn/error line is kept here so the web panel can show it: the most
// recent lines in memory (with a live stream), and all of them in a capped MongoDB collection so
// the lines from before a restart or crash can still be read.

const MEMORY_LINES = 2000
const COLLECTION = 'botLogs'
const COLLECTION_BYTES = 50 * 1024 * 1024 // oldest lines are dropped once it is this big
const LEVELS = ['log', 'info', 'warn', 'error']

const recent = []
const events = new EventEmitter()
events.setMaxListeners(0)
let pending = [] // lines not yet written to MongoDB
let db = null
let flushing = false
let original = {}

/** Replaces the console methods so every line gets a timestamp and is kept. */
function captureConsole() {
    for (const level of LEVELS) {
        original[level] = console[level].bind(console)
        console[level] = (...args) => {
            const entry = { t: new Date(), level: level === 'log' ? 'info' : level, msg: format(...args) }
            original[level](`[${entry.t.toISOString()}] ${entry.level.toUpperCase().padEnd(5)}`, ...args)
            add(entry)
        }
    }
}

function add(entry) {
    recent.push(entry)
    if (recent.length > MEMORY_LINES) recent.shift()
    pending.push(entry)
    if (pending.length > 10_000) pending = pending.slice(-10_000) // MongoDB unreachable for a long time
    events.emit('line', entry)
}

/** Starts writing the lines to MongoDB (call once connected). `connection` is mongoose.connection. */
async function persistTo(connection) {
    try {
        const exists = await connection.db.listCollections({ name: COLLECTION }).hasNext()
        if (!exists) await connection.db.createCollection(COLLECTION, { capped: true, size: COLLECTION_BYTES })
        db = connection.db.collection(COLLECTION)
        setInterval(flush, 2000).unref()
    } catch (err) {
        ;(original.error ?? console.error)('Logs: could not set up the log collection:', err.message)
    }
}

async function flush() {
    if (!db || flushing || pending.length === 0) return
    flushing = true
    const batch = pending
    pending = []
    try {
        await db.insertMany(batch.map(({ t, level, msg }) => ({ t, level, msg })), { ordered: true })
    } catch (err) {
        pending = batch.concat(pending) // try again next time
        ;(original.error ?? console.error)('Logs: could not save log lines:', err.message)
    } finally {
        flushing = false
    }
}

function matches(entry, { level, q }) {
    if (level && entry.level !== level) return false
    if (q && !entry.msg.toLowerCase().includes(q.toLowerCase())) return false
    return true
}

/**
 * Log lines, newest last. With `before` (a date), reads older lines from MongoDB; otherwise the
 * in-memory lines (or MongoDB when they are not enough for the filter).
 */
async function query({ level, q, limit = 500, before } = {}) {
    limit = Math.min(Math.max(Number(limit) || 500, 1), 2000)
    if (!before) {
        const lines = recent.filter((e) => matches(e, { level, q }))
        if (lines.length >= limit || !db) return lines.slice(-limit)
    }
    if (!db) return []
    const filter = {}
    if (before) filter.t = { $lt: new Date(before) }
    if (level) filter.level = level
    if (q) filter.msg = { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' }
    const lines = (await db.find(filter, { projection: { _id: 0 } }).sort({ $natural: -1 }).limit(limit).toArray()).reverse()
    // lines from the last seconds are not in MongoDB yet
    if (!before) lines.push(...pending.filter((e) => matches(e, { level, q })))
    return lines.slice(-limit)
}

module.exports = { captureConsole, persistTo, query, events, LEVELS, flush }
