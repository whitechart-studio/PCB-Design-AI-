import type {
  EditRecoveryResult,
  EditTransactionPlan,
  EditTransactionResult,
} from '@pcb/contracts';

export interface EditAssetMetadata {
  sha256: string;
  bytes: number;
}

export interface EditApplyResult {
  status: 'committed' | 'rolled-back';
  beforeHash: string;
  afterHash: string;
  validation: EditTransactionResult['validation'];
  idempotentReplay: boolean;
  recoveryJournal: string;
}

export interface EditTransactionPort {
  inspect(path: string): Promise<EditAssetMetadata>;
  getCommitted(
    transactionId: string,
  ): Promise<{ plan: EditTransactionPlan; result: EditApplyResult } | undefined>;
  apply(plan: EditTransactionPlan): Promise<EditApplyResult>;
  recover(transactionId: string): Promise<EditRecoveryResult>;
}
