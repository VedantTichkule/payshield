import { describe, it, mock, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import pool from '../../src/config/db.js';
import accountRepository from '../../src/repositories/account.repository.js';
import transactionRepository from '../../src/repositories/transaction.repository.js';
import ledgerEntryRepository from '../../src/repositories/ledgerEntry.repository.js';
import ledgerService from '../../src/services/ledger.service.js';

describe('Day 10 Unit Tests — Ledger Service (Mocked DB Connections)', () => {
    afterEach(() => {
        mock.restoreAll();
    });

    it('rejects unbalanced journal entries before touching the database pool', async () => {
        const getConnMock = mock.method(pool, 'getConnection');

        await assert.rejects(
            () =>
                ledgerService.postJournalEntry({
                    referenceId: 'UNIT_UNBAL_1',
                    description: 'Unbalanced unit test',
                    entries: [
                        { accountId: 1, direction: 'debit', amount: '100.0000' },
                        { accountId: 2, direction: 'credit', amount: '99.9999' }
                    ]
                }),
            (err) => err.statusCode === 400 && err.message.includes('Unbalanced journal entry')
        );

        assert.equal(getConnMock.mock.callCount(), 0);
    });

    it('rejects single-sided entries lacking a debit or credit leg', async () => {
        await assert.rejects(
            () =>
                ledgerService.postJournalEntry({
                    referenceId: 'UNIT_SINGLE_LEG',
                    description: 'Two debits',
                    entries: [
                        { accountId: 1, direction: 'debit', amount: '50.00' },
                        { accountId: 2, direction: 'debit', amount: '50.00' }
                    ]
                }),
            { statusCode: 400 }
        );
    });

    it('rolls back and releases connection if an account is missing', async () => {
        const fakeConn = {
            beginTransaction: mock.fn(async () => {}),
            commit: mock.fn(async () => {}),
            rollback: mock.fn(async () => {}),
            release: mock.fn(() => {})
        };

        mock.method(pool, 'getConnection', async () => fakeConn);
        mock.method(transactionRepository, 'findByReferenceId', async () => null);
        mock.method(accountRepository, 'findByIds', async () => [
            { id: 1, wallet_id: null, account_number: 'PLATFORM_CASH_ASSET', type: 'Asset' }
        ]);

        await assert.rejects(
            () =>
                ledgerService.postJournalEntry({
                    referenceId: 'UNIT_MISSING_ACC',
                    description: 'Missing dest account',
                    entries: [
                        { accountId: 1, direction: 'debit', amount: '25.00' },
                        { accountId: 999, direction: 'credit', amount: '25.00' }
                    ]
                }),
            (err) => err.statusCode === 404 && err.message.includes('999')
        );

        assert.equal(fakeConn.beginTransaction.mock.callCount(), 1);
        assert.equal(fakeConn.rollback.mock.callCount(), 1);
        assert.equal(fakeConn.commit.mock.callCount(), 0);
        assert.equal(fakeConn.release.mock.callCount(), 1);
    });

    it('computes normal balances accurately for Asset vs Liability accounts', async () => {
        mock.method(accountRepository, 'findById', async (id) =>
            id === 1
                ? { id: 1, wallet_id: null, account_number: 'SYS_ASSET', name: 'Asset', type: 'Asset' }
                : { id: 2, wallet_id: 1, account_number: 'WALLET_1', name: 'Liability', type: 'Liability' }
        );
        mock.method(ledgerEntryRepository, 'getAccountBalanceSummary', async () => ({
            total_debits: '120.5000',
            total_credits: '20.0000',
            entry_count: 2
        }));

        const assetRes = await ledgerService.getAccountBalance(1);
        assert.equal(assetRes.normalBalanceSide, 'debit');
        assert.equal(assetRes.balance, '100.5000');

        const liabilityRes = await ledgerService.getAccountBalance(2);
        assert.equal(liabilityRes.normalBalanceSide, 'credit');
        assert.equal(liabilityRes.balance, '-100.5000');
    });
});
