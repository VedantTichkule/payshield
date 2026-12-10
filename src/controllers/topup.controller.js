import topupService from '../services/topup.service.js';

export const topupController = {
    async initiateTopup(req, res) {
        const { walletId, amount } = req.body || {};
        const result = await topupService.initiateTopup({
            userId: req.user.id,
            userRole: req.user.role,
            walletId,
            amount
        });

        return res.status(201).json({
            status: 'success',
            data: result
        });
    },

    async listTopups(req, res) {
        const topups = await topupService.listUserTopups(req.user.id);

        return res.status(200).json({
            status: 'success',
            data: { topups }
        });
    },

    async getTopup(req, res) {
        const topupIntent = await topupService.getTopupByReference({
            referenceId: req.params.referenceId,
            requester: req.user
        });

        return res.status(200).json({
            status: 'success',
            data: { topupIntent }
        });
    },

    async lookupRecipient(req, res) {
        const recipient = await topupService.lookupRecipientWallet({
            email: req.query.email,
            currency: req.query.currency
        });

        return res.status(200).json({
            status: 'success',
            data: { recipient }
        });
    },

    async simulateWebhook(req, res) {
        const result = await topupService.simulateTopupWebhook({
            referenceId: req.params.referenceId,
            outcome: req.body?.outcome,
            requester: req.user
        });

        return res.status(200).json({
            status: 'success',
            data: result
        });
    }
};

export default topupController;
