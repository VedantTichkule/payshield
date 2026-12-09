import pool from '../config/db.js';

export const transactionRepository = {
    async create({ referenceId, description, status = 'pending' }, connection = pool) {
        const sql = `
            INSERT INTO transactions (reference_id, description, status)
            VALUES (?, ?, ?)
        `;
        const [result] = await connection.query(sql, [referenceId, description, status]);
        return {
            id: result.insertId,
            referenceId,
            description,
            status
        };
    },

    async findById(id, connection = pool) {
        const sql = `
            SELECT id, reference_id, description, status, created_at, posted_at
            FROM transactions
            WHERE id = ?
        `;
        const [rows] = await connection.query(sql, [id]);
        return rows[0] || null;
    },

    async findByReferenceId(referenceId, connection = pool) {
        const sql = `
            SELECT id, reference_id, description, status, created_at, posted_at
            FROM transactions
            WHERE reference_id = ?
        `;
        const [rows] = await connection.query(sql, [referenceId]);
        return rows[0] || null;
    },

    async markPosted(id, connection = pool) {
        const sql = `
            UPDATE transactions
            SET status = 'posted', posted_at = CURRENT_TIMESTAMP
            WHERE id = ? AND status = 'pending'
        `;
        const [result] = await connection.query(sql, [id]);
        return result.affectedRows > 0;
    },

    async markFailed(id, connection = pool) {
        const sql = `
            UPDATE transactions
            SET status = 'failed'
            WHERE id = ? AND status = 'pending'
        `;
        const [result] = await connection.query(sql, [id]);
        return result.affectedRows > 0;
    }
};

export default transactionRepository;