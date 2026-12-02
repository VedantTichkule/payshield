export function errorHandler(err, req, res, next) {
    // Handle MySQL duplicate key race conditions gracefully if two requests hit simultaneously
    if (err.code === 'ER_DUP_ENTRY') {
        return res.status(409).json({
            status: 'error',
            message: 'Resource already exists'
        });
    }

    const statusCode = err.isOperational ? err.statusCode : 500;
    const message = err.isOperational ? err.message : 'Internal server error';

    if (!err.isOperational) {
        console.error('Unexpected error:', err);
    }

    return res.status(statusCode).json({
        status: 'error',
        message
    });
}

export default errorHandler;