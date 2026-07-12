import type { ErrorCode, ErrorEnvelope } from '@pcb/contracts';

export class PcbError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    public readonly remediation?: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'PcbError';
  }
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function toErrorEnvelope(error: unknown, correlationId?: string): ErrorEnvelope {
  const known = hasErrorCode(error);
  return {
    schemaVersion: '1.0',
    ok: false,
    error: {
      code: known ? error.code : 'INTERNAL_ERROR',
      severity: 'error',
      message: errorMessage(error),
      ...(known && error.remediation ? { remediation: error.remediation } : {}),
      ...(correlationId ? { correlationId } : {}),
    },
    timestamp: new Date().toISOString(),
  };
}

function hasErrorCode(error: unknown): error is Error & { code: ErrorCode; remediation?: string } {
  return (
    error instanceof Error &&
    'code' in error &&
    typeof error.code === 'string' &&
    [
      'INVALID_REQUEST',
      'WORKSPACE_VIOLATION',
      'CAPABILITY_UNAVAILABLE',
      'ENGINEERING_VALIDATION_FAILED',
      'EXTERNAL_TOOL_FAILED',
      'OPERATION_TIMEOUT',
      'OPERATION_CANCELLED',
      'OUTPUT_LIMIT_EXCEEDED',
      'INTERNAL_ERROR',
    ].includes(error.code)
  );
}
