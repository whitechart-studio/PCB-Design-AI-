#!/usr/bin/env node
import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { resolve, relative, extname } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const graphPath = resolve(root, 'architecture/code-review-graph.json');
const documentPath = resolve(root, 'docs/architecture/code-review-graph.md');
const graph = JSON.parse(await readFile(graphPath, 'utf8'));
const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
const packageToNode = new Map(graph.nodes.map((node) => [node.package, node]));
const failures = [];

for (const node of graph.nodes) {
  const manifestPath = resolve(root, node.path, 'package.json');
  let manifest;
  try {
    manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  } catch (error) {
    failures.push(`${node.id}: cannot read ${relative(root, manifestPath)}: ${error.message}`);
    continue;
  }
  if (manifest.name !== node.package)
    failures.push(`${node.id}: expected package ${node.package}, found ${manifest.name}`);
  const declared = {
    ...manifest.dependencies,
    ...manifest.devDependencies,
    ...manifest.peerDependencies,
    ...manifest.optionalDependencies,
  };
  for (const dependency of Object.keys(declared)) {
    const target = packageToNode.get(dependency);
    if (target && !node.allowedInternalDependencies.includes(target.id))
      failures.push(`${node.id}: package.json contains forbidden edge to ${target.id}`);
  }
  for (const targetId of node.allowedInternalDependencies) {
    const target = nodes.get(targetId);
    if (!target) failures.push(`${node.id}: references unknown node ${targetId}`);
    else if (graph.rules.requireDeclaredWorkspaceDependencies && !(target.package in declared))
      failures.push(`${node.id}: allowed edge to ${targetId} is not declared in package.json`);
  }
  for (const file of await sourceFiles(resolve(root, node.path, 'src'))) {
    const source = await readFile(file, 'utf8');
    for (const dependency of internalImports(source)) {
      const target = packageToNode.get(dependency);
      if (!target) failures.push(`${relative(root, file)}: unknown internal package ${dependency}`);
      else if (!node.allowedInternalDependencies.includes(target.id))
        failures.push(`${relative(root, file)}: forbidden import ${node.id} -> ${target.id}`);
    }
  }
}

if (graph.rules.forbidCycles) detectCycles();
const document = renderDocument();
if (process.argv.includes('--write')) await writeFile(documentPath, document);
else if (graph.rules.requireDocumentUpToDate) {
  const current = await readFile(documentPath, 'utf8').catch(() => '');
  if (current !== document)
    failures.push('docs/architecture/code-review-graph.md is stale; run npm run crg:generate');
}

if (failures.length) {
  process.stderr.write(
    `Code Review Graph validation failed:\n${failures.map((failure) => `- ${failure}`).join('\n')}\n`,
  );
  process.exitCode = 1;
} else
  process.stdout.write(
    `Code Review Graph valid: ${graph.nodes.length} nodes, ${edgeCount()} edges, no cycles.\n`,
  );

async function sourceFiles(directory) {
  const files = [];
  let entries;
  try {
    entries = await readdir(directory);
  } catch {
    return files;
  }
  for (const entry of entries) {
    const path = resolve(directory, entry);
    const details = await stat(path);
    if (details.isDirectory()) files.push(...(await sourceFiles(path)));
    else if (['.ts', '.mts', '.js', '.mjs'].includes(extname(path))) files.push(path);
  }
  return files;
}

function internalImports(source) {
  return [...source.matchAll(/(?:from\s+|import\s*\()['"](@pcb\/[^/'"]+)/g)].map(
    (match) => match[1],
  );
}

function detectCycles() {
  const visiting = new Set();
  const visited = new Set();
  function visit(id, path) {
    if (visiting.has(id)) {
      failures.push(`dependency cycle: ${[...path, id].join(' -> ')}`);
      return;
    }
    if (visited.has(id)) return;
    visiting.add(id);
    for (const target of nodes.get(id)?.allowedInternalDependencies ?? [])
      visit(target, [...path, id]);
    visiting.delete(id);
    visited.add(id);
  }
  for (const id of nodes.keys()) visit(id, []);
}

function edgeCount() {
  return graph.nodes.reduce((count, node) => count + node.allowedInternalDependencies.length, 0);
}

function renderDocument() {
  const lines = [
    '# Code Review Graph',
    '',
    '> Generated from `architecture/code-review-graph.json`. Run `npm run crg:generate`; do not edit manually.',
    '',
    '```mermaid',
    'flowchart LR',
  ];
  for (const node of graph.nodes)
    lines.push(`  ${mermaidId(node.id)}["${node.id}\\n${node.risk} risk"]`);
  for (const node of graph.nodes)
    for (const target of node.allowedInternalDependencies)
      lines.push(`  ${mermaidId(node.id)} --> ${mermaidId(target)}`);
  lines.push(
    '```',
    '',
    '## Review matrix',
    '',
    '| Node | Path | Kind | Risk | Review group | Direct dependencies | Downstream impact |',
    '| --- | --- | --- | --- | --- | --- | --- |',
  );
  for (const node of graph.nodes)
    lines.push(
      `| ${node.id} | \`${node.path}\` | ${node.kind} | ${node.risk} | ${node.reviewGroup} | ${node.allowedInternalDependencies.join(', ') || 'none'} | ${dependents(node.id).join(', ') || 'none'} |`,
    );
  lines.push(
    '',
    '## Required checks',
    '',
    ...graph.requiredChecks.map((check) => `- \`${check}\``),
    '',
    '## Review rule',
    '',
    'A change must be reviewed at the highest risk level among the changed node and all affected downstream nodes. Changes to contracts, core, infrastructure, trust boundaries, or mutation behavior require architecture and security review.',
    '',
  );
  return lines.join('\n');
}

function dependents(id) {
  return graph.nodes
    .filter((node) => node.allowedInternalDependencies.includes(id))
    .map((node) => node.id);
}
function mermaidId(id) {
  return id.replaceAll('-', '_');
}
