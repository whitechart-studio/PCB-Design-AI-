import { describe, expect, it } from 'vitest';
import { PcbError, errorMessage } from './errors.js';

describe('domain errors', () => {
  it('preserves stable codes and normalizes unknown failures', () => {
    const error = new PcbError('INVALID_BOARD', 'Board is invalid');
    expect(error.name).toBe('PcbError');
    expect(error.code).toBe('INVALID_BOARD');
    expect(errorMessage(error)).toBe('Board is invalid');
    expect(errorMessage(42)).toBe('42');
  });
});
