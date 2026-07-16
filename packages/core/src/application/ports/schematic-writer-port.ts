import type { SchematicIntent, SchematicWritePreview, SchematicWriteResult } from '@pcb/contracts';

export interface SchematicWriterPort {
  write(
    intent: SchematicIntent,
    outputDirectory: string,
    preview?: SchematicWritePreview,
  ): Promise<SchematicWriteResult>;
}
