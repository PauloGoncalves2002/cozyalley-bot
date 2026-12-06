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
