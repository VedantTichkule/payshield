import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import dotenv from 'dotenv';
import app from '../../src/app.js';
import pool from '../../src/config/db.js';
import { signWebhookPayload } from '../../src/utils/webhookSignature.js';

dotenv.config();

describe('Day 8 & Day 9 Integration — Top-Ups, HMAC Webhooks & CTE/Window Analytics', () => {
    let server;
    let baseUrl;
    let aliceToken;
    let bobToken;
    let adminToken;
    let aliceWalletId;
    let aliceAccountId;
    let bobWalletId;
    const ts = Date.now();

    async function api(method, path, { token, headers: extra = {}, body, rawBody } = {}) {
        const headers = { ...extra };
        if (token) headers.Authorization = `Bearer ${token}`;
        if (body !== undefined || rawBody !== undefined) {
            headers['Content-Type'] = 'application/json';
        }

        const res = await fetch(`${baseUrl}${path}`, {
            method,
            headers,
            body: rawBody !== undefined ? rawBody : body !== undefined ? JSON.stringify(body) : undefined
        });
        const json = await res.json();
        return { status: res.status, headers: res.headers, json };
    }

    before(async () => {
        server = http.createServer(app);
        await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
        baseUrl = `http://127.0.0.1:${server.address().port}`;

        const password = 'Password123!';
        const regAlice = await api('POST', '/api/auth/register', {
            body: { fullName: 'D89 Alice', email: `d89_alice_${ts}@payshield.dev`, password }
        });
        const regBob = await api('POST', '/api/auth/register', {
            body: { fullName: 'D89 Bob', email: `d89_bob_${ts}@payshield.dev`, password }
        });
        const regAdmin = await api('POST', '/api/auth/register', {
            body: { fullName: 'D89 Admin', email: `d89_admin_${ts}@payshield.dev`, password }
        });

        aliceToken = regAlice.json.data.accessToken;
        bobToken = regBob.json.data.accessToken;

        await pool.query("UPDATE users SET role = 'ADMIN' WHERE id = ?", [regAdmin.json.data.user.id]);
        const loginAdmin = await api('POST', '/api/auth/login', {
            body: { email: `d89_admin_${ts}@payshield.dev`, password }
        });
        adminToken = loginAdmin.json.data.accessToken;

        const wA = await api('POST', '/api/ledger/wallets', { token: aliceToken, body: { currency: 'USD' } });
        const wB = await api('POST', '/api/ledger/wallets', { token: bobToken, body: { currency: 'USD' } });
        aliceWalletId = wA.json.data.wallet.id;
        aliceAccountId = wA.json.data.account.id;
        bobWalletId = wB.json.data.wallet.id;
    });

    after(async () => {
        await new Promise((resolve) => server.close(resolve));
        await pool.end();
    });

    it('processes top-up intent -> signed webhook -> deduplication -> statement window functions', async () => {
        // 1. Initiate top-up intent ($125.50) with Idempotency-Key
        const topupKey = `topup-${ts}`;
        const intentRes = await api('POST', '/api/wallets/topup', {
            token: aliceToken,
            headers: { 'Idempotency-Key': topupKey },
            body: { walletId: aliceWalletId, amount: '125.50' }
        });
        assert.equal(intentRes.status, 201);
        const topupRef = intentRes.json.data.topupIntent.reference_id ?? intentRes.json.data.topupIntent.referenceId;
        assert.equal(intentRes.json.data.topupIntent.status, 'pending');

        // Replay top-up creation idempotently
        const intentReplay = await api('POST', '/api/wallets/topup', {
            token: aliceToken,
            headers: { 'Idempotency-Key': topupKey },
            body: { walletId: aliceWalletId, amount: '125.50' }
        });
        assert.equal(intentReplay.status, 201);
        assert.equal(intentReplay.headers.get('x-idempotency-replayed'), 'true');

        // Wallet balance must STILL be 0.0000 before webhook settles
        const preWebhookBal = await api('GET', `/api/ledger/accounts/${aliceAccountId}/balance`, {
            token: aliceToken
        });
        assert.equal(preWebhookBal.json.data.balance, '0.0000');

        const webhookPayload = {
            eventId: `evt_ok_${ts}`,
            eventType: 'payment.succeeded',
            data: {
                topupReferenceId: topupRef,
                amount: '125.5000',
                currency: 'USD'
            }
        };
        const rawBody = JSON.stringify(webhookPayload);

        // 2. Reject invalid HMAC signature & stale timestamp
        const badSigRes = await api('POST', '/api/webhooks/payment-gateway', {
            headers: { 'X-PayShield-Signature': `t=${Math.floor(Date.now() / 1000)},v1=${'0'.repeat(64)}` },
            rawBody
        });
        assert.equal(badSigRes.status, 401);

        const staleTimestamp = Math.floor(Date.now() / 1000) - 900;
        const staleSig = signWebhookPayload({
            rawBody,
            secret: process.env.WEBHOOK_SECRET,
            timestamp: staleTimestamp
        });
        const staleRes = await api('POST', '/api/webhooks/payment-gateway', {
            headers: { 'X-PayShield-Signature': staleSig },
            rawBody
        });
        assert.equal(staleRes.status, 401);

        // 3. Deliver valid HMAC-signed webhook
        const validSig = signWebhookPayload({ rawBody, secret: process.env.WEBHOOK_SECRET });
        const webhookOk = await api('POST', '/api/webhooks/payment-gateway', {
            headers: { 'X-PayShield-Signature': validSig },
            rawBody
        });
        assert.equal(webhookOk.status, 200);
        assert.equal(webhookOk.json.data.processed, true);
        assert.equal(webhookOk.json.data.duplicate, false);
        assert.equal(webhookOk.json.data.topupIntent.status, 'succeeded');

        // 4. Replay exact same webhook event -> deduplicated cleanly, balance NOT doubled
        const webhookDup = await api('POST', '/api/webhooks/payment-gateway', {
            headers: { 'X-PayShield-Signature': validSig },
            rawBody
        });
        assert.equal(webhookDup.status, 200);
        assert.equal(webhookDup.json.data.duplicate, true);

        const postWebhookBal = await api('GET', `/api/ledger/accounts/${aliceAccountId}/balance`, {
            token: aliceToken
        });
        assert.equal(postWebhookBal.json.data.balance, '125.5000');

        // 5. Also verify payment.failed webhook marks intent failed without crediting
        const failIntent = await api('POST', '/api/wallets/topup', {
            token: aliceToken,
            headers: { 'Idempotency-Key': `topup-fail-${ts}` },
            body: { walletId: aliceWalletId, amount: '50.00' }
        });
        const failRef = failIntent.json.data.topupIntent.referenceId;
        const failRaw = JSON.stringify({
            eventId: `evt_fail_${ts}`,
            eventType: 'payment.failed',
            data: { topupReferenceId: failRef, amount: '50.0000', currency: 'USD' }
        });
        const failSig = signWebhookPayload({ rawBody: failRaw, secret: process.env.WEBHOOK_SECRET });
        const failWebhookRes = await api('POST', '/api/webhooks/payment-gateway', {
            headers: { 'X-PayShield-Signature': failSig },
            rawBody: failRaw
        });
        assert.equal(failWebhookRes.status, 200);
        assert.equal(failWebhookRes.json.data.topupIntent.status, 'failed');

        // 6. Execute two P2P transfers to create multi-entry history for Window Function statement
        const tx1 = await api('POST', '/api/transfers', {
            token: aliceToken,
            headers: { 'Idempotency-Key': `stmt-t1-${ts}` },
            body: { fromWalletId: aliceWalletId, toWalletId: bobWalletId, amount: '25.50', description: 'Rent split' }
        });
        assert.equal(tx1.status, 201);

        const tx2 = await api('POST', '/api/transfers', {
            token: aliceToken,
            headers: { 'Idempotency-Key': `stmt-t2-${ts}` },
            body: { fromWalletId: aliceWalletId, toWalletId: bobWalletId, amount: '10.00', description: 'Coffee' }
        });
        assert.equal(tx2.status, 201);

        // 7. Day 9: Query CTE + Window Function Statement
        const stmtRes = await api('GET', `/api/analytics/accounts/${aliceAccountId}/statement?limit=10`, {
            token: aliceToken
        });
        assert.equal(stmtRes.status, 200);
        const { period, entries } = stmtRes.json.data;
        assert.equal(period.closingBalance, '90.0000'); // 125.50 - 25.50 - 10.00
        assert.equal(entries.length, 3);
        // Ordered newest first: running balances should be 90.0000, 100.0000, 125.5000
        assert.equal(entries[0].runningBalance, '90.0000');
        assert.equal(entries[1].runningBalance, '100.0000');
        assert.equal(entries[2].runningBalance, '125.5000');

        // Customer IDOR guard on analytics
        const bobPeek = await api('GET', `/api/analytics/accounts/${aliceAccountId}/statement`, {
            token: bobToken
        });
        assert.equal(bobPeek.status, 403);

        // Daily summary window function check
        const dailyRes = await api('GET', `/api/analytics/accounts/${aliceAccountId}/daily-summary`, {
            token: aliceToken
        });
        assert.equal(dailyRes.status, 200);
        assert.equal(dailyRes.json.data.days[0].endOfDayBalance, '90.0000');

        // Platform analytics + EXPLAIN index check
        const platformRes = await api(
            'GET',
            `/api/analytics/platform-summary?explainAccountId=${aliceAccountId}`,
            { token: adminToken }
        );
        assert.equal(platformRes.status, 200);
        assert.ok(platformRes.json.data.statementQueryPlan.length >= 1);
        assert.ok(platformRes.json.data.statementQueryPlan[0].key, 'EXPLAIN must report an index key used');

        // 8. Frontend-readiness checks: CORS exposed headers, recipient email lookup, dev webhook simulator
        const corsRes = await api('GET', `/api/ledger/accounts/${aliceAccountId}/balance`, {
            token: aliceToken,
            headers: { Origin: 'http://localhost:5173' }
        });
        assert.equal(corsRes.status, 200);
        assert.equal(corsRes.headers.get('access-control-allow-origin'), 'http://localhost:5173');
        assert.equal(corsRes.headers.get('access-control-allow-credentials'), 'true');
        assert.ok(
            String(corsRes.headers.get('access-control-expose-headers')).includes('X-Idempotency-Replayed')
        );

        const lookupRes = await api(
            'GET',
            `/api/wallets/lookup?email=${encodeURIComponent(`d89_bob_${ts}@payshield.dev`)}&currency=USD`,
            { token: aliceToken }
        );
        assert.equal(lookupRes.status, 200);
        assert.equal(lookupRes.json.data.recipient.walletId, bobWalletId);
        assert.equal(lookupRes.json.data.recipient.recipientName, 'D89 Bob');
        assert.equal(lookupRes.json.data.recipient.balance, undefined);

        const simIntent = await api('POST', '/api/wallets/topup', {
            token: aliceToken,
            headers: { 'Idempotency-Key': `sim-topup-${ts}` },
            body: { walletId: aliceWalletId, amount: '10.00' }
        });
        assert.equal(simIntent.status, 201);
        const simRef = simIntent.json.data.topupIntent.referenceId;

        const simSettle = await api('POST', `/api/wallets/topups/${simRef}/simulate`, {
            token: aliceToken,
            body: { outcome: 'succeeded' }
        });
        assert.equal(simSettle.status, 200);
        assert.equal(simSettle.json.data.topupIntent.status, 'succeeded');

        const finalBal = await api('GET', `/api/ledger/accounts/${aliceAccountId}/balance`, {
            token: aliceToken
        });
        assert.equal(finalBal.json.data.balance, '100.0000');
    });
});
