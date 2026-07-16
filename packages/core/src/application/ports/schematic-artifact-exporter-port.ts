import type { SchematicExportEvidence } from '@pcb/contracts';

export interface SchematicArtifactExporterPort {
  export(schematicPath: string, outputDirectory: string): Promise<SchematicExportEvidence>;
}
