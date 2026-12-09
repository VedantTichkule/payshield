import fs from 'fs';
import path from 'path';
import mysql2 from 'mysql2/promise';
import dotenv from 'dotenv';

dotenv.config();

const currentDir = import.meta.dirname;
const DB_NAME = process.env.DB_NAME || 'payshield_dev';

async function runMigrations() {
    console.log('Starting database migrations...');

    const migrationsDir = path.join(currentDir, '../migrations');
    let connection;
    let exitCode = 0;

    try {
        connection = await mysql2.createConnection({
            host: process.env.DB_HOST || 'localhost',
            user: process.env.DB_USER || 'root',
            password: process.env.DB_PASSWORD,
            port: Number(process.env.DB_PORT) || 3306,
            multipleStatements: true
        });

        const safeDbName = connection.escapeId(DB_NAME);
        await connection.query(`CREATE DATABASE IF NOT EXISTS ${safeDbName}; USE ${safeDbName};`);

        await connection.query(`
            CREATE TABLE IF NOT EXISTS schema_migrations (
                id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
                filename VARCHAR(255) NOT NULL UNIQUE,
                applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
        `);

        const [appliedRows] = await connection.query('SELECT filename FROM schema_migrations');
        const appliedMigrations = new Set(appliedRows.map((row) => row.filename));

        const migrationFiles = fs
            .readdirSync(migrationsDir)
            .filter((file) => file.endsWith('.sql'))
            .sort();

        for (const file of migrationFiles) {
            if (appliedMigrations.has(file)) {
                console.log(`Skipping already applied migration: ${file}`);
                continue;
            }

            console.log(`Running migration: ${file}`);
            const filePath = path.join(migrationsDir, file);
            const sql = fs.readFileSync(filePath, 'utf8').trim();

            if (sql.length > 0) {
                await connection.query(sql);
            }

            await connection.query('INSERT INTO schema_migrations (filename) VALUES (?)', [file]);
        }

        console.log('All database migrations executed successfully.');
    } catch (error) {
        console.error('Migration failed:', error.message);
        exitCode = 1;
    } finally {
        if (connection) {
            await connection.end();
        }
        process.exit(exitCode);
    }
}

runMigrations();