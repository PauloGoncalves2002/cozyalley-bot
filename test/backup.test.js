const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const zlib = require('node:zlib')
const { Readable } = require('node:stream')
const { ObjectId, Long, Int32, Double } = require('mongoose').mongo
const backup = require('../lib/backup')

// A tiny in-memory stand-in for the parts of the MongoDB driver's Db that lib/backup.js uses.
function fakeDb(initial = {}) {
    const store = new Map() // name -> { docs, options, indexes }
    const add = (name, options = {}) => store.set(name, { docs: [], options, indexes: [{ v: 2, key: { _id: 1 }, name: '_id_' }] })
    for (const [name, docs] of Object.entries(initial)) {
        add(name)
        store.get(name).docs.push(...docs)
    }
    const cursor = (items) => ({ toArray: async () => items, batchSize: () => cursor(items), [Symbol.asyncIterator]: () => items[Symbol.asyncIterator]?.() ?? items.values() })
    const collection = (name) => ({
        listIndexes: () => cursor(structuredClone(store.get(name)?.indexes ?? [])),
        find: () => cursor([...(store.get(name)?.docs ?? [])]),
        insertMany: async (docs) => {
            if (!store.has(name)) add(name)
            const col = store.get(name)
            if (col.failInsert) throw new Error('insert failed')
            col.docs.push(...docs)
        },
        createIndexes: async (specs) => store.get(name).indexes.push(...specs.map((s) => ({ v: 2, ...s }))),
        rename: async (to, { dropTarget }) => {
            if (store.has(to) && !dropTarget) throw new Error('target exists')
            store.set(to, store.get(name))
            store.delete(name)
        },
        drop: async () => store.delete(name),
        countDocuments: async () => store.get(name)?.docs.length ?? 0,
    })
    return {
        databaseName: 'TestDb',
        store,
        collection,
        createCollection: async (name, options) => add(name, options),
        listCollections: () => cursor([...store.entries()].map(([name, c]) => ({ name, type: 'collection', options: c.options }))),
    }
}

function useTempDir() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-test-'))
    process.env.BACKUP_DIR = dir
    return dir
}

const sample = () => ({
    users: [
        { _id: new ObjectId(), discordId: '111', rank: new Int32(3), birthday: new Date('2000-12-30T00:00:00Z') },
        { _id: new ObjectId(), discordId: '222', rank: new Int32(1), linktree: null },
    ],
    userxps: [{ _id: new ObjectId(), discordId: '111', callXp: new Double(12.5), big: Long.fromString('9007199254740993') }],
    botLogs: [{ _id: new ObjectId(), msg: 'not backed up' }],
})

test('a backup and restore bring every document back with its exact types', async () => {
    useTempDir()
    const data = sample()
    const db = fakeDb(data)
    db.store.get('users').indexes.push({ v: 2, key: { discordId: 1 }, name: 'discordId_1', unique: true })

    const made = await backup.createBackup(db, { kind: 'manual', by: 'tester' })
    assert.equal(made.kind, 'manual')
    assert.deepEqual(made.collections, [{ name: 'users', count: 2 }, { name: 'userxps', count: 1 }]) // no botLogs
    assert.equal(made.documents, 3)

    // Everything changes after the backup...
    db.store.get('users').docs = [{ _id: new ObjectId(), discordId: '999' }]
    db.store.get('userxps').docs = []
    db.store.get('users').indexes = [db.store.get('users').indexes[0]]

    const result = await backup.restoreBackup(db, made.name, { by: 'tester' })
    assert.deepEqual(result.collections, { users: 2, userxps: 1 })
    assert.ok(result.safetyBackup?.startsWith('cozyalley-pre-restore-'))

    const users = db.store.get('users').docs
    assert.equal(users.length, 2)
    assert.ok(users[0]._id.equals(data.users[0]._id))
    assert.ok(users[0].birthday instanceof Date)
    assert.equal(users[0].birthday.toISOString(), '2000-12-30T00:00:00.000Z')
    assert.ok(users[0].rank instanceof Int32)
    assert.equal(users[1].linktree, null)
    const xp = db.store.get('userxps').docs[0]
    assert.ok(xp.callXp instanceof Double)
    assert.equal(xp.big.toString(), '9007199254740993')
    assert.ok(db.store.get('users').indexes.some((i) => i.name === 'discordId_1' && i.unique))
    assert.ok(!db.store.has('users__restoring'))
    assert.equal(db.store.get('botLogs').docs.length, 1) // left alone

    // ...and the safety backup holds the data from just before the restore
    const safety = await backup.getBackup(result.safetyBackup)
    assert.deepEqual(safety.collections, [{ name: 'users', count: 1 }, { name: 'userxps', count: 0 }])
})

test('only the chosen collections are restored', async () => {
    useTempDir()
    const db = fakeDb(sample())
    const { name } = await backup.createBackup(db)
    db.store.get('users').docs = []
    db.store.get('userxps').docs = []
    await backup.restoreBackup(db, name, { collections: ['userxps'], safetyBackup: false })
    assert.equal(db.store.get('users').docs.length, 0)
    assert.equal(db.store.get('userxps').docs.length, 1)
    await assert.rejects(backup.restoreBackup(db, name, { collections: ['nope'] }), /Not in this backup/)
})

