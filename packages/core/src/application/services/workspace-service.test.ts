import { describe, expect, it, vi } from 'vitest';
import { WorkspaceService } from './workspace-service.js';

describe('WorkspaceService', () => {
  it('returns versioned read and write authorization reports', async () => {
    const policy = {
      authorizeRead: vi.fn().mockResolvedValue('/workspace/input'),
      authorizeWrite: vi.fn().mockRejectedValue(new Error('outside approved write roots')),
    };
    const service = new WorkspaceService(policy);
    await expect(service.check('input', 'read')).resolves.toMatchObject({
      schemaVersion: '1.0',
      allowed: true,
      access: 'read',
    });
    await expect(service.check('output', 'write')).resolves.toMatchObject({
      allowed: false,
      diagnostic: 'outside approved write roots',
    });
  });
});
