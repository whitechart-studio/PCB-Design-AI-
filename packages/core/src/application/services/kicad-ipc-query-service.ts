import {
  kicadIpcQueryDiscoverySchema,
  kicadIpcQueryOperationSchema,
  kicadIpcQueryResultSchema,
} from '@pcb/contracts';
import { ZodError } from 'zod';
import type { KicadIpcQueryPort } from '../ports/kicad-ipc-query-port.js';
import { PcbError } from '../../domain/errors.js';

export class KicadIpcQueryService {
  public constructor(private readonly ipc: KicadIpcQueryPort) {}

  public async discover(selectedInstanceId?: string) {
    return kicadIpcQueryDiscoverySchema.parse(await this.ipc.discover(selectedInstanceId));
  }

  public async execute(
    operation: string,
    options: { instanceId?: string; timeoutMs?: number; retries?: number } = {},
  ) {
    let parsedOperation;
    try {
      parsedOperation = kicadIpcQueryOperationSchema.parse(operation);
    } catch (error) {
      if (error instanceof ZodError)
        throw new PcbError(
          'INVALID_REQUEST',
          'KiCad IPC operation must be get-version or get-open-documents.',
        );
      throw error;
    }
    return kicadIpcQueryResultSchema.parse(
      await this.ipc.execute({
        ...(options.instanceId ? { instanceId: options.instanceId } : {}),
        operation: parsedOperation,
        timeoutMs: options.timeoutMs ?? 5_000,
        retries: options.retries ?? 2,
      }),
    );
  }
}
