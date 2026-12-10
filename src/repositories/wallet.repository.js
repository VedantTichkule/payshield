import pool from '../config/db.js';

const WalletRepository = {

    async create({ userId, currency = 'USD', status = 'Active' }, connection = pool) {
        const sql = `
        INSERT INTO wallets (user_id, currency, status)
        VALUES (?,?,?)
        `;
        const [result] = await connection.query(sql, [userId, currency, status]);
        return {
            id: result.insertId,
            userId,
            currency,
            status
        };
    },
    async findById(id, connection = pool) {
        const sql = `
        SELECT id, user_id, currency, status, created_at,updated_at
        FROM wallets
        WHERE id=?
        `;
        const [rows] = await connection.query(sql, [id]);
        return rows[0] || null;
    },

    async findByUserId(userId, connection = pool) {
        const sql = `
        SELECT id, user_id,currency, status, created_at, updated_at
        FROM wallets
        WHERE user_id=?
        ORDER BY id ASC
        `;
        const [rows] = await connection.query(sql, [userId]);
        return rows;
    },

    async findByUserAndCurrency(userId, currency, connection = pool) {
        const sql = `
        SELECT id, user_id,currency, status, created_at,updated_at
        FROM wallets
        WHERE user_id=? AND currency=?
        `;
        const [rows] = await connection.query(sql, [userId, currency]);
        return rows[0] || null;
    },

    async findByIdsForUpdate(ids, connection = pool) {
        if (!ids || ids.length === 0) {
            return [];
        }
        const uniqueSortedIds = [...new Set(ids.map(Number))].sort((a, b) => a - b);
        const sql = `
            SELECT id, user_id, currency, status, created_at, updated_at
            FROM wallets
            WHERE id IN (?)
            ORDER BY id ASC
            FOR UPDATE
        `;
        const [rows] = await connection.query(sql, [uniqueSortedIds]);
        return rows;
    }

};

export default WalletRepository;