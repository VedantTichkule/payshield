const isProduction = process.env.NODE_ENV === 'production';

function emit(level, message, meta = {}) {
    if (isProduction) {
        const entry = {
            timestamp: new Date().toISOString(),
            level,
            service: 'payshield-ledger',
            message,
            ...meta
        };
        const stream = level === 'error' ? process.stderr : process.stdout;
        stream.write(`${JSON.stringify(entry)}\n`);
        return;
    }

    const metaSuffix = Object.keys(meta).length > 0 ? ` ${JSON.stringify(meta)}` : '';
    const line = `[${level.toUpperCase()}] ${message}${metaSuffix}`;
    if (level === 'error') {
        console.error(line);
    } else {
        console.log(line);
    }
}

export const logger = {
    info: (message, meta) => emit('info', message, meta),
    warn: (message, meta) => emit('warn', message, meta),
    error: (message, meta) => emit('error', message, meta),
    morganStream: {
        write: (message) => emit('info', 'http_request', { raw: message.trim() })
    }
};

export default logger;
