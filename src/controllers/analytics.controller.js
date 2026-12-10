import analyticsService from '../services/analytics.service.js';

export const analyticsController = {
    async getAccountStatement(req, res) {
        const { from, to, limit, offset } = req.query;
        const statement = await analyticsService.getAccountStatement({
            accountId: req.params.accountId,
            requester: req.user,
            from,
            to,
            limit,
            offset
        });

        return res.status(200).json({
            status: 'success',
            data: statement
        });
    },

    async getDailyCashflow(req, res) {
        const { days } = req.query;
        const cashflow = await analyticsService.getDailyCashflow({
            accountId: req.params.accountId,
            requester: req.user,
            days
        });

        return res.status(200).json({
            status: 'success',
            data: cashflow
        });
    },

    async getPlatformAnalytics(req, res) {
        const data = await analyticsService.getPlatformAnalytics(req.query.explainAccountId);

        return res.status(200).json({
            status: 'success',
            data
        });
    }
};

export default analyticsController;
