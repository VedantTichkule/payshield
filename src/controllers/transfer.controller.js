import transferService from '../services/transfer.service.js';

export const transferController = {
    async createTransfer(req, res) {
        const { fromWalletId, toWalletId, amount, description, referenceId } = req.body || {};

        const result = await transferService.transfer({
            senderUserId: req.user.id,
            senderRole: req.user.role,
            fromWalletId,
            toWalletId,
            amount,
            description,
            referenceId
        });

        return res.status(201).json({
            status: 'success',
            data: result
        });
    }
};

export default transferController;
