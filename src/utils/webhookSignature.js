import crypto from 'crypto';
import AppError from './AppError.js';

/**
 * Generates an HMAC SHA-256 signature header in `t=<unix>,v1=<hex>` format.
 */
export function signWebhookPayload({
    rawBody,
    secret,
    timestamp = Math.floor(Date.now() / 1000)
}) {
    if (!secret) {
        throw new AppError('Webhook secret is required for signing', 500);
    }

    const bodyStr = typeof rawBody === 'string' ? rawBody : JSON.stringify(rawBody);
    const signedPayload = `${timestamp}.${bodyStr}`;
    const signature = crypto.createHmac('sha256', secret).update(signedPayload).digest('hex');
    return `t=${timestamp},v1=${signature}`;
}

function parseSignatureHeader(headerValue) {
    if (!headerValue || typeof headerValue !== 'string') {
        throw new AppError('Missing X-PayShield-Signature header', 401);
    }

    const parts = headerValue.split(',').reduce((acc, part) => {
        const [key, ...rest] = part.trim().split('=');
        if (key && rest.length > 0) {
            acc[key.trim()] = rest.join('=').trim();
        }
        return acc;
    }, {});

    const timestamp = Number(parts.t);
    const v1 = parts.v1;

    if (!Number.isInteger(timestamp) || timestamp <= 0 || !v1 || !/^[a-f0-9]{64}$/i.test(v1)) {
        throw new AppError('Malformed X-PayShield-Signature header', 401);
    }

    return { timestamp, v1: v1.toLowerCase() };
}

/**
 * Verifies webhook authenticity using timestamp window + constant-time HMAC SHA-256 comparison.
 */
export function verifyWebhookSignature({
    headerValue,
    rawBody,
    secret,
    toleranceSeconds = 300,
    nowSeconds = Math.floor(Date.now() / 1000)
}) {
    if (!secret) {
        throw new AppError('Webhook verification secret is not configured', 500);
    }

    const { timestamp, v1 } = parseSignatureHeader(headerValue);

    if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) {
        throw new AppError('Webhook timestamp outside allowed tolerance window', 401);
    }

    const bodyStr = typeof rawBody === 'string' ? rawBody : String(rawBody ?? '');
    const expectedHex = crypto
        .createHmac('sha256', secret)
        .update(`${timestamp}.${bodyStr}`)
        .digest('hex');

    const providedBuf = Buffer.from(v1, 'hex');
    const expectedBuf = Buffer.from(expectedHex, 'hex');

    if (providedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(providedBuf, expectedBuf)) {
        throw new AppError('Invalid webhook HMAC signature', 401);
    }

    return { timestamp, signature: v1 };
}
