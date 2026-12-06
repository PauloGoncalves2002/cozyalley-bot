const test = require('node:test')
const assert = require('node:assert')
const { archiveDate } = require('../commands/mod/backupsurveys')

const channel = { createdAt: new Date('2022-01-01T12:00:00Z') }

test('reads the date of current archive names', () => {
    assert.strictEqual(archiveDate('2026-12-06', channel), '2026-12-06')
})

test('reads the date of names from older versions of the bot', () => {
    assert.strictEqual(archiveDate('sun-mar-07-2021-084827-gmt0000-coordinated-universal-time', channel), '2021-03-07')
    assert.strictEqual(archiveDate('sat-may-29-2021-1012-gmt0100-hora-de-verão-da-europa-ocidental', channel), '2021-05-29')
})

test("falls back to the channel's creation date", () => {
    assert.strictEqual(archiveDate('something-else', channel), '2022-01-01')
})

const { surveyMember } = require('../commands/mod/backupsurveys')
const { Collection, OverwriteType } = require('discord.js')

const withOverwrites = (name, overwrites) => ({
    name,
    permissionOverwrites: { cache: new Collection(overwrites.map((o) => [o.id, o])) },
})

test("finds the member from the channel's name", () => {
    assert.strictEqual(surveyMember(withOverwrites('541342541979713538-wed-mar-31-2021', [])), '541342541979713538')
})

test("finds the member from the channel's permission overwrites when the name doesn't say", () => {
    const channel = withOverwrites('📝│welcome-survey', [
        { id: '782340543350308894', type: OverwriteType.Role },
        { id: '597134184326103063', type: OverwriteType.Member },
    ])
    assert.strictEqual(surveyMember(channel), '597134184326103063')
    assert.strictEqual(surveyMember(withOverwrites('📝│welcome-survey', [])), null)
})
