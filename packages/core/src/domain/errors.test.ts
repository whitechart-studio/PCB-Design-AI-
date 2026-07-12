import { describe, expect, it } from 'vitest';
import { PcbError, errorMessage, toErrorEnvelope } from './errors.js';

describe('domain errors', () => {
  it('preserves stable codes and normalizes unknown failures', () => {
    const error = new PcbError('ENGINEERING_VALIDATION_FAILED', 'Board is invalid');
    expect(error.name).toBe('PcbError');
    expect(error.code).toBe('ENGINEERING_VALIDATION_FAILED');
    expect(errorMessage(error)).toBe('Board is invalid');
    expect(errorMessage(42)).toBe('42');
  });

  it('serializes stable error envelopes without exposing unknown failures as trusted codes', () => {
    const envelope = toErrorEnvelope(
      new PcbError('WORKSPACE_VIOLATION', 'Denied', 'Choose a workspace path.'),
      'correlation-1',
    );
    expect(envelope).toMatchObject({
      schemaVersion: '1.0',
      ok: false,
      error: {
        code: 'WORKSPACE_VIOLATION',
        remediation: 'Choose a workspace path.',
        correlationId: 'correlation-1',
      },
    });
    expect(toErrorEnvelope(new Error('unexpected')).error.code).toBe('INTERNAL_ERROR');
  });
});
