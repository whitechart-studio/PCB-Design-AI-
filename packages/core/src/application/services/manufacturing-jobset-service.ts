import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { ZodError } from 'zod';
import {
  manufacturingExportManifestSchema,
  manufacturingJobsetPlanSchema,
  manufacturingJobsetResultSchema,
  manufacturingJobsetSchema,
  manufacturingReleaseBundleSchema,
  type ManufacturingExportManifest,
  type ManufacturingJob,
  type ManufacturingJobResult,
  type ManufacturingJobset,
  type ManufacturingJobsetPlan,
  type ManufacturingJobsetResult,
  type ManufacturingReleaseBundle,
} from '@pcb/contracts';
import type { AssetReaderPort } from '../ports/asset-reader-port.js';
import type { AssetWriterPort } from '../ports/asset-writer-port.js';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { PcbError, errorMessage } from '../../domain/errors.js';
import type { ManufacturingExportService } from './manufacturing-export-service.js';

export type ManufacturingReleaseSignature = {
  mode: 'hash-only' | 'external-detached';
  signer: string;
  signature: `sha256:${string}`;
};

export interface ManufacturingReleaseSigner {
  sign(input: {
    jobset: string;
    sourceRevision: string;
    releaseHash: `sha256:${string}`;
    mode: 'hash-only' | 'external-detached';
    signer: string;
  }): Promise<ManufacturingReleaseSignature>;
}

export class HashOnlyManufacturingReleaseSigner implements ManufacturingReleaseSigner {
  public sign(input: {
    jobset: string;
    sourceRevision: string;
    releaseHash: `sha256:${string}`;
    mode: 'hash-only' | 'external-detached';
    signer: string;
  }): Promise<ManufacturingReleaseSignature> {
    return Promise.resolve({
      mode: input.mode,
      signer: input.signer,
      signature: `sha256:${hash(canonical(input))}`,
    });
  }
}

export class ManufacturingJobsetService {
  public constructor(
    private readonly documents: StructuredDocumentPort,
    private readonly manufacturingExportService: ManufacturingExportService,
    private readonly assets: AssetReaderPort,
    private readonly writer: AssetWriterPort,
    private readonly signer: ManufacturingReleaseSigner = new HashOnlyManufacturingReleaseSigner(),
  ) {}

  public async plan(jobsetPath: string): Promise<ManufacturingJobsetPlan> {
    const jobset = await this.loadJobset(jobsetPath);
    const base = {
      schemaVersion: '1.0' as const,
      jobset: jobset.name,
      sourceRevision: jobset.sourceRevision,
      deterministic: true as const,
      jobs: normalizedJobs(jobset).map((job) => ({
        id: job.id,
        kind: job.kind,
        status: job.enabled ? ('ready' as const) : ('skipped' as const),
        boardPath: job.boardPath,
        policyPath: job.policyPath,
        outputDirectory: job.outputDirectory,
        ...(job.schematicPath ? { schematicPath: job.schematicPath } : {}),
      })),
    };
    return manufacturingJobsetPlanSchema.parse({
      ...base,
      planHash: `sha256:${hash(canonical(base))}`,
    });
  }

  public async run(jobsetPath: string): Promise<ManufacturingJobsetResult> {
    const jobset = await this.loadJobset(jobsetPath);
    return this.runJobset(jobset);
  }

  public async bundle(
    jobsetPath: string,
    outputDirectory?: string,
  ): Promise<ManufacturingReleaseBundle> {
    const jobset = await this.loadJobset(jobsetPath);
    const result = await this.runJobset(jobset);
    const releaseOutput = outputDirectory ?? jobset.release?.outputDirectory;
    if (!releaseOutput)
      throw new PcbError(
        'INVALID_REQUEST',
        'Release output directory is required in the jobset or --output.',
      );
    const signing = jobset.release?.signing ?? { mode: 'hash-only' as const, signer: 'pcb-cli' };
    if (!result.passed)
      return this.blockedRelease(jobset, result, releaseOutput, [
        'One or more jobset jobs failed.',
      ]);

    const verification = await this.verifyExportManifests(result);
    if (verification.blockers.length > 0)
      return this.blockedRelease(jobset, result, releaseOutput, verification.blockers);

    const manifestPath = join(releaseOutput, 'release-manifest.json');
    const checksumsPath = join(releaseOutput, 'checksums.sha256');
    const signaturePath = join(releaseOutput, 'signature.txt');
    const base = {
      schemaVersion: '1.0' as const,
      jobset: jobset.name,
      sourceRevision: jobset.sourceRevision,
      outputDirectory: releaseOutput,
      released: true,
      blockers: [],
      manifestPath,
      checksumsPath,
      signaturePath,
      jobs: result.jobs,
      artifacts: verification.artifacts,
      toolVersions: result.toolVersions,
    };
    const releaseHash = `sha256:${hash(canonical(base))}` as const;
    const release = manufacturingReleaseBundleSchema.parse({
      ...base,
      signing: await this.signer.sign({
        jobset: jobset.name,
        sourceRevision: jobset.sourceRevision,
        releaseHash,
        mode: signing.mode,
        signer: signing.signer,
      }),
      releaseHash,
    });
    await this.writer.writeText(checksumsPath, checksums(release));
    await this.writer.writeText(signaturePath, `${release.signing.signature}\n`);
    await this.writer.writeText(manifestPath, `${JSON.stringify(release, null, 2)}\n`);
    return release;
  }

