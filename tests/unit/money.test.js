import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    parseToMinorUnits,
    parseSignedMinorUnits,
    formatFromMinorUnits
} from '../../src/utils/money.js';

describe('Day 10 Unit Tests — Exact Money Math (DECIMAL 18,4)', () => {
    it('avoids IEEE-754 floating-point drift (0.1 + 0.2 === 0.3000)', () => {
        const sum = parseToMinorUnits('0.1') + parseToMinorUnits('0.2');
        assert.equal(sum, parseToMinorUnits('0.3'));
        assert.equal(formatFromMinorUnits(sum), '0.3000');
    });

    it('supports full DECIMAL(18,4) precision beyond Number.MAX_SAFE_INTEGER', () => {
        const a = parseToMinorUnits('99999999999990.0000');
        const b = parseToMinorUnits('9.9999');
        assert.equal(formatFromMinorUnits(a + b), '99999999999999.9999');
    });

    it('rejects zero, negative, non-finite, boolean, and >4 decimal inputs', () => {
        for (const badValue of ['0', '0.0000', '-5.00', -1, '1.12345', 'abc', null, undefined, true, NaN, Infinity]) {
            assert.throws(() => parseToMinorUnits(badValue), { statusCode: 400 });
        }
    });

    it('rejects values exceeding DECIMAL(18,4) ceiling', () => {
        assert.throws(() => parseToMinorUnits('100000000000000.0000'), { statusCode: 400 });
    });

    it('parses and formats signed SQL balances accurately', () => {
        assert.equal(parseSignedMinorUnits('-42.1250'), -421250n);
        assert.equal(formatFromMinorUnits(-421250n), '-42.1250');
        assert.equal(formatFromMinorUnits(0n), '0.0000');
    });
});
