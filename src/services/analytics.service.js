import accountRepository from '../repositories/account.repository.js';
import walletRepository from '../repositories/wallet.repository.js';
import analyticsRepository from '../repositories/analytics.repository.js';
import { parseSignedMinorUnits, formatFromMinorUnits } from '../utils/money.js';
import AppError from '../utils/AppError.js';

function normalizeDateBoundary(rawValue, isEndOfDay = false) {
    if (rawValue === undefined || rawValue === null || String(rawValue).trim() === '') {
        return null;
    }
    const str = String(rawValue).trim();

    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
        return isEndOfDay ? `${str} 23:59:59` : `${str} 00:00:00`;
    }

    const parsed = new Date(str);
    if (Number.isNaN(parsed.getTime())) {
        throw new AppError(`Invalid date parameter: '${str}'`, 400);
    }

    return parsed.toISOString().slice(0, 19).replace('T', ' ');
}

async function authorizeAndFetchAccount(accountId, requester) {
    const parsedId = Number(accountId);
    if (!Number.isInteger(parsedId) || parsedId <= 0) {
        throw new AppError('Invalid accountId', 400);
    }

    const account = await accountRepository.findById(parsedId);
    if (!account) {
        throw new AppError('Account not found', 404);
    }

    if (requester && requester.role === 'CUSTOMER') {
        if (account.wallet_id === null) {
            throw new AppError('Forbidden: cannot view analytics for system accounts', 403);
        }
        const wallet = await walletRepository.findById(account.wallet_id);
        if (!wallet || wallet.user_id !== requester.id) {
            throw new AppError('Forbidden: you do not own this account', 403);
        }
    }

    return account;
}

export const analyticsService = {
    async getAccountStatement({ accountId, requester, from, to, limit = 50, offset = 0 }) {
        const account = await authorizeAndFetchAccount(accountId, requester);

        const fromDate = normalizeDateBoundary(from, false);
        const toDate = normalizeDateBoundary(to, true);
        if (fromDate && toDate && fromDate > toDate) {
            throw new AppError('from date cannot be after to date', 400);
        }

        const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
        const safeOffset = Math.max(Number(offset) || 0, 0);

        const [summary, entries] = await Promise.all([
            analyticsRepository.getAccountPeriodSummary({
                accountId: account.id,
                fromDate,
                toDate
            }),
            analyticsRepository.getAccountStatement({
                accountId: account.id,
                fromDate,
                toDate,
                limit: safeLimit,
                offset: safeOffset
            })
        ]);

        return {
            account: {
                id: account.id,
                walletId: account.wallet_id,
                accountNumber: account.account_number,
                name: account.name,
                type: account.type
            },
            period: {
                from: fromDate,
                to: toDate,
                openingBalance: formatFromMinorUnits(parseSignedMinorUnits(summary.opening_balance)),
                periodDebits: formatFromMinorUnits(parseSignedMinorUnits(summary.period_debits)),
                periodCredits: formatFromMinorUnits(parseSignedMinorUnits(summary.period_credits)),
                closingBalance: formatFromMinorUnits(parseSignedMinorUnits(summary.closing_balance)),
                totalEntries: Number(summary.total_entries_in_range)
            },
            pagination: {
                limit: safeLimit,
                offset: safeOffset,
                returned: entries.length
            },
            entries: entries.map((row) => ({
                entryId: row.entry_id,
                transactionId: row.transaction_id,
                referenceId: row.reference_id,
                description: row.description,
                postedAt: row.posted_at,
                direction: row.direction,
                amount: formatFromMinorUnits(parseSignedMinorUnits(row.amount)),
                signedAmount: formatFromMinorUnits(parseSignedMinorUnits(row.signed_amount)),
                runningBalance: formatFromMinorUnits(parseSignedMinorUnits(row.running_balance))
            }))
        };
    },

    async getDailyCashflow({ accountId, requester, days = 30 }) {
        const account = await authorizeAndFetchAccount(accountId, requester);
        const safeDays = Math.min(Math.max(Number(days) || 30, 1), 365);

        const rows = await analyticsRepository.getDailyCashflowSummary({
            accountId: account.id,
            limit: safeDays
        });

        return {
            account: {
                id: account.id,
                accountNumber: account.account_number,
                type: account.type
            },
            days: rows.map((row) => ({
                date: row.date,
                transactionCount: Number(row.transaction_count),
                totalDebits: formatFromMinorUnits(parseSignedMinorUnits(row.total_debits)),
                totalCredits: formatFromMinorUnits(parseSignedMinorUnits(row.total_credits)),
                netChange: formatFromMinorUnits(parseSignedMinorUnits(row.net_change)),
                endOfDayBalance: formatFromMinorUnits(parseSignedMinorUnits(row.end_of_day_balance))
            }))
        };
    },

    async getPlatformAnalytics(accountIdForExplain = 1) {
        const parsedExplainId = Number(accountIdForExplain) || 1;
        const [summaryByType, explainPlan] = await Promise.all([
            analyticsRepository.getPlatformSummaryByType(),
            analyticsRepository.explainStatementQuery(parsedExplainId)
        ]);

        return {
            summaryByAccountType: summaryByType.map((row) => ({
                accountType: row.account_type,
                accountCount: Number(row.account_count),
                postedEntryCount: Number(row.posted_entry_count),
                totalDebits: formatFromMinorUnits(parseSignedMinorUnits(row.total_debits)),
                totalCredits: formatFromMinorUnits(parseSignedMinorUnits(row.total_credits)),
                netNormalBalance: formatFromMinorUnits(parseSignedMinorUnits(row.net_normal_balance))
            })),
            statementQueryPlan: explainPlan
        };
    }
};

export default analyticsService;
