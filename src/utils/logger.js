import winston from 'winston';

const env = process.env.NODE_ENV || 'development';
const isProduction = env === 'production';

const productionFormat = winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json()
);

const developmentFormat = winston.format.combine(
    winston.format.colorize(),
    winston.format.timestamp({ format: 'HH:mm:ss' }),
    winston.format.printf(({ timestamp, level, message, ...meta }) => {
        const metaStr = Object.keys(meta).length > 0 ? ` ${JSON.stringify(meta)}` : '';
        return `${timestamp} [${level}]: ${message}${metaStr}`;
    })
);

export const logger = winston.createLogger({
    level: env === 'test' ? 'error' : process.env.LOG_LEVEL || 'info',
    defaultMeta: { service: 'payshield-ledger' },
    format: isProduction ? productionFormat : developmentFormat,
    transports: [new winston.transports.Console()]
});

logger.morganStream = {
    write: (message) => {
        logger.info('http_request', { http: message.trim() });
    }
};

export default logger;
