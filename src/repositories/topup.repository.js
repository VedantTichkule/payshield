import pool from '../config/db.js';

export const topupRepository = {
    async create({ referenceId, walletId, userId, amount, currency, status = 'pending' }, connection = pool) {
        const sql = `
            INSERT INTO topup_intents (reference_id, wallet_id, user_id, amount, currency, status)
            VALUES (?, ?, ?, ?, ?, ?)
        `;
        const [result] = await connection.query(sql, [
            referenceId,
            walletId,
            userId,
            amount,
            currency,
            status
        ]);
        return {
            id: result.insertId,
            referenceId,
            walletId,
            userId,
            amount,
            currency,
            status
        };
    },

    async findByReferenceId(referenceId, connection = pool) {
        const sql = `
            SELECT
                id,
                reference_id,
                wallet_id,
                user_id,
                CAST(amount AS CHAR) AS amount,
                currency,
                status,
                gateway_event_id,
                created_at,
                completed_at
            FROM topup_intents
            WHERE reference_id = ?
        `;
        const [rows] = await connection.query(sql, [referenceId]);
        return rows[0] || null;
    },

    async findByReferenceIdForUpdate(referenceId, connection = pool) {
        const sql = `
            SELECT
                id,
                reference_id,
                wallet_id,
                user_id,
                CAST(amount AS CHAR) AS amount,
                currency,
                status,
                gateway_event_id,
                created_at,
                completed_at
            FROM topup_intents
            WHERE reference_id = ?
            FOR UPDATE
        `;
        const [rows] = await connection.query(sql, [referenceId]);
        return rows[0] || null;
    },

    async findByUserId(userId, connection = pool) {
        const sql = `
            SELECT
                id,
                reference_id,
                wallet_id,
                user_id,
                CAST(amount AS CHAR) AS amount,
                currency,
                status,
                gateway_event_id,
                created_at,
                completed_at
            FROM topup_intents
            WHERE user_id = ?
            ORDER BY id DESC
        `;
        const [rows] = await connection.query(sql, [userId]);
        return rows;
    },

    async markSucceeded({ id, gatewayEventId }, connection = pool) {
        const sql = `
            UPDATE topup_intents
            SET status = 'succeeded', gateway_event_id = ?, completed_at = CURRENT_TIMESTAMP
            WHERE id = ? AND status = 'pending'
        `;
        const [result] = await connection.query(sql, [gatewayEventId, id]);
        return result.affectedRows > 0;
    },

    async markFailed({ id, gatewayEventId }, connection = pool) {
        const sql = `
            UPDATE topup_intents
            SET status = 'failed', gateway_event_id = ?, completed_at = CURRENT_TIMESTAMP
            WHERE id = ? AND status = 'pending'
        `;
        const [result] = await connection.query(sql, [gatewayEventId, id]);
        return result.affectedRows > 0;
    }
};

export default topupRepository;
