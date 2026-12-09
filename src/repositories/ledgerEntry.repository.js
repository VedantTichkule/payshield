import pool from '../config/db.js';

export const ledgerEntryRepository = {
    async createMany(entries, connection = pool) {
        if (!entries || entries.length === 0) {
            return 0;
        }

        const sql = `
            INSERT INTO ledger_entries (transaction_id, account_id, amount, direction)
            VALUES ?
        `;
        const values = entries.map((entry) => [
            entry.transactionId,
            entry.accountId,
            entry.amount,
            entry.direction
        ]);

        const [result] = await connection.query(sql, [values]);
        return result.affectedRows;
    },

    async findByTransactionId(transactionId, connection = pool) {
        const sql = `
            SELECT
                le.id,
                le.transaction_id,
                le.account_id,
                a.account_number,
                a.name AS account_name,
                a.type AS account_type,
                CAST(le.amount AS CHAR) AS amount,
                le.direction,
                le.created_at
            FROM ledger_entries le
            INNER JOIN accounts a ON a.id = le.account_id
            WHERE le.transaction_id = ?
            ORDER BY le.id ASC
        `;
        const [rows] = await connection.query(sql, [transactionId]);
        return rows;
    },

    async getAccountBalanceSummary(accountId, connection = pool) {
        const sql = `
            SELECT
                CAST(COALESCE(SUM(CASE WHEN le.direction = 'debit' THEN le.amount ELSE 0 END), 0) AS CHAR) AS total_debits,
                CAST(COALESCE(SUM(CASE WHEN le.direction = 'credit' THEN le.amount ELSE 0 END), 0) AS CHAR) AS total_credits,
                COUNT(le.id) AS entry_count
            FROM ledger_entries le
            INNER JOIN transactions t ON t.id = le.transaction_id
            WHERE le.account_id = ? AND t.status = 'posted'
        `;
        const [rows] = await connection.query(sql, [accountId]);
        return rows[0];
    },

    async getTrialBalance(connection = pool) {
        const sql = `
            SELECT
                a.id AS account_id,
                a.account_number,
                a.name,
                a.type,
                a.wallet_id,
                CAST(COALESCE(SUM(CASE WHEN t.status = 'posted' AND le.direction = 'debit' THEN le.amount ELSE 0 END), 0) AS CHAR) AS total_debits,
                CAST(COALESCE(SUM(CASE WHEN t.status = 'posted' AND le.direction = 'credit' THEN le.amount ELSE 0 END), 0) AS CHAR) AS total_credits
            FROM accounts a
            LEFT JOIN ledger_entries le ON le.account_id = a.id
            LEFT JOIN transactions t ON t.id = le.transaction_id
            GROUP BY a.id, a.account_number, a.name, a.type, a.wallet_id
            ORDER BY a.id ASC
        `;
        const [rows] = await connection.query(sql);
        return rows;
    },

    async findImbalancedPostedTransactions(connection = pool) {
        const sql = `
            SELECT
                t.id,
                t.reference_id,
                CAST(SUM(CASE WHEN le.direction = 'debit' THEN le.amount ELSE 0 END) AS CHAR) AS total_debits,
                CAST(SUM(CASE WHEN le.direction = 'credit' THEN le.amount ELSE 0 END) AS CHAR) AS total_credits
            FROM transactions t
            INNER JOIN ledger_entries le ON le.transaction_id = t.id
            WHERE t.status = 'posted'
            GROUP BY t.id, t.reference_id
            HAVING SUM(CASE WHEN le.direction = 'debit' THEN le.amount ELSE 0 END)
                <> SUM(CASE WHEN le.direction = 'credit' THEN le.amount ELSE 0 END)
        `;
        const [rows] = await connection.query(sql);
        return rows;
    }
};

export default ledgerEntryRepository;