import authService from '../services/auth.service.js';
import userRepository from '../repositories/user.repository.js';
import AppError from '../utils/AppError.js';

function getRefreshCookieOptions() {
    return {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'strict',
        path: '/api/auth',
        maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days in milliseconds
    };
}

export const authController = {
    async register(req, res) {
        const { fullName, email, password } = req.body;
        const { user, accessToken, refreshToken } = await authService.register({
            fullName,
            email,
            password
        });

        res.cookie('refreshToken', refreshToken, getRefreshCookieOptions());

        return res.status(201).json({
            status: 'success',
            data: { user, accessToken }
        });
    },

    async login(req, res) {
        const { email, password } = req.body;
        const { user, accessToken, refreshToken } = await authService.login({
            email,
            password
        });

        res.cookie('refreshToken', refreshToken, getRefreshCookieOptions());

        return res.status(200).json({
            status: 'success',
            data: { user, accessToken }
        });
    },

    async refresh(req, res) {
        const incomingRefreshToken = req.cookies?.refreshToken;
        const { user, accessToken, refreshToken } = await authService.refreshAccessToken(
            incomingRefreshToken
        );

        res.cookie('refreshToken', refreshToken, getRefreshCookieOptions());

        return res.status(200).json({
            status: 'success',
            data: { user, accessToken }
        });
    },

    async logout(req, res) {
        const incomingRefreshToken = req.cookies?.refreshToken;
        await authService.logout(incomingRefreshToken);

        const { maxAge, ...clearOptions } = getRefreshCookieOptions();
        res.clearCookie('refreshToken', clearOptions);

        return res.status(200).json({
            status: 'success',
            message: 'Logged out successfully'
        });
    },

    async getMe(req, res) {
        const user = await userRepository.findById(req.user.id);
        if (!user) {
            throw new AppError('User not found', 404);
        }

        return res.status(200).json({
            status: 'success',
            data: {
                user: {
                    id: user.id,
                    fullName: user.full_name,
                    email: user.email,
                    role: user.role,
                    createdAt: user.created_at
                }
            }
        });
    }
};

export default authController;