const fs = require('node:fs')
const path = require('node:path')
const readline = require('node:readline')
const zlib = require('node:zlib')
const { once } = require('node:events')
const { pipeline } = require('node:stream/promises')
const { EJSON } = require('mongoose').mongo.BSON
const config = require('../config')
const log = require('./logRoutes')

// Database backups: every collection (documents, options and indexes) is written to one gzipped
// JSON Lines file in BACKUP_DIR. Documents are Canonical Extended JSON, so dates, ObjectIds and
// number types come back exactly as they were.
//
// File layout, one JSON value per line:
//   {"format":"cozyalley-backup","version":1,"createdAt":...,"collections":[{name, options, indexes}]}
//   {"c":"users","d":{...}}            one line per document
//   {"end":true,"counts":{"users":123}} written last: a file without it is incomplete
//
// A restore reads and checks the whole file first, loads each collection into a temporary
// collection and only then swaps it in (rename with dropTarget), so a bad file or a failure
// halfway never leaves a collection half restored. A backup of the current data is taken
// before every restore, so a restore can itself be undone.

const FORMAT = 'cozyalley-backup'
const FORMAT_VERSION = 1
const EXTENSION = '.jsonl.gz'
const KINDS = ['auto', 'manual', 'pre-restore', 'upload']
const NAME = /^cozyalley-(auto|manual|pre-restore|upload)-[\w.-]{1,80}\.jsonl\.gz$/
// The log lines are already kept (capped, ~50 MB) and would make every backup huge.
const SKIP_COLLECTIONS = new Set(['botLogs'])
const TEMP_SUFFIX = '__restoring'
const BATCH = 1000

const httpError = (status, message) => Object.assign(new Error(message), { status })

const backupDir = () => path.resolve(process.env.BACKUP_DIR?.trim() || path.join(__dirname, '..', 'backups'))
/** How many automatic backups are kept (older ones are deleted). Manual and uploaded ones are never deleted automatically. */
const keepAuto = () => Math.max(Math.floor(config.backup?.keep) || 8, 1)
const KEEP_PRE_RESTORE = 5

// Only one backup or restore at a time
let busy = null
async function exclusive(what, fn) {
    if (busy) throw httpError(409, `A ${busy} is already running, try again in a moment`)
    busy = what
    try {
        return await fn()
    } finally {
        busy = null
    }
}

function checkName(name) {
    if (typeof name !== 'string' || !NAME.test(name) || path.basename(name) !== name) throw httpError(400, 'Invalid backup name')
    return name
}
const fileOf = (name) => path.join(backupDir(), checkName(name))
const metaFileOf = (name) => `${fileOf(name)}.meta.json`

/** A file name for a new backup: kind and UTC time, e.g. cozyalley-auto-2026-12-07T03-00-00Z.jsonl.gz */
function newName(kind, date = new Date()) {
    const stamp = date.toISOString().replace(/\.\d+Z$/, 'Z').replace(/:/g, '-')
    let name = `cozyalley-${kind}-${stamp}${EXTENSION}`
    for (let i = 2; fs.existsSync(path.join(backupDir(), name)); i++) name = `cozyalley-${kind}-${stamp}-${i}${EXTENSION}`
    return name
}

const kindOf = (name) => NAME.exec(name)?.[1] ?? null

/** Collections to back up: everything but system collections, views and the log lines. */
async function collectionsToBackUp(db) {
    const list = await db.listCollections({}, { nameOnly: false }).toArray()
    return list
        .filter((c) => (c.type ?? 'collection') === 'collection' && !c.name.startsWith('system.') && !SKIP_COLLECTIONS.has(c.name) && !c.name.endsWith(TEMP_SUFFIX))
        .sort((a, b) => a.name.localeCompare(b.name))
}

/** Index definitions without the parts the server sets itself. */
function indexSpecs(indexes) {
    return indexes
        .filter((i) => i.name !== '_id_')
        .map(({ v, ns, background, ...spec }) => spec)
}

/** Writes lines to a gzip file, waiting when the stream is full. */
function lineWriter(file) {
    const gzip = zlib.createGzip()
    const out = fs.createWriteStream(file, { flags: 'wx' })
    const done = pipeline(gzip, out)
    return {
        async write(value) {
            if (!gzip.write(`${JSON.stringify(value)}\n`)) await once(gzip, 'drain')
        },
        async close() {
            gzip.end()
            await done
        },
        done,
    }
}

