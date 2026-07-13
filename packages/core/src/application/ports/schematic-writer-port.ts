import type { SchematicIntent, SchematicWriteResult } from '@pcb/contracts';

export interface SchematicWriterPort {
  write(intent: SchematicIntent, outputDirectory: string): Promise<SchematicWriteResult>;
}
