import { lstat, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve } from 'node:path';

export interface WorkspaceAuthorizer {
  authorizeRead(path: string): Promise<string>;
  authorizeWrite(path: string): Promise<string>;
}

export class WorkspaceBoundary implements WorkspaceAuthorizer {
  private readonly rootPath: string;
  private readonly writeRootPaths: readonly string[];

  constructor(root: string, options: { writeRoots?: readonly string[] } = {}) {
    this.rootPath = resolve(root);
    this.writeRootPaths = (options.writeRoots ?? []).map((path) => resolve(this.rootPath, path));
  }

  async authorizeRead(path: string): Promise<string> {
    const root = await realpath(this.rootPath);
    const candidate = await realpath(this.resolveInput(path)).catch(() => {
      throw new WorkspaceBoundaryError('read', 'Path does not exist inside the workspace.');
    });
    if (!isWithin(root, candidate))
      throw new WorkspaceBoundaryError('read', 'Path resolves outside the workspace.');
    return candidate;
  }

  async authorizeWrite(path: string): Promise<string> {
    const root = await realpath(this.rootPath);
    const candidate = await canonicalProspectivePath(this.resolveInput(path));
    if (!isWithin(root, candidate))
      throw new WorkspaceBoundaryError('write', 'Path resolves outside the workspace.');
    const allowedRoots = await Promise.all(
      this.writeRootPaths.map((writeRoot) => canonicalProspectivePath(writeRoot)),
    );
    if (!allowedRoots.some((writeRoot) => isWithin(writeRoot, candidate)))
      throw new WorkspaceBoundaryError('write', 'Path is outside approved write roots.');
    return candidate;
  }

  private resolveInput(path: string): string {
    return isAbsolute(path) ? resolve(path) : resolve(this.rootPath, path);
  }
}

export class WorkspaceBoundaryError extends Error {
  readonly code = 'WORKSPACE_VIOLATION';
  readonly remediation = 'Use a path inside the configured workspace and approved output roots.';

  constructor(
    readonly access: 'read' | 'write',
    message: string,
  ) {
    super(message);
    this.name = 'WorkspaceBoundaryError';
  }
}

async function canonicalProspectivePath(path: string): Promise<string> {
  const missing: string[] = [];
  let cursor = resolve(path);
  while (!(await exists(cursor))) {
    const parent = dirname(cursor);
    if (parent === cursor) throw new WorkspaceBoundaryError('write', 'No existing parent found.');
    missing.unshift(relative(parent, cursor));
    cursor = parent;
  }
  return resolve(await realpath(cursor), ...missing);
}

async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch {
    return false;
  }
}

function isWithin(root: string, candidate: string): boolean {
  const path = relative(root, candidate);
  return path === '' || (!path.startsWith('..') && !isAbsolute(path));
}
