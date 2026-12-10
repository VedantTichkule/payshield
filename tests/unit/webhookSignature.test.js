import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { signWebhookPayload, verifyWebhookSignature } from '../../src/utils/webhookSignature.js';

describe('Day 10 Unit Tests — Webhook HMAC SHA-256 Verification', () => {
    const secret = 'test_webhook_secret_1234567890';
    const rawBody = JSON.stringify({ eventId: 'evt_1', eventType: 'payment.succeeded', amount: '50.0000' });

    it('verifies a valid timestamped HMAC SHA-256 signature', () => {
        const now = 1_750_000_000;
        const headerValue = signWebhookPayload({ rawBody, secret, timestamp: now });
        const result = verifyWebhookSignature({
            headerValue,
            rawBody,
            secret,
            toleranceSeconds: 300,
            nowSeconds: now + 10
        });
        assert.equal(result.timestamp, now);
    });

    it('rejects tampered request payloads', () => {
        const now = 1_750_000_000;
        const headerValue = signWebhookPayload({ rawBody, secret, timestamp: now });
        const tamperedBody = rawBody.replace('50.0000', '5000.0000');

        assert.throws(
            () =>
                verifyWebhookSignature({
                    headerValue,
                    rawBody: tamperedBody,
                    secret,
                    toleranceSeconds: 300,
                    nowSeconds: now
                }),
            { statusCode: 401 }
        );
    });

    it('rejects expired or overly skewed timestamps (replay attack defense)', () => {
        const oldTimestamp = 1_750_000_000;
        const headerValue = signWebhookPayload({ rawBody, secret, timestamp: oldTimestamp });

        assert.throws(
            () =>
                verifyWebhookSignature({
                    headerValue,
                    rawBody,
                    secret,
                    toleranceSeconds: 300,
                    nowSeconds: oldTimestamp + 301
                }),
            { statusCode: 401 }
        );
    });

    it('rejects missing or malformed signature headers', () => {
        assert.throws(
            () => verifyWebhookSignature({ headerValue: '', rawBody, secret }),
            { statusCode: 401 }
        );
        assert.throws(
            () => verifyWebhookSignature({ headerValue: 't=123,v1=bad', rawBody, secret }),
            { statusCode: 401 }
        );
    });
});
