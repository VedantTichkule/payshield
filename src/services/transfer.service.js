import crypto from 'crypto';
import pool from '../config/db.js';
import walletRepository from '../repositories/wallet.repository.js';
import accountRepository from '../repositories/account.repository.js';
import ledgerEntryRepository from '../repositories/ledgerEntry.repository.js';
import ledgerService from './ledger.service.js';
import {
    parseToMinorUnits,
    parseSignedMinorUnits,
    formatFromMinorUnits
} from '../utils/money.js';
import AppError from '../utils/AppError.js';

const MAX_DEADLOCK_RETRIES = 3;

function isDeadlockError(error) {
    return error?.code === 'ER_LOCK_DEADLOCK' || error?.errno === 1213;
}

export const transferService = {
    async transfer({
        senderUserId,
        senderRole = 'CUSTOMER',
        fromWalletId,
        toWalletId,
        amount,
        description,
        referenceId
    }) {
        const sourceWalletId = Number(fromWalletId);
        const destWalletId = Number(toWalletId);

        if (!Number.isInteger(sourceWalletId) || sourceWalletId <= 0) {
            throw new AppError('Invalid fromWalletId', 400);
        }
        if (!Number.isInteger(destWalletId) || destWalletId <= 0) {
            throw new AppError('Invalid toWalletId', 400);
        }
        if (sourceWalletId === destWalletId) {
            throw new AppError('Cannot transfer funds to the same wallet', 400);
        }

        const transferUnits = parseToMinorUnits(amount);
        const formattedAmount = formatFromMinorUnits(transferUnits);

        let cleanDescription = 'Peer-to-peer wallet transfer';
        if (description !== undefined && description !== null) {
            cleanDescription = String(description).trim();
            if (cleanDescription.length === 0) {
                throw new AppError('Description cannot be blank', 400);
            }
            if (cleanDescription.length > 255) {
                throw new AppError('Description must be 255 characters or fewer', 400);
            }
        }

        const txReferenceId = referenceId
            ? String(referenceId).trim()
            : `TX_${crypto.randomUUID()}`;

        if (txReferenceId.length === 0 || txReferenceId.length > 64) {
            throw new AppError('referenceId must be between 1 and 64 characters', 400);
        }

        for (let attempt = 1; attempt <= MAX_DEADLOCK_RETRIES; attempt += 1) {
            try {
                return await this._executeLockedTransfer({
                    senderUserId,
                    senderRole,
                    sourceWalletId,
                    destWalletId,
                    transferUnits,
                    formattedAmount,
                    cleanDescription,
                    txReferenceId
                });
            } catch (error) {
                if (isDeadlockError(error) && attempt < MAX_DEADLOCK_RETRIES) {
                    const backoffMs = 15 * attempt + Math.floor(Math.random() * 20);
                    await new Promise((resolve) => setTimeout(resolve, backoffMs));
                    continue;
                }
                throw error;
            }
        }
    },

    async _executeLockedTransfer({
        senderUserId,
        senderRole,
        sourceWalletId,
        destWalletId,
        transferUnits,
        formattedAmount,
        cleanDescription,
        txReferenceId
    }) {
        const connection = await pool.getConnection();

        try {
            // READ COMMITTED prevents stale MVCC snapshots after waiting on FOR UPDATE locks
            await connection.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
            await connection.beginTransaction();

            // Two-Phase Locking (Growing Phase) with deterministic ID ordering to eliminate AB-BA deadlocks
            const sortedWalletIds = [sourceWalletId, destWalletId].sort((a, b) => a - b);
            const lockedWallets = await walletRepository.findByIdsForUpdate(sortedWalletIds, connection);

            const walletMap = new Map(lockedWallets.map((w) => [w.id, w]));
            const sourceWallet = walletMap.get(sourceWalletId);
            const destWallet = walletMap.get(destWalletId);

            if (!sourceWallet) {
                throw new AppError(`Source wallet ${sourceWalletId} not found`, 404);
            }
            if (!destWallet) {
                throw new AppError(`Destination wallet ${destWalletId} not found`, 404);
            }

            if (senderRole !== 'ADMIN' && sourceWallet.user_id !== senderUserId) {
                throw new AppError('Forbidden: you do not own the source wallet', 403);
            }

            if (sourceWallet.status !== 'Active') {
                throw new AppError(`Source wallet is ${sourceWallet.status} and cannot send funds`, 400);
            }
            if (destWallet.status !== 'Active') {
                throw new AppError(`Destination wallet is ${destWallet.status} and cannot receive funds`, 400);
            }

            if (sourceWallet.currency !== destWallet.currency) {
                throw new AppError(
                    `Currency mismatch: cannot transfer from ${sourceWallet.currency} to ${destWallet.currency}`,
                    400
                );
            }

            const lockedAccounts = await accountRepository.findByWalletIdsForUpdate(
                sortedWalletIds,
                connection
            );
            const accountByWalletId = new Map(lockedAccounts.map((acc) => [acc.wallet_id, acc]));
            const sourceAccount = accountByWalletId.get(sourceWalletId);
            const destAccount = accountByWalletId.get(destWalletId);

            if (!sourceAccount || !destAccount) {
                throw new AppError('Paired ledger account missing for wallet', 500);
            }

            // Read available balance strictly UNDER exclusive FOR UPDATE lock
            const summary = await ledgerEntryRepository.getAccountBalanceSummary(
                sourceAccount.id,
                connection
            );
            const debitUnits = parseSignedMinorUnits(summary.total_debits);
            const creditUnits = parseSignedMinorUnits(summary.total_credits);
            const availableUnits = creditUnits - debitUnits; // Liability normal balance = Credits - Debits

            if (availableUnits < transferUnits) {
                throw new AppError(
                    `Insufficient wallet balance: available ${formatFromMinorUnits(availableUnits)}, requested ${formattedAmount}`,
                    400
                );
            }

            const posted = await ledgerService.postJournalEntry(
                {
                    referenceId: txReferenceId,
                    description: cleanDescription,
                    entries: [
                        {
                            accountId: sourceAccount.id,
                            direction: 'debit',
                            amount: formattedAmount
                        },
                        {
                            accountId: destAccount.id,
                            direction: 'credit',
                            amount: formattedAmount
                        }
                    ]
                },
                connection
            );

            // Two-Phase Locking (Shrinking Phase): commits atomically and releases row locks
            await connection.commit();

            return {
                ...posted,
                transfer: {
                    fromWalletId: sourceWalletId,
                    toWalletId: destWalletId,
                    currency: sourceWallet.currency,
                    amount: formattedAmount,
                    sourceBalanceBefore: formatFromMinorUnits(availableUnits),
                    sourceBalanceAfter: formatFromMinorUnits(availableUnits - transferUnits)
                }
            };
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }
};

export default transferService;
