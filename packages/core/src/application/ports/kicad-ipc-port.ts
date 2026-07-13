import type {
  GuardedEditOperation,
  KicadIpcDiscoveryReport,
  KicadIpcInstance,
} from '@pcb/contracts';

export type KicadIpcDiscoveryRequest = {
  instanceId?: string;
  projectPath?: string;
  token?: string;
};

export type KicadIpcNegotiation = {
  instance: KicadIpcInstance;
  protocolVersion: string;
  timeoutMs: number;
};

export type KicadIpcValidation = {
  passed: boolean;
  findings: Array<{
    code: string;
    severity: 'warning' | 'error';
    message: string;
    remediation: string;
  }>;
};

export type KicadIpcTransactionResult = {
  snapshotRef: string;
  validation: KicadIpcValidation;
  rolledBack: boolean;
};

export interface KicadIpcPort {
  discover(request: KicadIpcDiscoveryRequest): Promise<KicadIpcDiscoveryReport>;
  negotiate(instanceId: string, timeoutMs: number): Promise<KicadIpcNegotiation>;
  snapshot(instanceId: string, targetPath: string): Promise<{ snapshotRef: string }>;
  applyOperations(
    instanceId: string,
    targetPath: string,
    operations: GuardedEditOperation[],
    idempotencyKey: string,
  ): Promise<void>;
  validate(instanceId: string, targetPath: string): Promise<KicadIpcValidation>;
  rollback(instanceId: string, snapshotRef: string): Promise<void>;
  executeTransaction?(
    instanceId: string,
    targetPath: string,
    operations: GuardedEditOperation[],
    idempotencyKey: string,
    timeoutMs: number,
  ): Promise<KicadIpcTransactionResult>;
}
