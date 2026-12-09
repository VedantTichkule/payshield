import crypto from 'crypto';
import pool from '../config/db.js';
import userRepository from '../repositories/user.repository.js';
import walletRepository from '../repositories/wallet.repository.js';
import accountRepository from '../repositories/account.repository.js';
import transactionRepository from '../repositories/transaction.repository.js';
import ledgerEntryRepository from '../repositories/ledgerEntry.repository.js';
import {
    parseToMinorUnits,
    parseSignedMinorUnits,
    formatFromMinorUnits
} from '../utils/money.js';
import AppError from '../utils/AppError.js';

const DEBIT_NORMAL_TYPES = new Set(['Asset', 'Expense']);
const CREDIT_NORMAL_TYPES = new Set(['Liability', 'Equity', 'Revenue']);
const VALID_DIRECTIONS = new Set(['debit', 'credit']);

function computeNormalBalanceUnits(accountType, debitUnits, creditUnits) {
    if (DEBIT_NORMAL_TYPES.has(accountType)) {
        return debitUnits - creditUnits;
    }
    if (CREDIT_NORMAL_TYPES.has(accountType)) {
        return creditUnits - debitUnits;
    }
    throw new AppError(`Unsupported account type: ${accountType}`, 500);
}

function getNormalBalanceSide(accountType) {
    return DEBIT_NORMAL_TYPES.has(accountType) ? 'debit' : 'credit';
}

