import type { GovernanceRegistry, PromotionEvent } from '@pcb/contracts';
export interface GovernanceStorePort {
  registry(): Promise<GovernanceRegistry>;
  append(event: PromotionEvent): Promise<void>;
}
