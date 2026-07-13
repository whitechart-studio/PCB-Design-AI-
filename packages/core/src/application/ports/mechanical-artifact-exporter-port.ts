import type { MechanicalReviewProfile } from '@pcb/contracts';

export interface MechanicalArtifactExportRequest {
  boardPath: string;
  sourceHash: string;
  outputDirectory: string;
  profile: MechanicalReviewProfile;
}

export interface MechanicalArtifactExportResult {
  artifacts: Array<
    | {
        path: string;
        sha256: string;
        bytes: number;
        kind: 'render';
        viewId: string;
        width: number;
        height: number;
      }
    | {
        path: string;
        sha256: string;
        bytes: number;
        kind: 'step';
      }
  >;
  tool: { name: 'kicad-cli'; version: string };
  manifestHash: string;
}

export interface MechanicalArtifactExporterPort {
  exportArtifacts(
    request: MechanicalArtifactExportRequest,
  ): Promise<MechanicalArtifactExportResult>;
}
