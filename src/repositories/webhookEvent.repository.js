import pool from '../config/db.js';

export const webhookEventRepository = {
    async tryRecordEvent({ eventId, eventType, payloadHash, status = 'processed' }, connection = pool) {
        const sql = `
            INSERT INTO webhook_events (event_id, event_type, payload_hash, status)
            VALUES (?, ?, ?, ?)
        `;
        try {
            const [result] = await connection.query(sql, [eventId, eventType, payloadHash, status]);
            return { inserted: true, id: result.insertId };
        } catch (error) {
            if (error.code === 'ER_DUP_ENTRY') {
                return { inserted: false, id: null };
            }
            throw error;
        }
    }
};

export default webhookEventRepository;
