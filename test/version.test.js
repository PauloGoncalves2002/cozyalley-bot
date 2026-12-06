const test = require('node:test')
const assert = require('node:assert')

test('builds the version from the commit count given by CI', () => {
    process.env.GIT_COMMIT = 'abcdef1234567890abcdef1234567890abcdef12'
    process.env.GIT_COMMIT_COUNT = '81'
    process.env.GIT_COMMIT_DATE = '2026-12-06T19:00:00Z'
    delete require.cache[require.resolve('../lib/version')]
    const { version } = require('../lib/version')
    const [major, minor] = require('../package.json').version.split('.')
    assert.strictEqual(version.number, `${major}.${minor}.81`)
    assert.strictEqual(version.shortCommit, 'abcdef1')
    assert.strictEqual(version.date.toISOString(), '2026-12-06T19:00:00.000Z')
})
