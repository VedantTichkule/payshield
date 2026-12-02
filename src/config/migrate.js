import fs from 'fs';
import path from 'path';
import pool from './db.js';

const currentDir = import.meta.dirname;

async function runMigrations() {
    console.log('Starting database migrations...');

    const migrationsDir = path.join(currentDir, '../migrations');
    let connection;

    try {
        connection = await pool.getConnection();

        const migrationFiles = fs
            .readdirSync(migrationsDir)
            .filter((file) => file.endsWith('.sql'))
            .sort();

        for (const file of migrationFiles) {
            console.log(`Running migration: ${file}`);
            const filePath = path.join(migrationsDir, file);
            const sql = fs.readFileSync(filePath, 'utf8');

            const statements = sql
                .split(';')
                .map((stmt) => stmt.trim())
                .filter((stmt) => stmt.length > 0);

            for (const statement of statements) {
                await connection.query(statement);
            }
        }

        console.log('All database migrations executed successfully.');
        process.exit(0);
    } catch (error) {
        console.error('Migration failed:', error.message);
        process.exit(1);
    } finally {
        if (connection) {
            connection.release();
        }
    }
}

runMigrations();