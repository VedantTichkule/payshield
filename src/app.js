import crypto from 'crypto';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';
import pool from './config/db.js';
import logger from './utils/logger.js';
import authRoutes from './routes/auth.routes.js';
import ledgerRoutes from './routes/ledger.routes.js';
import transferRoutes from './routes/transfer.routes.js';
import topupRoutes from './routes/topup.routes.js';
import webhookRoutes from './routes/webhook.routes.js';
import analyticsRoutes from './routes/analytics.routes.js';
import errorHandler from './middleware/error.middleware.js';

const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:3000,http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

const app = express();
app.set('trust proxy', 1);
app.use(helmet());
app.use(cors({
    origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
            return callback(null, true);
        }
        return callback(null, false);
    },
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'X-PayShield-Signature', 'X-Request-Id'],
    exposedHeaders: ['X-Idempotency-Replayed', 'Retry-After', 'X-Request-Id']
}));

app.use((req, res, next) => {
    const requestId = req.get('X-Request-Id') || crypto.randomUUID();
    req.requestId = requestId;
    res.set('X-Request-Id', requestId);
    next();
});

// Preserve raw UTF-8 payload buffer for constant-time HMAC webhook verification
app.use(express.json({
    verify: (req, res, buf) => {
        req.rawBody = buf.toString('utf8');
    }
}));
app.use(cookieParser());

morgan.token('request-id', (req) => req.requestId || '-');
app.use(
    morgan(':request-id :method :url :status :res[content-length] - :response-time ms', {
        stream: logger.morganStream
    })
);

app.get('/health', async (req, res) => {
    try {
        await pool.query('SELECT 1');
        return res.status(200).json({
            status: 'healthy',
            database: 'connected',
            uptimeSeconds: Math.floor(process.uptime()),
            timestamp: new Date().toISOString(),
            service: 'PayShield Ledger Engine'
        });
    } catch (error) {
        logger.error('Health check failed', { requestId: req.requestId, error: error.message });
        return res.status(503).json({
            status: 'unhealthy',
            database: 'disconnected',
            timestamp: new Date().toISOString(),
            service: 'PayShield Ledger Engine'
        });
    }
});

app.use('/api/auth', authRoutes);
app.use('/api/ledger', ledgerRoutes);
app.use('/api/transfers', transferRoutes);
app.use('/api/wallets', topupRoutes);
app.use('/api/webhooks', webhookRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use(errorHandler);

export default app;
