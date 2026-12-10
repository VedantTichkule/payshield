import pool from '../config/db.js';

export const analyticsRepository = {
    async getAccountStatement({ accountId, fromDate = null, toDate = null, limit = 50, offset = 0 }, connection = pool) {
        const sql = `
            WITH account_meta AS (
                SELECT id, type
                FROM accounts
                WHERE id = ?
            ),
            ordered_entries AS (
                SELECT
                    le.id AS entry_id,
                    le.transaction_id,
                    t.reference_id,
                    t.description,
                    t.posted_at,
                    le.direction,
                    le.amount,
                    CASE
                        WHEN am.type IN ('Asset', 'Expense')
                            THEN CASE WHEN le.direction = 'debit' THEN le.amount ELSE -le.amount END
                        ELSE
                            CASE WHEN le.direction = 'credit' THEN le.amount ELSE -le.amount END
                    END AS signed_amount
                FROM ledger_entries le
                INNER JOIN transactions t ON t.id = le.transaction_id
                INNER JOIN account_meta am ON am.id = le.account_id
                WHERE le.account_id = ?
                  AND t.status = 'posted'
            ),
            running_ledger AS (
                SELECT
                    entry_id,
                    transaction_id,
                    reference_id,
                    description,
                    posted_at,
                    direction,
                    CAST(amount AS CHAR) AS amount,
                    CAST(signed_amount AS CHAR) AS signed_amount,
                    CAST(
                        SUM(signed_amount) OVER (
                            ORDER BY posted_at ASC, entry_id ASC
                            ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
                        ) AS CHAR
                    ) AS running_balance
                FROM ordered_entries
            )
            SELECT
                entry_id,
                transaction_id,
                reference_id,
                description,
                posted_at,
                direction,
                amount,
                signed_amount,
                running_balance
            FROM running_ledger
            WHERE (? IS NULL OR posted_at >= ?)
              AND (? IS NULL OR posted_at <= ?)
            ORDER BY posted_at DESC, entry_id DESC
            LIMIT ? OFFSET ?
        `;

        const [rows] = await connection.query(sql, [
            accountId,
            accountId,
            fromDate,
            fromDate,
            toDate,
            toDate,
            Number(limit),
            Number(offset)
        ]);
        return rows;
    },

    async getAccountPeriodSummary({ accountId, fromDate = null, toDate = null }, connection = pool) {
        const sql = `
            WITH account_meta AS (
                SELECT id, type
                FROM accounts
                WHERE id = ?
            ),
            signed_entries AS (
                SELECT
                    le.id AS entry_id,
                    t.posted_at,
                    le.direction,
                    le.amount,
                    CASE
                        WHEN am.type IN ('Asset', 'Expense')
                            THEN CASE WHEN le.direction = 'debit' THEN le.amount ELSE -le.amount END
                        ELSE
                            CASE WHEN le.direction = 'credit' THEN le.amount ELSE -le.amount END
                    END AS signed_amount
                FROM ledger_entries le
                INNER JOIN transactions t ON t.id = le.transaction_id
                INNER JOIN account_meta am ON am.id = le.account_id
                WHERE le.account_id = ?
                  AND t.status = 'posted'
            )
            SELECT
                CAST(COALESCE(SUM(CASE WHEN ? IS NOT NULL AND posted_at < ? THEN signed_amount ELSE 0 END), 0) AS CHAR) AS opening_balance,
                CAST(COALESCE(SUM(CASE WHEN (? IS NULL OR posted_at >= ?) AND (? IS NULL OR posted_at <= ?) AND direction = 'debit' THEN amount ELSE 0 END), 0) AS CHAR) AS period_debits,
                CAST(COALESCE(SUM(CASE WHEN (? IS NULL OR posted_at >= ?) AND (? IS NULL OR posted_at <= ?) AND direction = 'credit' THEN amount ELSE 0 END), 0) AS CHAR) AS period_credits,
                CAST(COALESCE(SUM(CASE WHEN (? IS NULL OR posted_at <= ?) THEN signed_amount ELSE 0 END), 0) AS CHAR) AS closing_balance,
                COUNT(CASE WHEN (? IS NULL OR posted_at >= ?) AND (? IS NULL OR posted_at <= ?) THEN 1 END) AS total_entries_in_range
            FROM signed_entries
        `;

        const [rows] = await connection.query(sql, [
            accountId,
            accountId,
            fromDate,
            fromDate,
            fromDate,
            fromDate,
            toDate,
            toDate,
            fromDate,
            fromDate,
            toDate,
            toDate,
            toDate,
            toDate,
            fromDate,
            fromDate,
            toDate,
            toDate
        ]);
        return rows[0];
    },

    async getDailyCashflowSummary({ accountId, limit = 30 }, connection = pool) {
        const sql = `
            WITH account_meta AS (
                SELECT id, type
                FROM accounts
                WHERE id = ?
            ),
            daily_agg AS (
                SELECT
                    DATE(t.posted_at) AS entry_date,
                    COUNT(le.id) AS transaction_count,
                    SUM(CASE WHEN le.direction = 'debit' THEN le.amount ELSE 0 END) AS total_debits,
                    SUM(CASE WHEN le.direction = 'credit' THEN le.amount ELSE 0 END) AS total_credits,
                    SUM(
                        CASE
                            WHEN am.type IN ('Asset', 'Expense')
                                THEN CASE WHEN le.direction = 'debit' THEN le.amount ELSE -le.amount END
                            ELSE
                                CASE WHEN le.direction = 'credit' THEN le.amount ELSE -le.amount END
                        END
                    ) AS net_change
                FROM ledger_entries le
                INNER JOIN transactions t ON t.id = le.transaction_id
                INNER JOIN account_meta am ON am.id = le.account_id
                WHERE le.account_id = ?
                  AND t.status = 'posted'
                GROUP BY DATE(t.posted_at)
            ),
            cumulative_daily AS (
                SELECT
                    DATE_FORMAT(entry_date, '%Y-%m-%d') AS date,
                    transaction_count,
                    CAST(total_debits AS CHAR) AS total_debits,
                    CAST(total_credits AS CHAR) AS total_credits,
                    CAST(net_change AS CHAR) AS net_change,
                    CAST(
                        SUM(net_change) OVER (
                            ORDER BY entry_date ASC
                            ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
                        ) AS CHAR
                    ) AS end_of_day_balance
                FROM daily_agg
            )
            SELECT *
            FROM cumulative_daily
            ORDER BY date DESC
            LIMIT ?
        `;

        const [rows] = await connection.query(sql, [accountId, accountId, Number(limit)]);
        return rows;
    },

    async getPlatformSummaryByType(connection = pool) {
        const sql = `
            WITH type_totals AS (
                SELECT
                    a.type AS account_type,
                    COUNT(DISTINCT a.id) AS account_count,
                    COUNT(CASE WHEN t.status = 'posted' THEN le.id END) AS posted_entry_count,
                    COALESCE(SUM(CASE WHEN t.status = 'posted' AND le.direction = 'debit' THEN le.amount ELSE 0 END), 0) AS total_debits,
                    COALESCE(SUM(CASE WHEN t.status = 'posted' AND le.direction = 'credit' THEN le.amount ELSE 0 END), 0) AS total_credits
                FROM accounts a
                LEFT JOIN ledger_entries le ON le.account_id = a.id
                LEFT JOIN transactions t ON t.id = le.transaction_id
                GROUP BY a.type
            )
            SELECT
                account_type,
                account_count,
                posted_entry_count,
                CAST(total_debits AS CHAR) AS total_debits,
                CAST(total_credits AS CHAR) AS total_credits,
                CAST(
                    CASE
                        WHEN account_type IN ('Asset', 'Expense') THEN total_debits - total_credits
                        ELSE total_credits - total_debits
                    END AS CHAR
                ) AS net_normal_balance
            FROM type_totals
            ORDER BY account_type ASC
        `;
        const [rows] = await connection.query(sql);
        return rows;
    },

    async explainStatementQuery(accountId, connection = pool) {
        const sql = `
            EXPLAIN
            SELECT
                le.id,
                le.transaction_id,
                t.reference_id,
                t.posted_at,
                le.direction,
                le.amount
            FROM ledger_entries le
            INNER JOIN transactions t ON t.id = le.transaction_id
            WHERE le.account_id = ?
              AND t.status = 'posted'
            ORDER BY t.posted_at DESC, le.id DESC
            LIMIT 50
        `;
        const [rows] = await connection.query(sql, [accountId]);
        return rows;
    }
};

export default analyticsRepository;
