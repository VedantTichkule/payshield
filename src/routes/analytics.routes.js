import { Router } from 'express';
import analyticsController from '../controllers/analytics.controller.js';
import { authenticate, authorizeRoles } from '../middleware/auth.middleware.js';

const router = Router();

router.use(authenticate);

// Platform-wide summary & SQL EXPLAIN execution plan (Admin / Auditor)
router.get('/platform-summary', authorizeRoles('ADMIN', 'AUDITOR'), analyticsController.getPlatformAnalytics);

// CTE + Window Function account statement & daily cashflow (ownership-checked for CUSTOMER)
router.get('/accounts/:accountId/statement', analyticsController.getAccountStatement);
router.get('/accounts/:accountId/daily-summary', analyticsController.getDailyCashflow);

export default router;
