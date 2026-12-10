import pool from '../config/db.js';

export const idempotencyRepository = {
    async tryInsertProcessing(
        { idempotencyKey, userId, method, path, requestHash, ttlSeconds = 86400 },
        connection = pool
    ) {
        const sql = `
            INSERT INTO idempotency_keys (
                idempotency_key,
                user_id,
                method,
                path,
                request_hash,
                status,
                locked_at,
                expires_at
            )
            VALUES (?, ?, ?, ?, ?, 'processing', CURRENT_TIMESTAMP, DATE_ADD(NOW(), INTERVAL ? SECOND))
        `;

        try {
            const [result] = await connection.query(sql, [
                idempotencyKey,
                userId,
                method,
                path,
                requestHash,
                Number(ttlSeconds)
            ]);
            return { acquired: true, id: result.insertId };
        } catch (error) {
            if (error.code === 'ER_DUP_ENTRY') {
                return { acquired: false, id: null };
            }
            throw error;
        }
    },

    async findByScope(
        { userId, method, path, idempotencyKey, lockTimeoutSeconds = 60 },
        connection = pool
    ) {
        const sql = `
            SELECT
                id,
                idempotency_key,
                user_id,
                method,
                path,
                request_hash,
                status,
                response_status,
                response_body,
                locked_at,
                expires_at,
                (expires_at <= NOW()) AS is_expired,
                (locked_at < DATE_SUB(NOW(), INTERVAL ? SECOND)) AS is_lock_stale,
                created_at,
                updated_at
            FROM idempotency_keys
            WHERE user_id = ? AND method = ? AND path = ? AND idempotency_key = ?
        `;
        const [rows] = await connection.query(sql, [
            Number(lockTimeoutSeconds),
            userId,
            method,
            path,
            idempotencyKey
        ]);
        return rows[0] || null;
    },

    async tryReacquireLock(
        { id, requestHash, ttlSeconds = 86400, lockTimeoutSeconds = 60 },
        connection = pool
    ) {
        const sql = `
            UPDATE idempotency_keys
            SET
                request_hash = ?,
                status = 'processing',
                response_status = NULL,
                response_body = NULL,
                locked_at = CURRENT_TIMESTAMP,
                expires_at = DATE_ADD(NOW(), INTERVAL ? SECOND)
            WHERE id = ?
              AND (
                  expires_at <= NOW()
                  OR status = 'failed'
                  OR (status = 'processing' AND locked_at < DATE_SUB(NOW(), INTERVAL ? SECOND))
              )
        `;
        const [result] = await connection.query(sql, [
            requestHash,
            Number(ttlSeconds),
            id,
            Number(lockTimeoutSeconds)
        ]);
        return result.affectedRows > 0;
    },

    async markCompleted({ id, responseStatus, responseBody }, connection = pool) {
        const sql = `
            UPDATE idempotency_keys
            SET
                status = 'completed',
                response_status = ?,
                response_body = ?
            WHERE id = ? AND status = 'processing'
        `;
        const [result] = await connection.query(sql, [
            responseStatus,
            JSON.stringify(responseBody),
            id
        ]);
        return result.affectedRows > 0;
    },

    async markFailed(id, connection = pool) {
        const sql = `
            UPDATE idempotency_keys
            SET status = 'failed'
            WHERE id = ? AND status = 'processing'
        `;
        const [result] = await connection.query(sql, [id]);
        return result.affectedRows > 0;
    }
};

export default idempotencyRepository;