/**
 * Backs up every collection of `db` (a MongoDB driver Db) into a new file. Returns its details.
 * `kind`: auto (daily), manual (panel or command), pre-restore (taken before a restore).
 */
async function createBackup(db, { kind = 'manual', by = null, info = {} } = {}) {
    if (!KINDS.includes(kind) || kind === 'upload') throw new Error(`Invalid backup kind "${kind}"`)
    return exclusive('backup', () => writeBackup(db, { kind, by, info }))
}

async function writeBackup(db, { kind, by, info }) {
    const started = Date.now()
    const dir = backupDir()
    await fs.promises.mkdir(dir, { recursive: true })
    const name = newName(kind)
    const file = path.join(dir, name)
    const temp = `${file}.part`

    const collections = await collectionsToBackUp(db)
    const header = {
        format: FORMAT,
        version: FORMAT_VERSION,
        createdAt: new Date().toISOString(),
        kind,
        by,
        database: db.databaseName,
        ...info,
        collections: [],
    }
    for (const c of collections) {
        const indexes = await db.collection(c.name).listIndexes().toArray()
        header.collections.push({ name: c.name, options: EJSON.serialize(c.options ?? {}), indexes: indexSpecs(indexes) })
    }

    const writer = lineWriter(temp)
    writer.done.catch(() => {}) // surfaced by close()
    const counts = {}
    try {
        await writer.write(header)
        for (const { name: collection } of collections) {
            counts[collection] = 0
            for await (const doc of db.collection(collection).find({}).batchSize(BATCH)) {
                await writer.write({ c: collection, d: EJSON.serialize(doc, { relaxed: false }) })
                counts[collection]++
            }
        }
        await writer.write({ end: true, counts })
        await writer.close()
        await fs.promises.rename(temp, file)
    } catch (err) {
        await writer.close().catch(() => {})
        await fs.promises.rm(temp, { force: true })
        throw err
    }

    const { size } = await fs.promises.stat(file)
    const meta = summary(name, header, counts, size)
    await fs.promises.writeFile(metaFileOf(name), JSON.stringify(meta))
    const total = Object.values(counts).reduce((a, b) => a + b, 0)
    log('backups', `Backup: ${name} created (${collections.length} collections, ${total} documents, ${(size / 1024).toFixed(0)} KB, ${Date.now() - started} ms)${by ? ` by ${by}` : ''}`)
    await prune()
    return meta
}

function summary(name, header, counts, size) {
    return {
        name,
        kind: kindOf(name),
        createdAt: header.createdAt,
        by: header.by ?? null,
        database: header.database ?? null,
        mode: header.mode ?? null,
        botVersion: header.botVersion ?? null,
        size,
        collections: header.collections.map((c) => ({ name: c.name, count: counts[c.name] ?? 0 })),
        documents: Object.values(counts).reduce((a, b) => a + b, 0),
    }
}

/**
 * Reads a backup file line by line and checks it. `onDocument(collection, doc)` is called for
 * every document (optional). Throws if the file is damaged or incomplete.
 */
async function readBackup(file, onDocument) {
    const input = fs.createReadStream(file).pipe(zlib.createGunzip())
    const lines = readline.createInterface({ input, crlfDelay: Infinity })
    let header = null
    let end = null
    const counts = {}
    let lineNumber = 0
    try {
        for await (const line of lines) {
            lineNumber++
            if (!line) continue
            if (end) throw new Error('data after the end marker')
            let value
            try {
                value = JSON.parse(line)
            } catch {
                throw new Error('invalid JSON')
            }
            if (!header) {
                if (value?.format !== FORMAT || !Array.isArray(value.collections)) throw new Error('not a CozyAlley backup file')
                if (value.version > FORMAT_VERSION) throw new Error(`made by a newer version of the bot (format ${value.version})`)
                header = value
                for (const c of header.collections) counts[c.name] = 0
                continue
            }
            if (value.end) {
                end = value
                continue
            }
            if (!(value.c in counts) || !value.d || typeof value.d !== 'object') throw new Error('unexpected line')
            counts[value.c]++
            let doc
            try {
                doc = EJSON.deserialize(value.d, { relaxed: false })
            } catch {
                throw new Error('invalid document')
            }
            if (onDocument) {
                // An error here (e.g. from the database) is not a problem with the file
                await onDocument(value.c, doc).catch((err) => Promise.reject(Object.assign(err, { fromCallback: true })))
            }
        }
    } catch (err) {
        input.destroy()
        if (err.fromCallback) throw err
        if (String(err.code).startsWith('Z_')) throw httpError(400, 'Not a backup file (not gzip compressed)')
        throw httpError(400, `Damaged backup file (line ${lineNumber}): ${err.message}`)
    }
    if (!header) throw httpError(400, 'The backup file is empty')
    if (!end) throw httpError(400, 'The backup file is incomplete (no end marker)')
    for (const [name, count] of Object.entries(end.counts ?? {})) {
        if (counts[name] !== count) throw httpError(400, `The backup file is incomplete (${name}: ${counts[name]} of ${count} documents)`)
    }
    return { header, counts }
}

