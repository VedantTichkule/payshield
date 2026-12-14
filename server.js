import dotenv from 'dotenv';
import app from './src/app.js';
import pool, { testConnection } from './src/config/db.js';
import logger from './src/utils/logger.js';

dotenv.config();
const PORT = process.env.PORT || 5000;

let server;

async function startServer() {
    try {
        await testConnection();
        server = app.listen(PORT, () => {
            logger.info('PayShield server started', {
                port: Number(PORT),
                env: process.env.NODE_ENV || 'development',
                healthUrl: `http://localhost:${PORT}/health`
            });
        });
    } catch (error) {
        logger.error('Server startup aborted due to DB connection failure', {
            error: error.message
        });
        process.exit(1);
    }
}

async function shutdown(signal) {
    logger.info('Graceful shutdown initiated', { signal });
    if (server) {
        await new Promise((resolve) => server.close(resolve));
    }
    await pool.end();
    logger.info('Database pool closed cleanly');
    process.exit(0);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

startServer();
