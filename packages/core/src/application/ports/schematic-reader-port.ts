import type { SchematicReadModel } from '@pcb/contracts';

export interface SchematicReaderPort {
  read(path: string): Promise<SchematicReadModel>;
}
