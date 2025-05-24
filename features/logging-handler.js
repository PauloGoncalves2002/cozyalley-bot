// features/logging-handler.js
const fs = require('fs');
const path = require('path');

module.exports = (settings) => {
    if (!settings || typeof settings.logDays !== 'number' || settings.logDays <= 0) {
        return; // No logging or invalid settings
    }

    const logDir = path.join(__dirname, '..', 'logs'); // Assumes logs dir is at root, and this file is in features/
    if (!fs.existsSync(logDir)) {
        fs.mkdirSync(logDir, { recursive: true });
    }

    // 1. Implement log cleanup
    try {
        const files = fs.readdirSync(logDir);
        const today = new Date();
        files.forEach(file => {
            if (!file.match(/^\d{4}-\d{2}-\d{2}\.log$/)) return; // Skip non-log files

            const filePath = path.join(logDir, file);
            const fileDateParts = file.substring(0, 10).split('-');
            const fileDate = new Date(parseInt(fileDateParts[0]), parseInt(fileDateParts[1]) - 1, parseInt(fileDateParts[2]));
            
            const diffTime = Math.abs(today - fileDate);
            const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

            if (diffDays > settings.logDays) {
                fs.unlinkSync(filePath);
                console.log(`Deleted old log file: ${file}`); // This console.log won't go to file initially
            }
        });
    } catch (err) {
        console.error('Error cleaning up old log files:', err); // This too
    }

    // 2. Setup daily log file and override console methods
    const todayStr = new Date().toISOString().slice(0, 10);
    const logFilePath = path.join(logDir, `${todayStr}.log`);
    const logStream = fs.createWriteStream(logFilePath, { flags: 'a' });

    const originalConsoleLog = console.log;
    const originalConsoleWarn = console.warn;
    const originalConsoleError = console.error;

    const logToFile = (level, ...args) => {
        const timestamp = new Date().toISOString();
        const message = args.map(arg => typeof arg === 'object' ? JSON.stringify(arg, null, 2) : arg).join(' ');
        logStream.write(`[${timestamp}] [${level.toUpperCase()}] ${message}\n`);
    };

    console.log = (...args) => {
        originalConsoleLog.apply(console, args);
        logToFile('log', ...args);
    };

    console.warn = (...args) => {
        originalConsoleWarn.apply(console, args);
        logToFile('warn', ...args);
    };

    console.error = (...args) => {
        originalConsoleError.apply(console, args);
        logToFile('error', ...args);
    };
    
    originalConsoleLog(`Logging initialized. Log file: ${logFilePath}. Log retention: ${settings.logDays} days.`);
};
