import assert from 'node:assert/strict';
import http from 'node:http';
import dotenv from 'dotenv';
import app from '../../src/app.js';
import pool from '../../src/config/db.js';
import { signWebhookPayload } from '../../src/utils/webhookSignature.js';

dotenv.config();

async function api(baseUrl, method, path, { token, headers: extra = {}, body, rawBody } = {}) {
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
    return { status: res.status, json };
}

async function runConcurrency50StressTest() {
    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const ts = Date.now();
    const password = 'Password123!';

    try {
        console.log('Setting up 50-concurrent debit stress test...');

        const regAlice = await api(baseUrl, 'POST', '/api/auth/register', {
            body: { fullName: 'Stress Sender', email: `stress_sender_${ts}@payshield.dev`, password }
        });
        const regBob = await api(baseUrl, 'POST', '/api/auth/register', {
            body: { fullName: 'Stress Receiver', email: `stress_recv_${ts}@payshield.dev`, password }
        });
        const regAdmin = await api(baseUrl, 'POST', '/api/auth/register', {
            body: { fullName: 'Stress Admin', email: `stress_admin_${ts}@payshield.dev`, password }
        });

        const aliceToken = regAlice.json.data.accessToken;
        const bobToken = regBob.json.data.accessToken;

        await pool.query("UPDATE users SET role = 'ADMIN' WHERE id = ?", [regAdmin.json.data.user.id]);
        const loginAdmin = await api(baseUrl, 'POST', '/api/auth/login', {
            body: { email: `stress_admin_${ts}@payshield.dev`, password }
        });
        const adminToken = loginAdmin.json.data.accessToken;

        const wA = await api(baseUrl, 'POST', '/api/ledger/wallets', {
            token: aliceToken,
            body: { currency: 'USD' }
        });
        const wB = await api(baseUrl, 'POST', '/api/ledger/wallets', {
            token: bobToken,
            body: { currency: 'USD' }
        });

        const aliceWalletId = wA.json.data.wallet.id;
        const aliceAccountId = wA.json.data.account.id;
        const bobWalletId = wB.json.data.wallet.id;
        const bobAccountId = wB.json.data.account.id;

        // Fund Alice with $200.0000 via Day 8 top-up + signed webhook
        const topupRes = await api(baseUrl, 'POST', '/api/wallets/topup', {
            token: aliceToken,
            headers: { 'Idempotency-Key': `stress-topup-${ts}` },
            body: { walletId: aliceWalletId, amount: '200.0000' }
        });
        assert.equal(topupRes.status, 201);

        const topupRef = topupRes.json.data.topupIntent.referenceId;
        const webhookBody = JSON.stringify({
            eventId: `evt_stress_${ts}`,
            eventType: 'payment.succeeded',
            data: { topupReferenceId: topupRef, amount: '200.0000', currency: 'USD' }
        });
        const sig = signWebhookPayload({ rawBody: webhookBody, secret: process.env.WEBHOOK_SECRET });
        const settleRes = await api(baseUrl, 'POST', '/api/webhooks/payment-gateway', {
            headers: { 'X-PayShield-Signature': sig },
            rawBody: webhookBody
        });
        assert.equal(settleRes.status, 200);

        // Fire 50 simultaneous $10.0000 debit transfers against Alice's $200.0000 balance
        const CONCURRENT_REQUESTS = 50;
        const startMs = performance.now();

        const results = await Promise.all(
            Array.from({ length: CONCURRENT_REQUESTS }, (_, idx) =>
                api(baseUrl, 'POST', '/api/transfers', {
                    token: aliceToken,
                    headers: { 'Idempotency-Key': `stress50-${ts}-${idx}` },
                    body: {
                        fromWalletId: aliceWalletId,
                        toWalletId: bobWalletId,
                        amount: '10.0000',
                        description: `Concurrent debit #${idx + 1}`
                    }
                })
            )
        );

        const durationMs = Math.round(performance.now() - startMs);

        const succeeded = results.filter((r) => r.status === 201);
        const insufficient = results.filter(
            (r) => r.status === 400 && String(r.json?.message).includes('Insufficient wallet balance')
        );
        const unexpected = results.filter(
            (r) => r.status !== 201 && !(r.status === 400 && String(r.json?.message).includes('Insufficient wallet balance'))
        );

        assert.equal(unexpected.length, 0, `Unexpected responses: ${JSON.stringify(unexpected)}`);
        assert.equal(succeeded.length, 20, 'Exactly 20 of 50 $10 debits must succeed against $200 balance');
        assert.equal(insufficient.length, 30, 'Exactly 30 debits must reject with Insufficient wallet balance');

        const aliceBal = await api(baseUrl, 'GET', `/api/ledger/accounts/${aliceAccountId}/balance`, {
            token: aliceToken
        });
        const bobBal = await api(baseUrl, 'GET', `/api/ledger/accounts/${bobAccountId}/balance`, {
            token: bobToken
        });
        assert.equal(aliceBal.json.data.balance, '0.0000', 'Sender balance must never overdraft below zero');
        assert.equal(bobBal.json.data.balance, '200.0000', 'Receiver balance must equal exact $200.0000');

        const trialRes = await api(baseUrl, 'GET', '/api/ledger/trial-balance', { token: adminToken });
        assert.equal(trialRes.status, 200);
        assert.equal(trialRes.json.data.isBalanced, true);
        assert.equal(trialRes.json.data.imbalancedTransactionCount, 0);

        console.log(
            JSON.stringify(
                {
                    status: 'STRESS_50_PASSED',
                    totalRequests: CONCURRENT_REQUESTS,
                    succeeded: succeeded.length,
                    rejectedInsufficient: insufficient.length,
                    unexpectedErrors: unexpected.length,
                    durationMs,
                    senderFinalBalance: aliceBal.json.data.balance,
                    receiverFinalBalance: bobBal.json.data.balance,
                    trialBalance: {
                        isBalanced: trialRes.json.data.isBalanced,
                        grandTotalDebits: trialRes.json.data.grandTotalDebits,
                        grandTotalCredits: trialRes.json.data.grandTotalCredits
                    }
                },
                null,
                2
            )
        );
    } finally {
        await new Promise((resolve) => server.close(resolve));
        await pool.end();
    }
}

runConcurrency50StressTest().catch((error) => {
    console.error('Stress test failed:', error);
    process.exit(1);
});
