const test = require('node:test')
const assert = require('node:assert/strict')
const { fieldOf, parseDate, parseValue, profileOf, editProfile } = require('../lib/profile')
const xpStore = require('../lib/xpStore')

test('field names in English and Portuguese', () => {
    assert.equal(fieldOf('genero'), 'gender')
    assert.equal(fieldOf('Descrição'), 'description')
    assert.equal(fieldOf('aniversario'), 'birthday')
    assert.equal(fieldOf('idioma'), 'language')
    assert.equal(fieldOf('nope'), null)
})

test('dates are day-month-year or year-month-day, real and in the past', () => {
    assert.equal(parseDate('30-12-2000').toISOString(), '2000-12-30T00:00:00.000Z')
    assert.equal(parseDate('5/1/1999').toISOString(), '1999-01-05T00:00:00.000Z')
    assert.equal(parseDate('2000-12-30').toISOString(), '2000-12-30T00:00:00.000Z')
    assert.equal(parseDate('31-02-2000'), null)
    assert.equal(parseDate('12-30-2000'), null) // month 30
    assert.equal(parseDate('01-01-2999'), null)
    assert.equal(parseDate('ontem'), null)
})

test('values are checked and "-" removes', () => {
    assert.deepEqual(parseValue('gender', 'F'), { value: 'f' })
    assert.deepEqual(parseValue('gender', 'masculino'), { value: 'm' })
    assert.match(parseValue('gender', 'x').error, /M or F/)
    assert.deepEqual(parseValue('location', '-'), { clear: true })
    assert.deepEqual(parseValue('language', 'PT'), { value: 'pt' })
    assert.deepEqual(parseValue('linktree', 'https://linktr.ee/abc'), { value: 'abc' })
    assert.match(parseValue('description', 'x'.repeat(1001)).error, /1000/)
})

function fakeUsers(doc) {
    const updates = []
    return {
        updates,
        findOne: () => ({ lean: async () => doc }),
        updateOne: async (filter, update) => updates.push([filter, update]),
    }
}
const ME = '111111111111111111'
const OTHER = '222222222222222222'

test('members edit their own profile', async () => {
    const Users = fakeUsers({ discordId: ME, gender: 'm', local: 'Lisboa' })
    const r = await editProfile(ME, { genero: 'f', location: '-', description: 'Olá' }, { id: ME, tag: 'me', mod: false }, { Users })
    assert.equal(r.ok, true)
    assert.deepEqual(r.changed, ['gender', 'location', 'description'])
    assert.deepEqual(Users.updates[0], [{ discordId: ME }, { $set: { gender: 'f', description: 'Olá' }, $unset: { local: 1 } }])
    assert.equal(r.profile.location, null)
})

test("only mods edit someone else's profile", async () => {
    const Users = fakeUsers({ discordId: OTHER })
    assert.match((await editProfile(OTHER, { gender: 'm' }, { id: ME, mod: false }, { Users })).error, /Only mods/)
    assert.equal((await editProfile(OTHER, { gender: 'm' }, { id: ME, mod: true }, { Users })).ok, true)
    assert.equal((await editProfile(OTHER, { gender: 'm' }, { id: null, tag: 'admin', mod: true }, { Users })).ok, true) // panel login without Discord
})

test('a birthday already set can only be changed by a mod', async () => {
    const set = { discordId: ME, birthday: new Date('2000-12-30T00:00:00Z') }
    assert.match((await editProfile(ME, { birthday: '01-01-2001' }, { id: ME, mod: false }, { Users: fakeUsers(set) })).error, /ask a mod/)
    assert.equal((await editProfile(ME, { birthday: '01-01-2001' }, { id: ME, mod: true }, { Users: fakeUsers(set) })).ok, true)
    const empty = fakeUsers({ discordId: ME })
    assert.equal((await editProfile(ME, { birthday: '30-12-2000' }, { id: ME, mod: false }, { Users: empty })).ok, true)
    assert.equal(profileOf(set).birthday, '2000-12-30')
})

test('no profile before the survey, and unchanged values are not saved', async () => {
    assert.match((await editProfile(ME, { gender: 'm' }, { id: ME }, { Users: fakeUsers(null) })).error, /welcome survey/)
    const Users = fakeUsers({ discordId: ME, gender: 'm' })
    const r = await editProfile(ME, { gender: 'M' }, { id: ME }, { Users })
    assert.deepEqual(r.changed, [])
    assert.equal(Users.updates.length, 0)
    assert.match((await editProfile(ME, { age: '3' }, { id: ME }, { Users })).error, /Unknown field/)
})

test('a slash command is worth the same XP as a message', () => {
    const at = new Date('2026-12-17T12:00:00Z')
    const base = { u: ME, t: 'msg', at, ch: '782340549495619615', cat: null }
    const slash = xpStore.worth({ ...base, sl: true })
    assert.deepEqual(slash, xpStore.worth(base))
    assert.ok(slash.xp > 0)
    assert.equal(slash.key, 'botChat') // moves the last message time, like a message
})
