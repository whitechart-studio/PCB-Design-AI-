import { describe, expect, it, vi } from 'vitest';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ProcessRunOptions, ProcessRunner } from '@pcb/infrastructure';
import {
  KicadIpcQueryAdapter,
  ProcessKicadIpcTransport,
  type KicadIpcTransport,
} from './kicad-ipc-query-adapter.js';

describe('KicadIpcQueryAdapter', () => {
  it('redacts authentication material and retries a busy GUI instance', async () => {
    const exchange = vi
      .fn()
      .mockResolvedValueOnce({ status: 'busy', apiVersion: '1.0', kicadVersion: '10.0' })
      .mockResolvedValueOnce({
        status: 'ok',
        apiVersion: '1.0',
        kicadVersion: '10.0',
        data: { documents: [] },
      });
    const transport: KicadIpcTransport = { exchange };
    const adapter = new KicadIpcQueryAdapter(transport, {
      environment: {
        KICAD_API_SOCKET: '/private/runtime/api.sock',
        KICAD_API_TOKEN: 'top-secret',
      },
      socketRoot: '/missing',
    });
    const discovery = await adapter.discover();
    expect(discovery).toMatchObject({ tokenRedacted: true, selectionRequired: false });
    expect(JSON.stringify(discovery)).not.toContain('top-secret');
    expect(JSON.stringify(discovery)).not.toContain('/private/runtime');
    await expect(
      adapter.execute({ operation: 'get-open-documents', timeoutMs: 500, retries: 2 }),
    ).resolves.toMatchObject({ attempts: 2, kicadVersion: '10.0' });
  });

  it('requires explicit selection when several instances are configured', async () => {
    const socketRoot = await mkdtemp(join(tmpdir(), 'kicad-ipc-'));
    await Promise.all([
      writeFile(join(socketRoot, 'api.sock'), ''),
      writeFile(join(socketRoot, 'api-123.sock'), ''),
    ]);
    const transport: KicadIpcTransport = { exchange: vi.fn() };
    const adapter = new KicadIpcQueryAdapter(transport, {
      environment: {},
      socketRoot,
    });
    const first = await adapter.discover();
    expect(first).toMatchObject({ selectionRequired: true });
    expect(first.instances).toHaveLength(2);
    await expect(
      adapter.execute({ operation: 'get-version', timeoutMs: 500, retries: 0 }),
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
  });

  it('rejects headless IPC before KiCad 11', async () => {
    const transport: KicadIpcTransport = {
      exchange: vi.fn().mockResolvedValue({
        status: 'ok',
        apiVersion: '1.0',
        kicadVersion: '10.0',
      }),
    };
    const adapter = new KicadIpcQueryAdapter(transport, {
      environment: {
        KICAD_API_SOCKET: '/runtime/api.sock',
        KICAD_API_TOKEN: 'secret',
        KICAD_API_MODE: 'headless',
      },
      socketRoot: '/missing',
    });
    await expect(
      adapter.execute({ operation: 'get-version', timeoutMs: 500, retries: 0 }),
    ).rejects.toMatchObject({ code: 'CAPABILITY_UNAVAILABLE' });
  });
});

describe('ProcessKicadIpcTransport', () => {
  it('passes credentials only through the child environment', async () => {
    let captured:
      { command: string; args: readonly string[]; options?: ProcessRunOptions } | undefined;
    const runner: ProcessRunner = {
      run: (command, args, options) => {
        captured = { command, args, ...(options ? { options } : {}) };
        return Promise.resolve({
          stdout: JSON.stringify({ status: 'ok', apiVersion: '1.0', kicadVersion: '11.0' }),
          stderr: '',
          exitCode: 0,
          signal: null,
          outcome: 'success',
        });
      },
    };
    const transport = new ProcessKicadIpcTransport(runner, 'trusted-helper');
    await transport.exchange({
      endpoint: '/runtime/api.sock',
      token: 'top-secret',
      operation: 'get-version',
      timeoutMs: 500,
    });
    expect(captured).toBeDefined();
    if (!captured) throw new Error('Runner was not invoked.');
    expect(captured.command).toBe('trusted-helper');
    expect(captured.args).toEqual([]);
    expect(captured.options?.stdin).toBe(JSON.stringify({ operation: 'get-version' }));
    expect(captured.options?.env?.['KICAD_API_TOKEN']).toBe('top-secret');
    expect(JSON.stringify(captured.args)).not.toContain('top-secret');
    expect(captured.options?.stdin).not.toContain('top-secret');
  });
});
