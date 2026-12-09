import AppError from './AppError.js';
const DECIMAL_PLACES = 4;
const SCALE_FACTOR = 10_000n;
const POSITIVE_DECIMAL_REGEX = /^\d+(\.\d{1,4})?$/;
const MAX_DECIMAL_18_4_UNITS = 999_999_999_999_999_999n; // (10^18 - 1)

/**
 * Parses a positive decimal value (string or number) into exact integer minor units (10^-4).
 * Rejects floats with > 4 decimal places, zero/negative values, and non-numeric input.
 */
export function parseToMinorUnits(value) {
    if (value === null || value === undefined || typeof value === 'boolean') {
        throw new AppError('Amount must be a positive decimal number', 400);
    }

    if (typeof value === 'number' && !Number.isFinite(value)) {
        throw new AppError('Amount must be a finite number', 400);
    }

    const normalized = String(value).trim();
    if (!POSITIVE_DECIMAL_REGEX.test(normalized)) {
        throw new AppError('Amount must be a positive decimal with up to 4 decimal places', 400);
    }

    const [wholePart, fracPart = ''] = normalized.split('.');
    const paddedFrac = fracPart.padEnd(DECIMAL_PLACES, '0');
    const units = BigInt(wholePart) * SCALE_FACTOR + BigInt(paddedFrac);

    if (units <= 0n) {
        throw new AppError('Amount must be greater than zero', 400);
    }

    if (units > MAX_DECIMAL_18_4_UNITS) {
        throw new AppError('Amount exceeds DECIMAL(18,4) maximum precision', 400);
    }

    return units;
}

/**
 * Parses a non-negative (or signed) decimal string returned from SQL into BigInt minor units.
 */
export function parseSignedMinorUnits(value) {
    const normalized = String(value ?? '0').trim();
    const isNegative = normalized.startsWith('-');
    const unsigned = isNegative ? normalized.slice(1) : normalized;
    const [wholePart, fracPart = ''] = unsigned.split('.');
    const paddedFrac = fracPart.padEnd(DECIMAL_PLACES, '0').slice(0, DECIMAL_PLACES);
    const units = BigInt(wholePart || '0') * SCALE_FACTOR + BigInt(paddedFrac);
    return isNegative ? -units : units;
}

/**
 * Formats BigInt minor units (10^-4) back into an exact 4-decimal string (e.g. "100.5000").
 */
export function formatFromMinorUnits(units) {
    const value = typeof units === 'bigint' ? units : BigInt(units);
    const sign = value < 0n ? '-' : '';
    const abs = value < 0n ? -value : value;
    const whole = abs / SCALE_FACTOR;
    const frac = (abs % SCALE_FACTOR).toString().padStart(DECIMAL_PLACES, '0');
    return `${sign}${whole}.${frac}`;
}