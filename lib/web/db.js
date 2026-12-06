const mongoose = require('mongoose')

// Generic MongoDB browser for the web panel. Documents travel as Extended JSON (relaxed), so
// dates come out as {"$date": "..."} and ObjectIds as {"$oid": "..."} and survive a round trip.

const { EJSON } = mongoose.mongo.BSON

const httpError = (status, message) => Object.assign(new Error(message), { status })

// Operators that run JavaScript on the server are never accepted in a filter.
const FORBIDDEN = new Set(['$where', '$function', '$accumulator'])

function checkFilter(value) {
    if (Array.isArray(value)) return value.forEach(checkFilter)
    if (value && typeof value === 'object') {
        for (const [key, inner] of Object.entries(value)) {
            if (FORBIDDEN.has(key)) throw httpError(400, `${key} is not allowed in a filter`)
            checkFilter(inner)
        }
    }
}

function parseEjson(text, what) {
    try {
        return EJSON.parse(text, { relaxed: false })
    } catch (err) {
        throw httpError(400, `Invalid ${what}: ${err.message}`)
    }
}

const toJson = (value) => EJSON.serialize(value, { relaxed: true })

function database() {
    if (mongoose.connection.readyState !== 1) throw httpError(503, 'The database is not connected')
    return mongoose.connection.db
}

async function collection(name) {
    const db = database()
    if (typeof name !== 'string' || !/^[\w.-]{1,120}$/.test(name) || name.startsWith('system.')) throw httpError(400, 'Invalid collection name')
    const exists = await db.listCollections({ name }, { nameOnly: true }).hasNext()
    if (!exists) throw httpError(404, `Collection "${name}" not found`)
    return db.collection(name)
}

async function listCollections() {
    const db = database()
    const list = await db.listCollections({}, { nameOnly: true }).toArray()
    const names = list.map((c) => c.name).filter((n) => !n.startsWith('system.')).sort()
    return Promise.all(
        names.map(async (name) => ({ name, count: await db.collection(name).estimatedDocumentCount() })),
    )
}

/**
 * Finds documents. `filter` and `sort` are Extended JSON text; `discordIds` (from a member name
 * search) narrows the result to those members.
 */
async function find(name, { filter, sort, skip = 0, limit = 50, discordIds } = {}) {
    const col = await collection(name)
    let query = filter ? parseEjson(filter, 'filter') : {}
    if (!query || typeof query !== 'object' || Array.isArray(query)) throw httpError(400, 'The filter must be an object')
    checkFilter(query)
    if (discordIds) query = { $and: [query, { discordId: { $in: discordIds } }] }
    const order = sort ? parseEjson(sort, 'sort') : { _id: -1 }
    limit = Math.min(Math.max(Number(limit) || 50, 1), 500)
    skip = Math.max(Number(skip) || 0, 0)
    const [docs, total] = await Promise.all([
        col.find(query).sort(order).skip(skip).limit(limit).toArray(),
        col.countDocuments(query, { maxTimeMS: 10_000 }),
    ])
    return { docs: docs.map(toJson), total, skip, limit }
}

const idFilter = (id) => ({ _id: parseEjson(id, 'document id') })

async function findOne(name, id) {
    const doc = await (await collection(name)).findOne(idFilter(id))
    if (!doc) throw httpError(404, 'Document not found')
    return toJson(doc)
}

function parseDocument(body) {
    const doc = typeof body === 'string' ? parseEjson(body, 'document') : EJSON.deserialize(body, { relaxed: false })
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw httpError(400, 'The document must be an object')
    return doc
}

async function replace(name, id, body) {
    const col = await collection(name)
    const filter = idFilter(id)
    const doc = parseDocument(body)
    delete doc._id // the id never changes
    const result = await col.replaceOne(filter, doc)
    if (result.matchedCount === 0) throw httpError(404, 'Document not found')
    return toJson(await col.findOne(filter))
}

async function insert(name, body) {
    const col = await collection(name)
    const doc = parseDocument(body)
    const { insertedId } = await col.insertOne(doc)
    return toJson(await col.findOne({ _id: insertedId }))
}

async function remove(name, id) {
    const result = await (await collection(name)).deleteOne(idFilter(id))
    if (result.deletedCount === 0) throw httpError(404, 'Document not found')
}

module.exports = { listCollections, find, findOne, replace, insert, remove, checkFilter, EJSON }
