import jwt from 'jsonwebtoken';
import AppError from '../utils/AppError.js';

/**
 * Authentication Middleware (Who are you?)
 * Verifies the Bearer Access Token from the Authorization header.
 */
export function authenticate(req, res, next) {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        throw new AppError('Authentication required. Missing Bearer token.', 401);
    }

    const token = authHeader.split(' ')[1];

    try {
        const payload = jwt.verify(token, process.env.JWT_ACCESS_SECRET);
        req.user = {
            id: payload.sub,
            email: payload.email,
            role: payload.role
        };
        next();
    } catch {
        throw new AppError('Invalid or expired access token', 401);
    }
}

/**
 * Role-Based Access Control (RBAC) Middleware Factory (What are you allowed to do?)
 * Example usage: router.get('/admin/ledger', authenticate, authorizeRoles('ADMIN', 'AUDITOR'), handler)
 */
export function authorizeRoles(...allowedRoles) {
    return (req, res, next) => {
        if (!req.user) {
            throw new AppError('Authentication required', 401);
        }

        if (!allowedRoles.includes(req.user.role)) {
            throw new AppError('Forbidden: insufficient permissions for this resource', 403);
        }

        next();
    };
}