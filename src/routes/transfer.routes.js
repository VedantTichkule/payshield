import { Router } from 'express';
import transferController from '../controllers/transfer.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { idempotencyMiddleware } from '../middleware/idempotency.middleware.js';

const router = Router();

router.use(authenticate);

// Peer-to-peer transfer with pessimistic row locking + mandatory atomic idempotency key
router.post('/', idempotencyMiddleware({ required: true }), transferController.createTransfer);

export default router;
