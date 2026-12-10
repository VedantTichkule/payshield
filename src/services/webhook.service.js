import crypto from 'crypto';
import pool from '../config/db.js';
import accountRepository from '../repositories/account.repository.js';
import topupRepository from '../repositories/topup.repository.js';
import webhookEventRepository from '../repositories/webhookEvent.repository.js';
import ledgerService from './ledger.service.js';
import { verifyWebhookSignature } from '../utils/webhookSignature.js';
import { parseToMinorUnits, formatFromMinorUnits } from '../utils/money.js';
import AppError from '../utils/AppError.js';

const SUPPORTED_EVENT_TYPES = new Set(['payment.succeeded', 'payment.failed']);

export const webhookService = {
    async processPaymentWebhook({ rawBody, signatureHeader, payload }) {
        const secret = process.env.WEBHOOK_SECRET;
        const toleranceSeconds = Number(process.env.WEBHOOK_TOLERANCE_SECONDS) || 300;

        verifyWebhookSignature({
            headerValue: signatureHeader,
            rawBody,
            secret,
            toleranceSeconds
        });

        const eventId = String(payload?.eventId || '').trim();
        const eventType = String(payload?.eventType || '').trim();

        if (!eventId || eventId.length > 128) {
            throw new AppError('Valid webhook eventId is required', 400);
        }
        if (!eventType || eventType.length > 64) {
            throw new AppError('Valid webhook eventType is required', 400);
        }

        const payloadHash = crypto
            .createHash('sha256')
            .update(typeof rawBody === 'string' ? rawBody : JSON.stringify(payload ?? {}))
            .digest('hex');

        const connection = await pool.getConnection();

        try {
            await connection.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
            await connection.beginTransaction();

            const eventStatus = SUPPORTED_EVENT_TYPES.has(eventType) ? 'processed' : 'ignored';
            const eventRecord = await webhookEventRepository.tryRecordEvent(
                { eventId, eventType, payloadHash, status: eventStatus },
                connection
            );

            if (!eventRecord.inserted) {
                await connection.rollback();
                return {
                    processed: false,
                    duplicate: true,
                    eventId,
                    eventType
                };
            }

            if (!SUPPORTED_EVENT_TYPES.has(eventType)) {
                await connection.commit();
                return {
                    processed: false,
                    duplicate: false,
                    ignored: true,
                    eventId,
                    eventType
                };
            }

            const topupReferenceId = String(payload?.data?.topupReferenceId || '').trim();
            if (!topupReferenceId) {
                throw new AppError('Webhook data.topupReferenceId is required', 400);
            }

            const topupIntent = await topupRepository.findByReferenceIdForUpdate(
                topupReferenceId,
                connection
            );

            if (!topupIntent) {
                throw new AppError(`Top-up intent '${topupReferenceId}' not found`, 404);
            }

            if (topupIntent.status !== 'pending') {
                await connection.commit();
                return {
                    processed: false,
                    duplicate: true,
                    eventId,
                    eventType,
                    topupIntent
                };
            }

            if (payload?.data?.amount !== undefined) {
                const webhookUnits = parseToMinorUnits(payload.data.amount);
                const intentUnits = parseToMinorUnits(topupIntent.amount);
                if (webhookUnits !== intentUnits) {
                    throw new AppError('Webhook amount does not match top-up intent amount', 400);
                }
            }

            if (payload?.data?.currency !== undefined) {
                const webhookCurrency = String(payload.data.currency).trim().toUpperCase();
                if (webhookCurrency !== topupIntent.currency) {
                    throw new AppError('Webhook currency does not match top-up intent currency', 400);
                }
            }

            if (eventType === 'payment.failed') {
                await topupRepository.markFailed(
                    { id: topupIntent.id, gatewayEventId: eventId },
                    connection
                );
                await connection.commit();
                const updatedIntent = await topupRepository.findByReferenceId(topupReferenceId);
                return {
                    processed: true,
                    duplicate: false,
                    eventId,
                    eventType,
                    topupIntent: updatedIntent
                };
            }

            // payment.succeeded: Debit PLATFORM_CASH_ASSET, Credit customer Liability account
            const cashAsset = await accountRepository.findByAccountNumber(
                'PLATFORM_CASH_ASSET',
                connection
            );
            if (!cashAsset) {
                throw new AppError('System account PLATFORM_CASH_ASSET not seeded', 500);
            }

            const walletAccounts = await accountRepository.findByWalletId(
                topupIntent.wallet_id,
                connection
            );
            const customerAccount = walletAccounts[0];
            if (!customerAccount) {
                throw new AppError('Paired wallet ledger account not found', 500);
            }

            // Deterministic ascending account lock order prevents deadlocks with concurrent transfers
            await accountRepository.findByIdsForUpdate(
                [cashAsset.id, customerAccount.id],
                connection
            );

            const formattedAmount = formatFromMinorUnits(parseToMinorUnits(topupIntent.amount));
            const posted = await ledgerService.postJournalEntry(
                {
                    referenceId: `SETTLE_${topupIntent.reference_id}`,
                    description: `Wallet top-up settlement (${topupIntent.reference_id})`,
                    entries: [
                        {
                            accountId: cashAsset.id,
                            direction: 'debit',
                            amount: formattedAmount
                        },
                        {
                            accountId: customerAccount.id,
                            direction: 'credit',
                            amount: formattedAmount
                        }
                    ]
                },
                connection
            );

            await topupRepository.markSucceeded(
                { id: topupIntent.id, gatewayEventId: eventId },
                connection
            );

            await connection.commit();

            const updatedIntent = await topupRepository.findByReferenceId(topupReferenceId);
            return {
                processed: true,
                duplicate: false,
                eventId,
                eventType,
                topupIntent: updatedIntent,
                ledgerTransaction: posted.transaction,
                entries: posted.entries
            };
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }
};

export default webhookService;