/** Details of one backup (from its .meta.json, or read from the file and then saved). */
async function getBackup(name) {
    const file = fileOf(name)
    const stat = await fs.promises.stat(file).catch(() => null)
    if (!stat) throw httpError(404, 'Backup not found')
    try {
        const meta = JSON.parse(await fs.promises.readFile(metaFileOf(name), 'utf8'))
        if (meta.size === stat.size) return meta
    } catch {}
    const { header, counts } = await readBackup(file)
    const meta = summary(name, header, counts, stat.size)
    await fs.promises.writeFile(metaFileOf(name), JSON.stringify(meta)).catch(() => {})
    return meta
}

/** Every backup in the folder, newest first. Damaged files are listed with an `error`. */
async function listBackups() {
    const files = await fs.promises.readdir(backupDir()).catch((err) => (err.code === 'ENOENT' ? [] : Promise.reject(err)))
    const backups = []
    for (const name of files.filter((f) => NAME.test(f))) {
        try {
            backups.push(await getBackup(name))
        } catch (err) {
            const stat = await fs.promises.stat(path.join(backupDir(), name)).catch(() => null)
            backups.push({ name, kind: kindOf(name), createdAt: stat?.mtime.toISOString() ?? null, size: stat?.size ?? 0, error: err.message })
        }
    }
    return backups.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
}

async function deleteBackup(name) {
    await fs.promises.rm(fileOf(name)).catch((err) => Promise.reject(err.code === 'ENOENT' ? httpError(404, 'Backup not found') : err))
    await fs.promises.rm(metaFileOf(name), { force: true })
}

/** Deletes the oldest automatic and pre-restore backups beyond what is kept. */
async function prune() {
    const backups = await listBackups()
    for (const [kind, keep] of [['auto', keepAuto()], ['pre-restore', KEEP_PRE_RESTORE]]) {
        for (const old of backups.filter((b) => b.kind === kind).slice(keep)) {
            await deleteBackup(old.name).catch((err) => console.error(`Backup: couldn't delete old backup ${old.name}: ${err.message}`))
            log('backups', `Backup: deleted old backup ${old.name}`)
        }
    }
}

/** Time of the newest automatic backup, or null. */
async function lastAutoBackup() {
    const files = await fs.promises.readdir(backupDir()).catch(() => [])
    const times = []
    for (const name of files.filter((f) => kindOf(f) === 'auto' && NAME.test(f))) {
        const stat = await fs.promises.stat(path.join(backupDir(), name)).catch(() => null)
        if (stat) times.push(stat.mtimeMs)
    }
    return times.length ? new Date(Math.max(...times)) : null
}

/**
 * Restores `name` into `db`. `collections`: names to restore (default: all in the file);
 * collections in the database but not restored are left alone. A pre-restore backup of the
 * current data is taken first (unless `safetyBackup: false`). Returns what was done.
 */
