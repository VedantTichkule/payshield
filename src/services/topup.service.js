import crypto from 'crypto';
import userRepository from '../repositories/user.repository.js';
import walletRepository from '../repositories/wallet.repository.js';
import topupRepository from '../repositories/topup.repository.js';
import webhookService from './webhook.service.js';
import { signWebhookPayload } from '../utils/webhookSignature.js';
import { parseToMinorUnits, formatFromMinorUnits } from '../utils/money.js';
import AppError from '../utils/AppError.js';

export const topupService = {
    async initiateTopup({ userId, userRole = 'CUSTOMER', walletId, amount }) {
        const parsedWalletId = Number(walletId);
        if (!Number.isInteger(parsedWalletId) || parsedWalletId <= 0) {
            throw new AppError('Invalid walletId', 400);
        }

        const amountUnits = parseToMinorUnits(amount);
        const formattedAmount = formatFromMinorUnits(amountUnits);

        const wallet = await walletRepository.findById(parsedWalletId);
        if (!wallet) {
            throw new AppError('Wallet not found', 404);
        }

        if (userRole !== 'ADMIN' && wallet.user_id !== userId) {
            throw new AppError('Forbidden: you do not own this wallet', 403);
        }

        if (wallet.status !== 'Active') {
            throw new AppError(`Wallet is ${wallet.status} and cannot accept top-ups`, 400);
        }

        const referenceId = `TOPUP_${crypto.randomUUID()}`;
        const topupIntent = await topupRepository.create({
            referenceId,
            walletId: wallet.id,
            userId: wallet.user_id,
            amount: formattedAmount,
            currency: wallet.currency,
            status: 'pending'
        });

        return {
            topupIntent,
            webhookContract: {
                endpoint: '/api/webhooks/payment-gateway',
                samplePayload: {
                    eventId: `evt_${crypto.randomUUID()}`,
                    eventType: 'payment.succeeded',
                    data: {
                        topupReferenceId: referenceId,
                        amount: formattedAmount,
                        currency: wallet.currency
                    }
                }
            }
        };
    },

    async getTopupByReference({ referenceId, requester }) {
        const cleanRef = String(referenceId || '').trim();
        if (!cleanRef) {
            throw new AppError('referenceId is required', 400);
        }

        const topupIntent = await topupRepository.findByReferenceId(cleanRef);
        if (!topupIntent) {
            throw new AppError('Top-up intent not found', 404);
        }

        if (requester && requester.role === 'CUSTOMER' && topupIntent.user_id !== requester.id) {
            throw new AppError('Forbidden: you do not own this top-up intent', 403);
        }

        return topupIntent;
    },

    async listUserTopups(userId) {
        return topupRepository.findByUserId(userId);
    },

    async lookupRecipientWallet({ email, currency = 'USD' }) {
        const normalizedEmail = String(email || '').trim().toLowerCase();
        if (!normalizedEmail) {
            throw new AppError('Recipient email is required', 400);
        }

        const normalizedCurrency = String(currency || 'USD').trim().toUpperCase();
        const user = await userRepository.findByEmail(normalizedEmail);
        if (!user) {
            throw new AppError('Recipient wallet not found', 404);
        }

        const wallet = await walletRepository.findByUserAndCurrency(user.id, normalizedCurrency);
        if (!wallet || wallet.status !== 'Active') {
            throw new AppError('Recipient wallet not found', 404);
        }

        return {
            walletId: wallet.id,
            currency: wallet.currency,
            recipientName: user.full_name
        };
    },

    async simulateTopupWebhook({ referenceId, outcome = 'succeeded', requester }) {
        if (process.env.NODE_ENV === 'production') {
            throw new AppError('Sandbox webhook simulator is disabled in production', 403);
        }

        const normalizedOutcome = String(outcome || 'succeeded').trim().toLowerCase();
        if (normalizedOutcome !== 'succeeded' && normalizedOutcome !== 'failed') {
            throw new AppError("outcome must be 'succeeded' or 'failed'", 400);
        }

        const topupIntent = await this.getTopupByReference({ referenceId, requester });

        const payload = {
            eventId: `evt_sim_${crypto.randomUUID()}`,
            eventType: normalizedOutcome === 'succeeded' ? 'payment.succeeded' : 'payment.failed',
            data: {
                topupReferenceId: topupIntent.reference_id,
                amount: topupIntent.amount,
                currency: topupIntent.currency
            }
        };

        const rawBody = JSON.stringify(payload);
        const signatureHeader = signWebhookPayload({
            rawBody,
            secret: process.env.WEBHOOK_SECRET
        });

        return webhookService.processPaymentWebhook({
            rawBody,
            signatureHeader,
            payload
        });
    }
};

export default topupService;
