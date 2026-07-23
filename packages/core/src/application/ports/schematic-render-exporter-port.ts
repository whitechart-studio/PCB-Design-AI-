import type { GeneratedSchematicArtifact } from '@pcb/contracts';

export interface SchematicRenderExporterPort {
  exportReviewArtifacts(
    schematicPath: string,
    outputDirectory: string,
  ): Promise<GeneratedSchematicArtifact[]>;
}
