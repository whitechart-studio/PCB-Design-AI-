import { describe, expect, it } from 'vitest';
import { errorEnvelopeSchema } from './errors.js';

describe('errorEnvelopeSchema', () => {
  it('accepts and preserves additive unknown fields for forward compatibility', () => {
    const parsed = errorEnvelopeSchema.parse({
      schemaVersion: '1.0',
      ok: false,
      error: {
        code: 'INTERNAL_ERROR',
        severity: 'error',
        message: 'failed',
        futureDetail: true,
      },
      timestamp: new Date().toISOString(),
      futureEnvelopeField: 'preserved',
    });
    expect(parsed['futureEnvelopeField']).toBe('preserved');
    expect(parsed.error['futureDetail']).toBe(true);
  });
});
