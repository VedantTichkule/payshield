import { Router } from 'express';
import webhookController from '../controllers/webhook.controller.js';

const router = Router();

// Authenticated via HMAC SHA-256 signature (X-PayShield-Signature) + timestamp tolerance + event deduplication
router.post('/payment-gateway', webhookController.handlePaymentGateway);

export default router;
