import pool from '../config/db.js';

export const refreshTokenRepository = {
    async create({ userId, tokenHash, expiresAt }, connection = pool) {
        const sql = `
            INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
            VALUES (?, ?, ?)
        `;
        const [result] = await connection.query(sql, [userId, tokenHash, expiresAt]);
        return {
            id: result.insertId,
            userId,
            tokenHash,
            expiresAt
        };
    },

    async findByTokenHash(tokenHash, connection = pool) {
        const sql = `
            SELECT id, user_id, token_hash, expires_at, revoked_at, created_at
            FROM refresh_tokens
            WHERE token_hash = ?
        `;
        const [rows] = await connection.query(sql, [tokenHash]);
        return rows[0] || null;
    },

    async revokeByTokenHash(tokenHash, connection = pool) {
        const sql = `
            UPDATE refresh_tokens
            SET revoked_at = NOW()
            WHERE token_hash = ? AND revoked_at IS NULL
        `;
        const [result] = await connection.query(sql, [tokenHash]);
        return result.affectedRows > 0;
    },

    async revokeAllForUser(userId, connection = pool) {
        const sql = `
            UPDATE refresh_tokens
            SET revoked_at = NOW()
            WHERE user_id = ? AND revoked_at IS NULL
        `;
        const [result] = await connection.query(sql, [userId]);
        return result.affectedRows;
    }
};

export default refreshTokenRepository;