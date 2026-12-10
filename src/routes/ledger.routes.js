import { Router } from 'express';
import ledgerController from '../controllers/ledger.controller.js';
import { authenticate, authorizeRoles } from '../middleware/auth.middleware.js';
import { idempotencyMiddleware } from '../middleware/idempotency.middleware.js';

const router = Router();

router.use(authenticate);

// Wallet & paired Liability account management
router.post('/wallets', ledgerController.createWallet);
router.get('/wallets', ledgerController.getMyWallets);

// System accounts & system-wide accounting audit (Admin / Auditor)
router.get('/accounts/system', authorizeRoles('ADMIN', 'AUDITOR'), ledgerController.getSystemAccounts);
router.get('/trial-balance', authorizeRoles('ADMIN', 'AUDITOR'), ledgerController.getTrialBalance);

// Account balance & journal entry inspection (ownership-checked for CUSTOMER)
router.get('/accounts/:accountId/balance', ledgerController.getAccountBalance);
router.get('/transactions/:referenceId', ledgerController.getJournalEntry);

// Core double-entry journal posting (Admin only; supports optional Idempotency-Key)
router.post(
    '/journal-entries',
    authorizeRoles('ADMIN'),
    idempotencyMiddleware({ required: false }),
    ledgerController.postJournalEntry
);

export default router;