test('a failed restore leaves the current data untouched', async () => {
    useTempDir()
    const db = fakeDb(sample())
    const { name } = await backup.createBackup(db)
    db.store.get('users').docs = [{ discordId: 'current' }]
    const createCollection = db.createCollection
    db.createCollection = async (n, o) => {
        await createCollection(n, o)
        if (n === 'userxps__restoring') db.store.get(n).failInsert = true
    }
    await assert.rejects(backup.restoreBackup(db, name, { safetyBackup: false }), /insert failed/)
    assert.deepEqual(db.store.get('users').docs, [{ discordId: 'current' }])
    assert.ok(![...db.store.keys()].some((n) => n.endsWith('__restoring')))
})

test('damaged, incomplete and foreign files are refused', async () => {
    const dir = useTempDir()
    const db = fakeDb(sample())
    const { name } = await backup.createBackup(db)
    const lines = zlib.gunzipSync(fs.readFileSync(path.join(dir, name))).toString().trim().split('\n')

    const write = (file, text) => fs.writeFileSync(path.join(dir, file), zlib.gzipSync(text))
    write('cozyalley-manual-cut.jsonl.gz', lines.slice(0, -1).join('\n')) // no end marker
    await assert.rejects(backup.restoreBackup(db, 'cozyalley-manual-cut.jsonl.gz'), /incomplete/)
    write('cozyalley-manual-missing.jsonl.gz', [lines[0], lines.at(-1)].join('\n')) // documents missing
    await assert.rejects(backup.restoreBackup(db, 'cozyalley-manual-missing.jsonl.gz'), /incomplete/)
    write('cozyalley-manual-other.jsonl.gz', '{"hello":"world"}\n')
    await assert.rejects(backup.readBackup(path.join(dir, 'cozyalley-manual-other.jsonl.gz')), /not a CozyAlley backup/)
    fs.writeFileSync(path.join(dir, 'cozyalley-manual-notgzip.jsonl.gz'), 'plain text')
    await assert.rejects(backup.readBackup(path.join(dir, 'cozyalley-manual-notgzip.jsonl.gz')))

    const list = await backup.listBackups()
    assert.equal(list.find((b) => b.name === name).error, undefined)
    assert.ok(list.find((b) => b.name === 'cozyalley-manual-cut.jsonl.gz').error)
    assert.equal(db.store.get('users').docs.length, 2) // nothing was touched
})

test('backup names can not leave the backup folder', () => {
    for (const bad of ['../x.jsonl.gz', 'cozyalley-manual-../../etc.jsonl.gz', 'cozyalley-manual-a/b.jsonl.gz', 'other.jsonl.gz', 'cozyalley-manual-x.txt']) {
        assert.throws(() => backup.checkName(bad), /Invalid backup name/, bad)
    }
    assert.equal(backup.checkName('cozyalley-auto-2026-12-07T03-00-00Z.jsonl.gz'), 'cozyalley-auto-2026-12-07T03-00-00Z.jsonl.gz')
})

test('uploads are checked and kept', async () => {
    const dir = useTempDir()
    const db = fakeDb(sample())
    const { name } = await backup.createBackup(db)
    const uploaded = await backup.saveUpload(fs.createReadStream(path.join(dir, name)))
    assert.equal(uploaded.kind, 'upload')
    assert.equal(uploaded.documents, 3)
    await assert.rejects(backup.saveUpload(Readable.from([Buffer.from('nope')])), /Not a backup file/)
    await assert.rejects(backup.saveUpload(fs.createReadStream(path.join(dir, name)), { maxBytes: 10 }), /too large/)
    assert.equal(fs.readdirSync(dir).filter((f) => f.endsWith('.part')).length, 0)
})

test('only the newest automatic backups are kept', async () => {
    const dir = useTempDir()
    const config = require('../config')
    const before = config.backup.keep
    config.backup.keep = 2
    try {
        const db = fakeDb(sample())
        const manual = await backup.createBackup(db, { kind: 'manual' })
        for (let i = 0; i < 4; i++) {
            const made = await backup.createBackup(db, { kind: 'auto' })
            // Make each one look a day older than the next
            const meta = JSON.parse(fs.readFileSync(path.join(dir, `${made.name}.meta.json`)))
            meta.createdAt = new Date(Date.UTC(2026, 0, 1 + i)).toISOString()
            fs.writeFileSync(path.join(dir, `${made.name}.meta.json`), JSON.stringify(meta))
        }
        await backup.createBackup(db, { kind: 'auto' })
        const list = await backup.listBackups()
        assert.equal(list.filter((b) => b.kind === 'auto').length, 2)
        assert.ok(list.some((b) => b.name === manual.name))
        assert.ok(await backup.lastAutoBackup())
    } finally {
        config.backup.keep = before
    }
})

test('two operations can not run at the same time', async () => {
    useTempDir()
    const db = fakeDb(sample())
    const first = backup.createBackup(db)
    await assert.rejects(backup.createBackup(db), /already running/)
    await first
})
