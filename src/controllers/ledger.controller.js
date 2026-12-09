import ledgerService from '../services/ledger.service.js';
import accountRepository from '../repositories/account.repository.js';

export const ledgerController = {
    async createWallet(req, res) {
        const currency = req.body?.currency;
        const result = await ledgerService.createWalletWithAccount({
            userId: req.user.id,
            currency
        });

        return res.status(201).json({
            status: 'success',
            data: result
        });
    },

    async getMyWallets(req, res) {
        const wallets = await ledgerService.getUserWalletsWithBalances(req.user.id);

        return res.status(200).json({
            status: 'success',
            data: { wallets }
        });
    },

    async getSystemAccounts(req, res) {
        const accounts = await accountRepository.findSystemAccounts();

        return res.status(200).json({
            status: 'success',
            data: { accounts }
        });
    },

    async getAccountBalance(req, res) {
        const result = await ledgerService.getAccountBalance(
            req.params.accountId,
            req.user
        );

        return res.status(200).json({
            status: 'success',
            data: result
        });
    },

    async postJournalEntry(req, res) {
        const { referenceId, description, entries } = req.body || {};
        const result = await ledgerService.postJournalEntry({
            referenceId,
            description,
            entries
        });

        return res.status(201).json({
            status: 'success',
            data: result
        });
    },

    async getJournalEntry(req, res) {
        const result = await ledgerService.getJournalEntry(
            req.params.referenceId,
            req.user
        );

        return res.status(200).json({
            status: 'success',
            data: result
        });
    },

    async getTrialBalance(req, res) {
        const trialBalance = await ledgerService.getTrialBalance();

        return res.status(200).json({
            status: 'success',
            data: trialBalance
        });
    }
};

export default ledgerController;
