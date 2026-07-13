import type {
  KicadIpcQueryDiscovery,
  KicadIpcQueryOperation,
  KicadIpcQueryResult,
} from '@pcb/contracts';

export interface KicadIpcQueryPort {
  discover(selectedInstanceId?: string): Promise<KicadIpcQueryDiscovery>;
  execute(request: {
    instanceId?: string;
    operation: KicadIpcQueryOperation;
    timeoutMs: number;
    retries: number;
  }): Promise<KicadIpcQueryResult>;
}
