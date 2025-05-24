// tests/test-logging.js
const fs = require('fs');
const path = require('path');
const setupLogging = require('../features/logging-handler.js'); // Adjust path if necessary

// THIS IS A TEST SCRIPT AND SHOULD BE RUN MANUALLY OR WITH A TEST RUNNER
console.log('Starting logging test...');

const rootDir = path.join(__dirname, '..');
const settingsPath = path.join(rootDir, 'settings.json');
const logsDir = path.join(rootDir, 'logs');
const settingsBackupPath = path.join(rootDir, 'settings.json.backup');

if (fs.existsSync(settingsPath)) fs.copyFileSync(settingsPath, settingsBackupPath);

function getCurrentDateLogfileName() {
    return new Date().toISOString().slice(0, 10) + '.log';
}

// Test 1: Log creation
console.log('Testing log creation...');
fs.writeFileSync(settingsPath, JSON.stringify({ testMode: false, logDays: 1 }));
// Clear existing logs for a clean test, or ensure unique messages
if (fs.existsSync(logsDir)) fs.rmSync(logsDir, { recursive: true, force: true });

// We need to re-require console or manage its state if it's already modified
// For simplicity, this test assumes it can call setupLogging fresh.
// In a real test suite, you'd manage module caching or use a child process.
const originalConsoleLog = console.log; // Preserve original console.log for test output
setupLogging(JSON.parse(fs.readFileSync(settingsPath, 'utf8'))); // Initialize logging

const testMessage = 'This is a test log message: ' + Date.now();
console.log(testMessage); // This should go to file via the hooked console.log

const logFileName = getCurrentDateLogfileName();
const logFilePath = path.join(logsDir, logFileName);

if (!fs.existsSync(logFilePath)) {
    originalConsoleLog.error('Logging Test FAILED: Log file was not created.');
} else {
    const logContent = fs.readFileSync(logFilePath, 'utf8');
    if (!logContent.includes(testMessage)) {
        originalConsoleLog.error('Logging Test FAILED: Test message not found in log file.');
    } else {
        originalConsoleLog.log('Logging Test (creation) PASSED.');
    }
}
console.log = originalConsoleLog; // Restore console.log for test runner output

// Test 2: Log cleanup
console.log('Testing log cleanup...');
const oldLogFileName = '2000-01-01.log';
const oldLogFilePath = path.join(logsDir, oldLogFileName);
if (!fs.existsSync(logsDir)) fs.mkdirSync(logsDir, { recursive: true });
fs.writeFileSync(oldLogFilePath, 'This is an old log file.');

// Re-run setupLogging, simulating a new day/app start with logDays: 1
fs.writeFileSync(settingsPath, JSON.stringify({ testMode: false, logDays: 1 }));
setupLogging(JSON.parse(fs.readFileSync(settingsPath, 'utf8')));

if (fs.existsSync(oldLogFilePath)) {
    originalConsoleLog.error('Logging Test (cleanup) FAILED: Old log file was not deleted.');
} else {
    originalConsoleLog.log('Logging Test (cleanup) PASSED.');
}
console.log = originalConsoleLog; // Restore again

// Cleanup
if (fs.existsSync(settingsBackupPath)) fs.renameSync(settingsBackupPath, settingsPath); else if(fs.existsSync(settingsPath)) fs.unlinkSync(settingsPath);
// if (fs.existsSync(logsDir)) fs.rmSync(logsDir, { recursive: true, force: true }); // Optionally clean up logs dir
originalConsoleLog.log('Finished logging test. Original settings restored.');
