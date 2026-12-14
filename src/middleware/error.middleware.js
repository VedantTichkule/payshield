import logger from '../utils/logger.js';

export function errorHandler(err, req, res, next) {
    // Handle MySQL duplicate key race conditions gracefully if two requests hit simultaneously
    if (err.code === 'ER_DUP_ENTRY') {
        return res.status(409).json({
            status: 'error',
            message: 'Resource already exists',
            requestId: req.requestId
        });
    }

    const statusCode = err.isOperational ? err.statusCode : 500;
    const message = err.isOperational ? err.message : 'Internal server error';

    if (!err.isOperational) {
        logger.error('Unhandled request error', {
            requestId: req.requestId,
            method: req.method,
            path: req.originalUrl,
            error: err.message,
            stack: err.stack
        });
    }

    return res.status(statusCode).json({
        status: 'error',
        message,
        requestId: req.requestId
    });
}

export default errorHandler;
