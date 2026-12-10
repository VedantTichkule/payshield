import { Router } from 'express';
import topupController from '../controllers/topup.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { idempotencyMiddleware } from '../middleware/idempotency.middleware.js';

const router = Router();

router.use(authenticate);

router.post('/topup', idempotencyMiddleware({ required: true }), topupController.initiateTopup);
router.get('/lookup', topupController.lookupRecipient);
router.get('/topups', topupController.listTopups);
router.get('/topups/:referenceId', topupController.getTopup);
router.post('/topups/:referenceId/simulate', topupController.simulateWebhook);

export default router;
