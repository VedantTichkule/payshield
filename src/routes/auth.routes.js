import { Router } from 'express';
import authController from '../controllers/auth.controller.js';
import { authenticate, authorizeRoles } from '../middleware/auth.middleware.js';

const router = Router();

// Public routes
router.post('/register', authController.register);
router.post('/login', authController.login);
router.post('/refresh', authController.refresh);
router.post('/logout', authController.logout);

// Protected route (any authenticated user)
router.get('/me', authenticate, authController.getMe);

// RBAC test route (only ADMIN or AUDITOR)
router.get('/audit-check', authenticate, authorizeRoles('ADMIN', 'AUDITOR'), (req, res) => {
    res.status(200).json({
        status: 'success',
        message: `Access granted for role: ${req.user.role}`
    });
});

export default router;