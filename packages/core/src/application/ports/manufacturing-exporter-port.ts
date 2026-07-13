import type {
  BoardReadModel,
  ManufacturingExportManifest,
  ManufacturingExportPolicy,
} from '@pcb/contracts';

export interface ManufacturingExportRequest {
  boardPath: string;
  schematicPath?: string;
  outputDirectory: string;
  board: BoardReadModel;
  policy: ManufacturingExportPolicy;
}

export interface ManufacturingExporterPort {
  exportPackage(request: ManufacturingExportRequest): Promise<ManufacturingExportManifest>;
}
