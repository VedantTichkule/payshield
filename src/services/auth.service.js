import crypto from 'crypto';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import pool from '../config/db.js';
import userRepository from '../repositories/user.repository.js';
import refreshTokenRepository from '../repositories/refreshToken.repository.js';
import AppError from '../utils/AppError.js';

const SALT_ROUNDS = Number(process.env.BCRYPT_SALT_ROUNDS) || 12;

function hashToken(token) {
    return crypto.createHash('sha256').update(token).digest('hex');
}

function formatSafeUser(user) {
    return {
        id: user.id,
        fullName: user.full_name ?? user.fullName,
        email: user.email,
        role: user.role
    };
}

function generateTokens(user) {
    const accessToken = jwt.sign(
        {
            sub: user.id,
            email: user.email,
            role: user.role
        },
        process.env.JWT_ACCESS_SECRET,
        { expiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m' }
    );

    const refreshToken = jwt.sign(
        {
            sub: user.id,
            jti: crypto.randomUUID()
        },
        process.env.JWT_REFRESH_SECRET,
        { expiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d' }
    );

    const decodedRefresh = jwt.decode(refreshToken);
    const refreshExpiresAt = new Date(decodedRefresh.exp * 1000);

    return { accessToken, refreshToken, refreshExpiresAt };
}

export const authService = {
    async register({ fullName, email, password }) {
        if (!fullName || !email || !password) {
            throw new AppError('Full name, email, and password are required', 400);
        }

        if (password.length < 8) {
            throw new AppError('Password must be at least 8 characters long', 400);
        }

        const normalizedEmail = email.trim().toLowerCase();

        const existingUser = await userRepository.findByEmail(normalizedEmail);
        if (existingUser) {
            throw new AppError('An account with this email already exists', 409);
        }

        const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);

        // Security: Always force 'CUSTOMER' on public registration (prevents Mass Assignment privilege escalation)
        const createdUser = await userRepository.create({
            fullName: fullName.trim(),
            email: normalizedEmail,
            passwordHash,
            role: 'CUSTOMER'
        });

        const { accessToken, refreshToken, refreshExpiresAt } = generateTokens(createdUser);

        await refreshTokenRepository.create({
            userId: createdUser.id,
            tokenHash: hashToken(refreshToken),
            expiresAt: refreshExpiresAt
        });

        return {
            user: formatSafeUser(createdUser),
            accessToken,
            refreshToken
        };
    },

    async login({ email, password }) {
        if (!email || !password) {
            throw new AppError('Email and password are required', 400);
        }

        const normalizedEmail = email.trim().toLowerCase();
        const user = await userRepository.findByEmail(normalizedEmail);

        // Security: Same error message whether email or password is wrong (prevents User Enumeration)
        if (!user) {
            throw new AppError('Invalid email or password', 401);
        }

        const isPasswordValid = await bcrypt.compare(password, user.password_hash);
        if (!isPasswordValid) {
            throw new AppError('Invalid email or password', 401);
        }

        const { accessToken, refreshToken, refreshExpiresAt } = generateTokens(user);

        await refreshTokenRepository.create({
            userId: user.id,
            tokenHash: hashToken(refreshToken),
            expiresAt: refreshExpiresAt
        });

        return {
            user: formatSafeUser(user),
            accessToken,
            refreshToken
        };
    },

    async refreshAccessToken(incomingRefreshToken) {
        if (!incomingRefreshToken) {
            throw new AppError('Refresh token is missing', 401);
        }

        let payload;
        try {
            payload = jwt.verify(incomingRefreshToken, process.env.JWT_REFRESH_SECRET);
        } catch {
            throw new AppError('Invalid or expired refresh token', 401);
        }

        const incomingHash = hashToken(incomingRefreshToken);
        const storedToken = await refreshTokenRepository.findByTokenHash(incomingHash);

        if (!storedToken) {
            throw new AppError('Refresh token not recognized', 401);
        }

        // Reuse Detection: If a previously revoked token is presented again, someone may have stolen a session!
        if (storedToken.revoked_at !== null) {
            await refreshTokenRepository.revokeAllForUser(storedToken.user_id);
            throw new AppError('Refresh token reuse detected. All sessions revoked; please log in again.', 401);
        }

        if (new Date(storedToken.expires_at) < new Date()) {
            throw new AppError('Refresh token has expired', 401);
        }

        const user = await userRepository.findById(payload.sub);
        if (!user) {
            throw new AppError('User no longer exists', 401);
        }

        // Atomic Refresh Token Rotation inside a MySQL Transaction
        const { accessToken, refreshToken: newRefreshToken, refreshExpiresAt } = generateTokens(user);
        const connection = await pool.getConnection();

        try {
            await connection.beginTransaction();

            await refreshTokenRepository.revokeByTokenHash(incomingHash, connection);
            await refreshTokenRepository.create(
                {
                    userId: user.id,
                    tokenHash: hashToken(newRefreshToken),
                    expiresAt: refreshExpiresAt
                },
                connection
            );

            await connection.commit();
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }

        return {
            user: formatSafeUser(user),
            accessToken,
            refreshToken: newRefreshToken
        };
    },

    async logout(incomingRefreshToken) {
        if (!incomingRefreshToken) {
            return;
        }
        const tokenHash = hashToken(incomingRefreshToken);
        await refreshTokenRepository.revokeByTokenHash(tokenHash);
    }
};

export default authService;