export const ledgerService = {
    async createWalletWithAccount({ userId, currency = 'USD' }) {
        const normalizedCurrency = String(currency || 'USD').trim().toUpperCase();
        if (!/^[A-Z]{3,10}$/.test(normalizedCurrency)) {
            throw new AppError('Currency must be a valid 3-10 letter code (e.g. USD, INR, EUR)', 400);
        }

        const user = await userRepository.findById(userId);
        if (!user) {
            throw new AppError('User not found', 404);
        }

        const existingWallet = await walletRepository.findByUserAndCurrency(userId, normalizedCurrency);
        if (existingWallet) {
            throw new AppError(`Wallet already exists for currency ${normalizedCurrency}`, 409);
        }

        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();

            const wallet = await walletRepository.create(
                {
                    userId,
                    currency: normalizedCurrency,
                    status: 'Active'
                },
                connection
            );

            const accountNumber = `WALLET_${normalizedCurrency}_${wallet.id}`;
            const account = await accountRepository.create(
                {
                    walletId: wallet.id,
                    accountNumber,
                    name: `${normalizedCurrency} Customer Wallet #${wallet.id}`,
                    type: 'Liability'
                },
                connection
            );

            await connection.commit();
            return { wallet, account };
        } catch (error) {
            await connection.rollback();
            if (error.code === 'ER_DUP_ENTRY') {
                throw new AppError(`Wallet already exists for currency ${normalizedCurrency}`, 409);
            }
            throw error;
        } finally {
            connection.release();
        }
    },

    async getUserWalletsWithBalances(userId) {
        const wallets = await walletRepository.findByUserId(userId);

        const enriched = await Promise.all(
            wallets.map(async (wallet) => {
                const accounts = await accountRepository.findByWalletId(wallet.id);
                const account = accounts[0] || null;

                if (!account) {
                    return { wallet, account: null, balance: '0.0000' };
                }

                const summary = await ledgerEntryRepository.getAccountBalanceSummary(account.id);
                const debitUnits = parseSignedMinorUnits(summary.total_debits);
                const creditUnits = parseSignedMinorUnits(summary.total_credits);
                const balanceUnits = computeNormalBalanceUnits(account.type, debitUnits, creditUnits);

                return {
                    wallet,
                    account: {
                        id: account.id,
                        accountNumber: account.account_number,
                        name: account.name,
                        type: account.type
                    },
                    balance: formatFromMinorUnits(balanceUnits),
                    postedEntryCount: Number(summary.entry_count)
                };
            })
        );

        return enriched;
    },

    async postJournalEntry({ referenceId, description, entries }, externalConnection = null) {
        if (!description || typeof description !== 'string' || description.trim().length === 0) {
            throw new AppError('Transaction description is required', 400);
        }

        const cleanDescription = description.trim();
        if (cleanDescription.length > 255) {
            throw new AppError('Description must be 255 characters or fewer', 400);
        }

        const txReferenceId = referenceId
            ? String(referenceId).trim()
            : `TX_${crypto.randomUUID()}`;

        if (txReferenceId.length === 0 || txReferenceId.length > 64) {
            throw new AppError('referenceId must be between 1 and 64 characters', 400);
        }

        if (!Array.isArray(entries) || entries.length < 2) {
            throw new AppError('A journal entry requires at least 2 ledger entries (debit and credit)', 400);
        }

        let totalDebitUnits = 0n;
        let totalCreditUnits = 0n;
        let debitCount = 0;
        let creditCount = 0;

        const normalizedEntries = entries.map((entry, index) => {
            const accountId = Number(entry?.accountId);
            if (!Number.isInteger(accountId) || accountId <= 0) {
                throw new AppError(`Entry at index ${index} has an invalid accountId`, 400);
            }

            const direction = String(entry?.direction || '').trim().toLowerCase();
            if (!VALID_DIRECTIONS.has(direction)) {
                throw new AppError(`Entry at index ${index} must have direction 'debit' or 'credit'`, 400);
            }

            const units = parseToMinorUnits(entry?.amount);

            if (direction === 'debit') {
                totalDebitUnits += units;
                debitCount += 1;
            } else {
                totalCreditUnits += units;
                creditCount += 1;
            }

            return {
                accountId,
                direction,
                amount: formatFromMinorUnits(units)
            };
        });

        if (debitCount === 0 || creditCount === 0) {
            throw new AppError('A journal entry must include at least one debit leg and one credit leg', 400);
        }

        // Core Double-Entry Accounting Invariant: sum(Debits) === sum(Credits)
        if (totalDebitUnits !== totalCreditUnits) {
            throw new AppError(
                `Unbalanced journal entry: total debits (${formatFromMinorUnits(totalDebitUnits)}) must equal total credits (${formatFromMinorUnits(totalCreditUnits)})`,
                400
            );
        }

        const ownsConnection = !externalConnection;
        const connection = externalConnection || (await pool.getConnection());

        try {
            if (ownsConnection) {
                await connection.beginTransaction();
            }

            const existingTx = await transactionRepository.findByReferenceId(txReferenceId, connection);
            if (existingTx) {
                throw new AppError(`Transaction with referenceId '${txReferenceId}' already exists`, 409);
            }

            const uniqueAccountIds = [...new Set(normalizedEntries.map((e) => e.accountId))];
            const foundAccounts = await accountRepository.findByIds(uniqueAccountIds, connection);

            if (foundAccounts.length !== uniqueAccountIds.length) {
                const foundSet = new Set(foundAccounts.map((acc) => acc.id));
                const missingIds = uniqueAccountIds.filter((id) => !foundSet.has(id));
                throw new AppError(`Account(s) not found: ${missingIds.join(', ')}`, 404);
            }

            // Ensure any wallet-linked accounts belong to Active wallets
            for (const account of foundAccounts) {
                if (account.wallet_id !== null) {
                    const wallet = await walletRepository.findById(account.wallet_id, connection);
                    if (!wallet || wallet.status !== 'Active') {
                        throw new AppError(
                            `Account '${account.account_number}' cannot accept entries because its wallet is ${wallet?.status || 'unavailable'}`,
                            400
                        );
                    }
                }
            }

            const tx = await transactionRepository.create(
                {
                    referenceId: txReferenceId,
                    description: cleanDescription,
                    status: 'pending'
                },
                connection
            );

            await ledgerEntryRepository.createMany(
                normalizedEntries.map((entry) => ({
                    transactionId: tx.id,
                    accountId: entry.accountId,
                    amount: entry.amount,
                    direction: entry.direction
                })),
                connection
            );

            await transactionRepository.markPosted(tx.id, connection);

            if (ownsConnection) {
                await connection.commit();
            }

            const postedTransaction = await transactionRepository.findById(tx.id, connection);
            const postedEntries = await ledgerEntryRepository.findByTransactionId(tx.id, connection);

            return {
                transaction: postedTransaction,
                entries: postedEntries,
                totals: {
                    debits: formatFromMinorUnits(totalDebitUnits),
                    credits: formatFromMinorUnits(totalCreditUnits)
                }
            };
        } catch (error) {
            if (ownsConnection) {
                await connection.rollback();
            }
            throw error;
        } finally {
            if (ownsConnection) {
                connection.release();
            }
        }
    },

    async getAccountBalance(accountId, requester = null) {
        const parsedAccountId = Number(accountId);
        if (!Number.isInteger(parsedAccountId) || parsedAccountId <= 0) {
            throw new AppError('Invalid accountId', 400);
        }

        const account = await accountRepository.findById(parsedAccountId);
        if (!account) {
            throw new AppError('Account not found', 404);
        }

        // Security / IDOR guard: Customers can only inspect their own wallet-linked accounts
        if (requester && requester.role === 'CUSTOMER') {
            if (account.wallet_id === null) {
                throw new AppError('Forbidden: cannot inspect system accounts', 403);
            }
            const wallet = await walletRepository.findById(account.wallet_id);
            if (!wallet || wallet.user_id !== requester.id) {
                throw new AppError('Forbidden: you do not own this account', 403);
            }
        }

        const summary = await ledgerEntryRepository.getAccountBalanceSummary(parsedAccountId);
        const debitUnits = parseSignedMinorUnits(summary.total_debits);
        const creditUnits = parseSignedMinorUnits(summary.total_credits);
        const balanceUnits = computeNormalBalanceUnits(account.type, debitUnits, creditUnits);

        return {
            account: {
                id: account.id,
                walletId: account.wallet_id,
                accountNumber: account.account_number,
                name: account.name,
                type: account.type
            },
            normalBalanceSide: getNormalBalanceSide(account.type),
            totalDebits: formatFromMinorUnits(debitUnits),
            totalCredits: formatFromMinorUnits(creditUnits),
            balance: formatFromMinorUnits(balanceUnits),
            postedEntryCount: Number(summary.entry_count)
        };
    },

    async getJournalEntry(referenceId, requester = null) {
        const cleanRef = String(referenceId || '').trim();
        if (!cleanRef) {
            throw new AppError('referenceId is required', 400);
        }

        const tx = await transactionRepository.findByReferenceId(cleanRef);
        if (!tx) {
            throw new AppError('Transaction not found', 404);
        }

        const entries = await ledgerEntryRepository.findByTransactionId(tx.id);

        // Security / IDOR guard: Customers may only view transactions touching at least one of their wallets
        if (requester && requester.role === 'CUSTOMER') {
            const userWallets = await walletRepository.findByUserId(requester.id);
            const userWalletIds = new Set(userWallets.map((w) => w.id));
            const accountIds = [...new Set(entries.map((e) => e.account_id))];
            const accounts = await accountRepository.findByIds(accountIds);
            const touchesUserWallet = accounts.some(
                (acc) => acc.wallet_id !== null && userWalletIds.has(acc.wallet_id)
            );
            if (!touchesUserWallet) {
                throw new AppError('Forbidden: you do not have access to this transaction', 403);
            }
        }

        let debitUnits = 0n;
        let creditUnits = 0n;
        for (const entry of entries) {
            const units = parseSignedMinorUnits(entry.amount);
            if (entry.direction === 'debit') {
                debitUnits += units;
            } else {
                creditUnits += units;
            }
        }

        return {
            transaction: tx,
            entries,
            totals: {
                debits: formatFromMinorUnits(debitUnits),
                credits: formatFromMinorUnits(creditUnits)
            }
        };
    },

    async getTrialBalance() {
        const rows = await ledgerEntryRepository.getTrialBalance();
        const imbalancedTransactions = await ledgerEntryRepository.findImbalancedPostedTransactions();

        let grandTotalDebitUnits = 0n;
        let grandTotalCreditUnits = 0n;

        const accounts = rows.map((row) => {
            const debitUnits = parseSignedMinorUnits(row.total_debits);
            const creditUnits = parseSignedMinorUnits(row.total_credits);
            const balanceUnits = computeNormalBalanceUnits(row.type, debitUnits, creditUnits);

            grandTotalDebitUnits += debitUnits;
            grandTotalCreditUnits += creditUnits;

            return {
                accountId: row.account_id,
                accountNumber: row.account_number,
                name: row.name,
                type: row.type,
                walletId: row.wallet_id,
                normalBalanceSide: getNormalBalanceSide(row.type),
                totalDebits: formatFromMinorUnits(debitUnits),
                totalCredits: formatFromMinorUnits(creditUnits),
                balance: formatFromMinorUnits(balanceUnits)
            };
        });

        return {
            isBalanced:
                grandTotalDebitUnits === grandTotalCreditUnits &&
                imbalancedTransactions.length === 0,
            grandTotalDebits: formatFromMinorUnits(grandTotalDebitUnits),
            grandTotalCredits: formatFromMinorUnits(grandTotalCreditUnits),
            imbalancedTransactionCount: imbalancedTransactions.length,
            imbalancedTransactions,
            accounts
        };
    }
};

export default ledgerService;