async function restoreBackup(db, name, { collections, by = null, info = {}, safetyBackup = true } = {}) {
    const file = fileOf(name)
    if (!fs.existsSync(file)) throw httpError(404, 'Backup not found')
    return exclusive('restore', async () => {
        const started = Date.now()
        const { header } = await readBackup(file) // check the whole file before touching anything
        const inFile = header.collections.map((c) => c.name)
        const chosen = collections?.length ? collections : inFile
        const unknown = chosen.filter((c) => !inFile.includes(c))
        if (unknown.length) throw httpError(400, `Not in this backup: ${unknown.join(', ')}`)
        const wanted = header.collections.filter((c) => chosen.includes(c.name))

        let safety = null
        if (safetyBackup) safety = await writeBackup(db, { kind: 'pre-restore', by, info })

        // Load into temporary collections
        const temps = wanted.map((c) => `${c.name}${TEMP_SUFFIX}`)
        const existing = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name))
        for (const temp of temps) if (existing.has(temp)) await db.collection(temp).drop()
        try {
            for (const c of wanted) {
                const options = EJSON.deserialize(c.options ?? {})
                await db.createCollection(`${c.name}${TEMP_SUFFIX}`, options)
            }
            const batches = new Map(wanted.map((c) => [c.name, []]))
            const flush = async (collection) => {
                const docs = batches.get(collection)
                if (!docs.length) return
                batches.set(collection, [])
                await db.collection(`${collection}${TEMP_SUFFIX}`).insertMany(docs, { ordered: true })
            }
            await readBackup(file, async (collection, doc) => {
                const batch = batches.get(collection)
                if (!batch) return
                batch.push(doc)
                if (batch.length >= BATCH) await flush(collection)
            })
            for (const collection of batches.keys()) await flush(collection)
            for (const c of wanted) {
                if (c.indexes?.length) await db.collection(`${c.name}${TEMP_SUFFIX}`).createIndexes(c.indexes)
            }
        } catch (err) {
            for (const temp of temps) await db.collection(temp).drop().catch(() => {})
            throw err
        }

        // Swap them in, one collection at a time
        const counts = {}
        for (const c of wanted) {
            await db.collection(`${c.name}${TEMP_SUFFIX}`).rename(c.name, { dropTarget: true })
            counts[c.name] = await db.collection(c.name).countDocuments()
        }
        const total = Object.values(counts).reduce((a, b) => a + b, 0)
        log.warn('backups', `Backup: restored ${name} (${wanted.length} collections, ${total} documents, ${Date.now() - started} ms)${by ? ` by ${by}` : ''}${safety ? ` - previous data saved in ${safety.name}` : ''}`)
        return { name, collections: counts, safetyBackup: safety?.name ?? null }
    })
}

/**
 * Saves an uploaded backup file from a stream. It is checked before it is kept. `maxBytes`
 * limits the compressed size.
 */
async function saveUpload(stream, { maxBytes = 512 * 1024 * 1024 } = {}) {
    const dir = backupDir()
    await fs.promises.mkdir(dir, { recursive: true })
    const name = newName('upload')
    const file = path.join(dir, name)
    const temp = `${file}.part`
    let size = 0
    try {
        await pipeline(
            stream,
            async function* (source) {
                for await (const chunk of source) {
                    size += chunk.length
                    if (size > maxBytes) throw httpError(413, `The file is too large (max ${Math.round(maxBytes / 1024 / 1024)} MB)`)
                    yield chunk
                }
            },
            fs.createWriteStream(temp, { flags: 'wx' }),
        )
        const { header, counts } = await readBackup(temp).catch((err) => {
            throw err.status ? err : httpError(400, `Not a valid backup file: ${err.message}`)
        })
        await fs.promises.rename(temp, file)
        const meta = summary(name, header, counts, size)
        await fs.promises.writeFile(metaFileOf(name), JSON.stringify(meta))
        log('backups', `Backup: ${name} uploaded (${meta.documents} documents, originally from ${header.createdAt})`)
        return meta
    } catch (err) {
        await fs.promises.rm(temp, { force: true })
        throw err
    }
}

/**
 * Whether the backup folder survives the container being replaced (Watchtower recreates it on
 * every update): outside Docker always; inside, only when it is on a mounted volume.
 */
function isPersistent(dir = backupDir()) {
    if (!fs.existsSync('/.dockerenv')) return true
    try {
        const mounts = fs
            .readFileSync('/proc/self/mountinfo', 'utf8')
            .split('\n')
            .map((line) => line.split(' ')[4])
            .filter((point) => point && point !== '/')
        return mounts.some((point) => dir === point || dir.startsWith(`${point}/`))
    } catch {
        return true // can't tell
    }
}

const isBusy = () => busy

module.exports = {
    createBackup,
    restoreBackup,
    listBackups,
    getBackup,
    deleteBackup,
    saveUpload,
    readBackup,
    lastAutoBackup,
    isPersistent,
    isBusy,
    backupDir,
    keepAuto,
    fileOf,
    checkName,
    SKIP_COLLECTIONS,
}
