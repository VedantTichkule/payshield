import webhookService from '../services/webhook.service.js';

export const webhookController = {
    async handlePaymentGateway(req, res) {
        const signatureHeader = req.get('X-PayShield-Signature');
        const rawBody = req.rawBody ?? JSON.stringify(req.body ?? {});

        const result = await webhookService.processPaymentWebhook({
            rawBody,
            signatureHeader,
            payload: req.body
        });

        return res.status(200).json({
            status: 'success',
            data: result
        });
    }
};

export default webhookController;
