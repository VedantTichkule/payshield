import pool from '../config/db.js';

export const accountRepository = {
    async create({ walletId = null, accountNumber, name, type }, connection = pool) {
        const sql = `
            INSERT INTO accounts(wallet_id,account_number,name, type)
            VALUES(?,?,?,?)
        `;
        const [result] = await connection.query(sql, [walletId, accountNumber, name, type]);
        return {
            id: result.insertId,
            walletId,
            accountNumber,
            name,
            type
        };
    },
    async findByAccountNumber(accountNumber, connection = pool) {
        const sql = `
            SELECT id, wallet_id, account_number, name, type, created_at
            FROM accounts
            WHERE account_number=?
        `;
        const [rows] = await connection.query(sql, [accountNumber]);
        return rows[0] || null;
    },

    async findById(id, connection = pool) {
        const sql = `
            SELECt id, wallet_id, account_number,name, type, created_at
            FROM accounts
            WHERE id=?
        `;
        const [rows] = await connection.query(sql, [id]);
        return rows[0] || null;
    },

    async findByWalletId(walletId, connection = pool) {
        const sql = `
            SELECT id, wallet_id, account_number, name,type, created_at
            FROM accounts
            WHERE wallet_id=?
        `;
        const [rows] = await connection.query(sql, [walletId]);
        return rows;
    },

    async findSystemAccounts(connection = pool) {
        const sql = `
            SELECT id, wallet_id ,account_number, name, type, created_at
            FROM accounts
            WHERE wallet_id IS NULL
        `;
        const [rows] = await connection.query(sql);
        return rows;
    },

    async findByIds(ids, connection = pool) {
        if (!ids || ids.length === 0) {
            return [];
        }
        const uniqueIds = [...new Set(ids.map(Number))];
        const sql = `
        SELECT id, wallet_id, account_number, name, type, created_at
        FROM accounts
        WHERE id IN (?)
        `;
        const [rows] = await connection.query(sql, [uniqueIds]);
        return rows;
    },

    async findByWalletIdsForUpdate(walletIds, connection = pool) {
        if (!walletIds || walletIds.length === 0) {
            return [];
        }
        const uniqueSortedWalletIds = [...new Set(walletIds.map(Number))].sort((a, b) => a - b);
        const sql = `
            SELECT id, wallet_id, account_number, name, type, created_at
            FROM accounts
            WHERE wallet_id IN (?)
            ORDER BY id ASC
            FOR UPDATE
        `;
        const [rows] = await connection.query(sql, [uniqueSortedWalletIds]);
        return rows;
    },

    async findByIdsForUpdate(ids, connection = pool) {
        if (!ids || ids.length === 0) {
            return [];
        }
        const uniqueSortedIds = [...new Set(ids.map(Number))].sort((a, b) => a - b);
        const sql = `
            SELECT id, wallet_id, account_number, name, type, created_at
            FROM accounts
            WHERE id IN (?)
            ORDER BY id ASC
            FOR UPDATE
        `;
        const [rows] = await connection.query(sql, [uniqueSortedIds]);
        return rows;
    }

};

export default accountRepository;