  private async runJobset(jobset: ManufacturingJobset): Promise<ManufacturingJobsetResult> {
    const jobs: ManufacturingJobResult[] = [];
    for (const job of normalizedJobs(jobset)) {
      if (!job.enabled) {
        jobs.push({
          id: job.id,
          kind: job.kind,
          status: 'skipped',
          outputDirectory: job.outputDirectory,
        });
        continue;
      }
      try {
        jobs.push({
          id: job.id,
          kind: job.kind,
          status: 'passed',
          outputDirectory: job.outputDirectory,
          manifest: await this.manufacturingExportService.export(
            job.boardPath,
            job.policyPath,
            job.outputDirectory,
            job.schematicPath,
          ),
        });
      } catch (error) {
        jobs.push({
          id: job.id,
          kind: job.kind,
          status: 'failed',
          outputDirectory: job.outputDirectory,
          error: {
            code: errorCode(error),
            message: errorMessage(error),
            ...(error instanceof PcbError && error.remediation
              ? { remediation: error.remediation }
              : {}),
          },
        });
      }
    }
    const toolVersions = collectToolVersions(jobs);
    const base = {
      schemaVersion: '1.0' as const,
      jobset: jobset.name,
      sourceRevision: jobset.sourceRevision,
      deterministic: true as const,
      passed: jobs.every((job) => job.status === 'passed' || job.status === 'skipped'),
      partialFailuresRetained: true as const,
      jobs,
      toolVersions,
    };
    return manufacturingJobsetResultSchema.parse({
      ...base,
      resultHash: `sha256:${hash(canonical(base))}`,
    });
  }

  private async verifyExportManifests(result: ManufacturingJobsetResult): Promise<{
    blockers: string[];
    artifacts: ManufacturingReleaseBundle['artifacts'];
  }> {
    const blockers: string[] = [];
    const artifacts: ManufacturingReleaseBundle['artifacts'] = [];
    for (const job of result.jobs) {
      if (job.status !== 'passed' || !job.manifest) continue;
      const manifestPath = join(job.outputDirectory, 'manifest.json');
      let manifest: ManufacturingExportManifest;
      try {
        manifest = manufacturingExportManifestSchema.parse(await this.documents.load(manifestPath));
      } catch {
        blockers.push(`${job.id}: export manifest cannot be loaded from ${manifestPath}.`);
        continue;
      }
      const expectedHash = exportManifestHash(manifest);
      if (manifest.manifestHash !== expectedHash)
        blockers.push(`${job.id}: export manifest hash mismatch at ${manifestPath}.`);
      if (manifest.manifestHash !== job.manifest.manifestHash)
        blockers.push(`${job.id}: exported manifest does not match recorded job result.`);
      for (const artifact of manifest.artifacts) {
        const sourcePath = join(manifest.outputDirectory, artifact.path);
        if (!(await this.assets.exists(sourcePath)))
          blockers.push(`${job.id}: artifact is missing: ${sourcePath}.`);
        artifacts.push({ ...artifact, jobId: job.id, sourcePath });
      }
    }
    artifacts.sort(
      (a, b) => a.jobId.localeCompare(b.jobId) || a.sourcePath.localeCompare(b.sourcePath),
    );
    return { blockers, artifacts };
  }

  private async blockedRelease(
    jobset: ManufacturingJobset,
    result: ManufacturingJobsetResult,
    outputDirectory: string,
    blockers: string[],
  ): Promise<ManufacturingReleaseBundle> {
    const base = {
      schemaVersion: '1.0' as const,
      jobset: jobset.name,
      sourceRevision: jobset.sourceRevision,
      outputDirectory,
      released: false,
      blockers,
      jobs: result.jobs,
      artifacts: [],
      toolVersions: result.toolVersions,
    };
    const releaseHash = `sha256:${hash(canonical(base))}` as const;
    const signing = jobset.release?.signing ?? { mode: 'hash-only' as const, signer: 'pcb-cli' };
    return manufacturingReleaseBundleSchema.parse({
      ...base,
      signing: await this.signer.sign({
        jobset: jobset.name,
        sourceRevision: jobset.sourceRevision,
        releaseHash,
        mode: signing.mode,
        signer: signing.signer,
      }),
      releaseHash,
    });
  }

  private async loadJobset(path: string): Promise<ManufacturingJobset> {
    try {
      return manufacturingJobsetSchema.parse(await this.documents.load(path));
    } catch (error) {
      if (error instanceof ZodError)
        throw new PcbError(
          'INVALID_REQUEST',
          `Manufacturing jobset is invalid: ${error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`,
        );
      throw error;
    }
  }
}

function normalizedJobs(jobset: ManufacturingJobset): ManufacturingJob[] {
  return [...jobset.jobs].sort((a, b) => a.id.localeCompare(b.id));
}

function collectToolVersions(jobs: ManufacturingJobResult[]) {
  const versions = new Map<string, string>();
  for (const job of jobs)
    if (job.manifest) versions.set(job.manifest.tool.name, job.manifest.tool.version);
  return [...versions.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, version]) => ({ name, version }));
}

function exportManifestHash(manifest: ManufacturingExportManifest): `sha256:${string}` {
  const base = Object.fromEntries(
    Object.entries(manifest).filter(([key]) => key !== 'manifestHash'),
  );
  return `sha256:${hash(canonical(base))}`;
}

function checksums(release: ManufacturingReleaseBundle): string {
  return `${release.artifacts
    .map((artifact) => `${artifact.sha256.replace('sha256:', '')}  ${artifact.sourcePath}`)
    .sort()
    .join('\n')}\n${release.releaseHash.replace('sha256:', '')}  release-manifest.json\n`;
}

function errorCode(error: unknown): string {
  return error instanceof PcbError ? error.code : 'INTERNAL_ERROR';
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
