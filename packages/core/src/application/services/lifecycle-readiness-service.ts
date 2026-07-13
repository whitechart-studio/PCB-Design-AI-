import { createHash } from 'node:crypto';
import { ZodError } from 'zod';
import {
  lifecycleReadinessManifestSchema,
  lifecycleReadinessReportSchema,
  mcpToolSurface,
  type LifecycleReadinessManifest,
  type LifecycleReadinessReport,
} from '@pcb/contracts';
import type { AssetReaderPort } from '../ports/asset-reader-port.js';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { PcbError } from '../../domain/errors.js';

type Finding = LifecycleReadinessReport['findings'][number];

export class LifecycleReadinessService {
  public constructor(
    private readonly documents: StructuredDocumentPort,
    private readonly assets: AssetReaderPort,
  ) {}

  public async validate(path: string): Promise<LifecycleReadinessReport> {
    const manifest = await this.load(path);
    const findings: Finding[] = [];
    const evidencePaths = [
      manifest.referenceDesignPath,
      manifest.fixtureMatrixPath,
      manifest.performanceBudgetsPath,
      manifest.securityHardeningPath,
      manifest.distributionReleasePlanPath,
      manifest.handbookPath,
      ...manifest.releaseMatrix.map((target) => target.evidencePath),
      ...manifest.stages.flatMap((stage) => stage.evidence.map((item) => item.path)),
    ];
    for (const evidencePath of [...new Set(evidencePaths)])
      if (!(await this.assets.exists(evidencePath)))
        findings.push({
          code: 'LIFECYCLE_EVIDENCE_MISSING',
          severity: 'error',
          message: `${evidencePath} is missing or unavailable.`,
          reference: evidencePath,
          remediation:
            'Regenerate the lifecycle evidence or update the readiness manifest to the reviewed path.',
        });

    const knownMcpTools = new Set(mcpToolSurface.map((tool) => tool.name));
    for (const stage of manifest.stages) {
      const toolEffects = new Set<string>();
      for (const tool of stage.mcpTools)
        if (!knownMcpTools.has(tool)) {
          findings.push({
            code: 'LIFECYCLE_UNKNOWN_MCP_TOOL',
            severity: 'error',
            message: `${stage.id} references MCP tool ${tool}, but it is not in the governed MCP surface.`,
            reference: `${stage.id}:${tool}`,
            remediation: 'Register the tool in the MCP surface or correct the readiness manifest.',
          });
        } else {
          const descriptor = mcpToolSurface.find((item) => item.name === tool);
          if (descriptor) toolEffects.add(descriptor.effect);
        }
      if (stage.effect === 'read-only' && [...toolEffects].some((effect) => effect !== 'read-only'))
        findings.push(effectError(stage.id, stage.effect));
      if (stage.effect === 'workspace-write' && !toolEffects.has('workspace-write'))
        findings.push(effectError(stage.id, stage.effect));
      if (stage.effect === 'session-state' && !toolEffects.has('session-state'))
        findings.push(effectError(stage.id, stage.effect));
    }

    return report(manifest, findings);
  }

  private async load(path: string): Promise<LifecycleReadinessManifest> {
    try {
      return lifecycleReadinessManifestSchema.parse(await this.documents.load(path));
    } catch (error) {
      if (error instanceof ZodError)
        throw new PcbError(
          'INVALID_REQUEST',
          `lifecycle readiness manifest is invalid: ${error.issues
            .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
            .join('; ')}`,
        );
      throw error;
    }
  }
}

function effectError(
  stageId: string,
  effect: LifecycleReadinessManifest['stages'][number]['effect'],
): Finding {
  return {
    code: 'LIFECYCLE_EFFECT_MISMATCH',
    severity: 'error',
    message: `${stageId} does not reference an MCP tool with ${effect} effect.`,
    reference: stageId,
    remediation: 'Align the stage effect with the governed MCP tool surface.',
  };
}

function report(
  manifest: LifecycleReadinessManifest,
  findings: Finding[],
): LifecycleReadinessReport {
  const failed = findings.filter((finding) => finding.severity === 'error').length;
  const evidencePaths = new Set([
    manifest.referenceDesignPath,
    manifest.fixtureMatrixPath,
    manifest.performanceBudgetsPath,
    manifest.securityHardeningPath,
    manifest.distributionReleasePlanPath,
    manifest.handbookPath,
    ...manifest.releaseMatrix.map((target) => target.evidencePath),
    ...manifest.stages.flatMap((stage) => stage.evidence.map((item) => item.path)),
  ]);
  const base = {
    schemaVersion: '1.0' as const,
    sourceRevision: manifest.sourceRevision,
    passed: failed === 0,
    summary: {
      stagesChecked: manifest.stages.length,
      cliCommandsChecked: manifest.stages.reduce(
        (total, stage) => total + stage.cliCommands.length,
        0,
      ),
      mcpToolsChecked: manifest.stages.reduce((total, stage) => total + stage.mcpTools.length, 0),
      evidencePathsChecked: evidencePaths.size,
      releaseTargetsChecked: manifest.releaseMatrix.length,
      failed,
    },
    findings: findings.sort((a, b) => a.code.localeCompare(b.code)),
    stageCoverage: manifest.stages.map((stage) => ({
      id: stage.id,
      cliCommands: stage.cliCommands,
      mcpTools: stage.mcpTools,
      effect: stage.effect,
    })),
  };
  return lifecycleReadinessReportSchema.parse({
    ...base,
    reportHash: `sha256:${hash(canonical(base))}`,
  });
}

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
      .join(',')}}`;
  return JSON.stringify(value);
}
