const test = require('node:test')
const assert = require('node:assert')

test('the version is the one in package.json, with the commit given by CI', () => {
    process.env.GIT_COMMIT = 'abcdef1234567890abcdef1234567890abcdef12'
    process.env.GIT_COMMIT_DATE = '2026-12-06T19:00:00Z'
    delete require.cache[require.resolve('../lib/version')]
    const { version } = require('../lib/version')
    assert.strictEqual(version.number, require('../package.json').version)
    assert.strictEqual(version.shortCommit, 'abcdef1')
    assert.strictEqual(version.date.toISOString(), '2026-12-06T19:00:00.000Z')
})

test('compares semantic versions by number, not as text', () => {
    const { compareVersions } = require('../lib/version')
    assert.ok(compareVersions('2.10.0', '2.9.3') > 0)
    assert.ok(compareVersions('2.1.0', '2.1.1') < 0)
    assert.strictEqual(compareVersions('3.0.0', '3.0.0'), 0)
})
