import crypto from 'crypto';
import idempotencyRepository from '../repositories/idempotency.repository.js';
import AppError from '../utils/AppError.js';

function canonicalizeValue(value) {
    if (Array.isArray(value)) {
        return value.map(canonicalizeValue);
    }
    if (value !== null && typeof value === 'object') {
        const sorted = {};
        for (const key of Object.keys(value).sort()) {
            if (value[key] !== undefined) {
                sorted[key] = canonicalizeValue(value[key]);
            }
        }
        return sorted;
    }
    return value;
}

function hashRequestBody(body) {
    const canonicalJson = JSON.stringify(canonicalizeValue(body ?? {}));
    return crypto.createHash('sha256').update(canonicalJson).digest('hex');
}

function parseCachedBody(rawBody) {
    return typeof rawBody === 'string' ? JSON.parse(rawBody) : rawBody;
}

function sendInProgressConflict(res) {
    res.set('Retry-After', '1');
    return res.status(409).json({
        status: 'error',
        message: 'A request with this Idempotency-Key is currently in progress. Please retry shortly.'
    });
}

async function acquireOrReplayRecord({
    idempotencyKey,
    userId,
    method,
    path,
    requestHash,
    ttlSeconds,
    lockTimeoutSeconds
}) {
    const initialAttempt = await idempotencyRepository.tryInsertProcessing({
        idempotencyKey,
        userId,
        method,
        path,
        requestHash,
        ttlSeconds
    });

    if (initialAttempt.acquired) {
        return { action: 'execute', recordId: initialAttempt.id };
    }

    const existing = await idempotencyRepository.findByScope({
        userId,
        method,
        path,
        idempotencyKey,
        lockTimeoutSeconds
    });

    if (!existing) {
        return { action: 'conflict' };
    }

    if (!existing.is_expired && existing.request_hash !== requestHash) {
        throw new AppError('Idempotency-Key cannot be reused with a different request payload', 422);
    }

    if (!existing.is_expired && existing.status === 'completed') {
        return {
            action: 'replay',
            status: existing.response_status,
            body: parseCachedBody(existing.response_body)
        };
    }

    const canReacquire =
        existing.is_expired ||
        existing.status === 'failed' ||
        (existing.status === 'processing' && existing.is_lock_stale);

    if (!canReacquire) {
        return { action: 'conflict' };
    }

    const reacquired = await idempotencyRepository.tryReacquireLock({
        id: existing.id,
        requestHash,
        ttlSeconds,
        lockTimeoutSeconds
    });

    return reacquired ? { action: 'execute', recordId: existing.id } : { action: 'conflict' };
}

/**
 * Atomic Idempotency Middleware Factory.
 * Guarantees at-least-once HTTP retries execute state mutations at most once.
 */
export function idempotencyMiddleware({
    required = true,
    ttlSeconds = 86400,
    lockTimeoutSeconds = 60
} = {}) {
    return async (req, res, next) => {
        const rawKey = req.get('Idempotency-Key');

        if (!rawKey || rawKey.trim().length === 0) {
            if (required) {
                throw new AppError('Idempotency-Key header is required', 400);
            }
            return next();
        }

        const idempotencyKey = rawKey.trim();
        if (idempotencyKey.length > 128) {
            throw new AppError('Idempotency-Key must be 128 characters or fewer', 400);
        }

        const userId = req.user?.id;
        if (!userId) {
            throw new AppError('Authentication required before idempotency check', 401);
        }

        const resolution = await acquireOrReplayRecord({
            idempotencyKey,
            userId,
            method: req.method.toUpperCase(),
            path: `${req.baseUrl}${req.path}`,
            requestHash: hashRequestBody(req.body),
            ttlSeconds,
            lockTimeoutSeconds
        });

        if (resolution.action === 'replay') {
            res.set('X-Idempotency-Replayed', 'true');
            return res.status(resolution.status).json(resolution.body);
        }

        if (resolution.action === 'conflict') {
            return sendInProgressConflict(res);
        }

        const { recordId } = resolution;
        req.idempotencyKey = idempotencyKey;

        const originalJson = res.json.bind(res);
        let persisted = false;

        res.json = async (body) => {
            if (!persisted) {
                persisted = true;
                const statusCode = res.statusCode || 200;

                try {
                    if (statusCode >= 500) {
                        await idempotencyRepository.markFailed(recordId);
                    } else {
                        await idempotencyRepository.markCompleted({
                            id: recordId,
                            responseStatus: statusCode,
                            responseBody: body
                        });
                    }
                } catch (persistError) {
                    console.error('Failed to persist idempotency response:', persistError);
                    await idempotencyRepository.markFailed(recordId).catch(() => {});
                }
            }

            res.set('X-Idempotency-Replayed', 'false');
            return originalJson(body);
        };

        res.on('close', () => {
            if (!persisted && !res.writableEnded) {
                persisted = true;
                idempotencyRepository.markFailed(recordId).catch(() => {});
            }
        });

        return next();
    };
}

export default idempotencyMiddleware;
