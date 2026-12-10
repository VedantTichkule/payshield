import { describe, it, mock, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import pool from '../../src/config/db.js';
import walletRepository from '../../src/repositories/wallet.repository.js';
import accountRepository from '../../src/repositories/account.repository.js';
import ledgerEntryRepository from '../../src/repositories/ledgerEntry.repository.js';
import transferService from '../../src/services/transfer.service.js';

describe('Day 10 Unit Tests — Transfer Service Lock Ordering & Rollback (Mocked DB)', () => {
    afterEach(() => {
        mock.restoreAll();
    });

    it('locks wallets and accounts in deterministic ascending ID order and rolls back on insufficient funds', async () => {
        const fakeConn = {
            query: mock.fn(async () => [[]]),
            beginTransaction: mock.fn(async () => {}),
            commit: mock.fn(async () => {}),
            rollback: mock.fn(async () => {}),
            release: mock.fn(() => {})
        };

        let capturedLockOrder = null;

        mock.method(pool, 'getConnection', async () => fakeConn);
        mock.method(walletRepository, 'findByIdsForUpdate', async (ids) => {
            capturedLockOrder = ids;
            return [
                { id: 5, user_id: 99, currency: 'USD', status: 'Active' },
                { id: 20, user_id: 42, currency: 'USD', status: 'Active' }
            ];
        });
        mock.method(accountRepository, 'findByWalletIdsForUpdate', async () => [
            { id: 50, wallet_id: 5, account_number: 'WALLET_USD_5', type: 'Liability' },
            { id: 200, wallet_id: 20, account_number: 'WALLET_USD_20', type: 'Liability' }
        ]);
        mock.method(ledgerEntryRepository, 'getAccountBalanceSummary', async () => ({
            total_debits: '0.0000',
            total_credits: '15.0000',
            entry_count: 1
        }));

        await assert.rejects(
            () =>
                transferService.transfer({
                    senderUserId: 42,
                    senderRole: 'CUSTOMER',
                    fromWalletId: 20,
                    toWalletId: 5,
                    amount: '25.0000'
                }),
            (err) => err.statusCode === 400 && err.message.includes('Insufficient wallet balance')
        );

        assert.deepEqual(capturedLockOrder, [5, 20]);
        assert.equal(fakeConn.rollback.mock.callCount(), 1);
        assert.equal(fakeConn.commit.mock.callCount(), 0);
        assert.equal(fakeConn.release.mock.callCount(), 1);
    });
});
