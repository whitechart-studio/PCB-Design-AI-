import { extname } from 'node:path';
import {
  libraryAssetManifestSchema,
  libraryValidationReportSchema,
  type LibraryAssetManifest,
  type LibraryFinding,
  type LibraryValidationReport,
} from '@pcb/contracts';
import type { AssetReaderPort } from '../ports/asset-reader-port.js';
import type { StructuredDocumentPort } from '../ports/structured-document-port.js';
import { PcbError } from '../../domain/errors.js';

export class LibraryValidationService {
  constructor(
    private readonly documents: StructuredDocumentPort,
    private readonly assets: AssetReaderPort,
  ) {}
  async validate(manifestPath: string): Promise<LibraryValidationReport> {
    const manifest = parseManifest(await this.documents.load(manifestPath));
    const findings: LibraryFinding[] = [];
    const [symbol, footprint] = await Promise.all([
      this.assets.readText(manifest.symbolPath),
      this.assets.readText(manifest.footprintPath),
    ]);
    validateSymbol(symbol, manifest, findings);
    const dimensions = validateFootprint(footprint, manifest, findings);
    const modelExists = await this.assets.exists(manifest.modelPath);
    let modelDimensions: [number, number, number] | undefined;
    if (!modelExists)
      add(
        findings,
        manifest,
        'LIB_MODEL_MISSING',
        'error',
        'model',
        manifest.modelPath,
        'model',
        manifest.id,
        'Referenced 3D model is missing.',
        'Add an approved STEP or WRL model.',
      );
    else {
      if (!['.step', '.stp', '.wrl'].includes(extname(manifest.modelPath).toLowerCase()))
        add(
          findings,
          manifest,
          'LIB_MODEL_FORMAT',
          'error',
          'model',
          manifest.modelPath,
          'model',
          manifest.id,
          '3D model format is unsupported.',
          'Use STEP, STP, or WRL.',
        );
      const text = await this.assets.readText(manifest.modelPath);
      const match = /PCB_BODY_MM\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/.exec(text);
      if (match) modelDimensions = [Number(match[1]), Number(match[2]), Number(match[3])];
      else
        add(
          findings,
          manifest,
          'LIB_MODEL_DIMENSIONS_UNKNOWN',
          'warning',
          'model',
          manifest.modelPath,
          'body',
          manifest.id,
          'Model body dimensions are not declared for automated alignment.',
          'Add a PCB_BODY_MM width height depth metadata comment to the controlled model.',
        );
    }
    const symbolPins = [
      ...symbol.matchAll(/\(pin\s+(\S+)\s+\S+.*?\(name\s+"([^"]*)"\).*?\(number\s+"([^"]+)"\)/g),
    ].map((match) => ({ type: match[1]!, name: match[2]!, number: match[3]! }));
    const footprintPads = [...footprint.matchAll(/^\s*\(pad\s+"([^"]+)"/gm)].map(
      (match) => match[1]!,
    );
    for (const pin of symbolPins)
      if (!footprintPads.includes(pin.number))
        add(
          findings,
          manifest,
          'LIB_PAD_MAPPING_MISSING',
          'error',
          'mapping',
          manifest.footprintPath,
          'pad',
          pin.number,
          `Symbol pin ${pin.number} has no footprint pad.`,
          'Add or renumber the matching footprint pad.',
        );
    for (const pad of footprintPads)
      if (!symbolPins.some(({ number }) => number === pad))
        add(
          findings,
          manifest,
          'LIB_PIN_MAPPING_MISSING',
          'error',
          'mapping',
          manifest.symbolPath,
          'pin',
          pad,
          `Footprint pad ${pad} has no symbol pin.`,
          'Add or renumber the matching symbol pin.',
        );
    const alignment =
      dimensions && modelDimensions
        ? {
            footprintWidthMm: dimensions[0],
            footprintHeightMm: dimensions[1],
            modelWidthMm: modelDimensions[0],
            modelHeightMm: modelDimensions[1],
            deltaWidthMm: round(Math.abs(dimensions[0] - modelDimensions[0])),
            deltaHeightMm: round(Math.abs(dimensions[1] - modelDimensions[1])),
            withinTolerance:
              Math.abs(dimensions[0] - modelDimensions[0]) <= manifest.tolerance.value &&
              Math.abs(dimensions[1] - modelDimensions[1]) <= manifest.tolerance.value,
          }
        : undefined;
    if (alignment && !alignment.withinTolerance)
      add(
        findings,
        manifest,
        'LIB_MODEL_ALIGNMENT_TOLERANCE',
        'error',
        'model',
        manifest.modelPath,
        'body',
        manifest.id,
        '3D body dimensions exceed the configured footprint tolerance.',
        'Align the model origin/scale or correct the controlled body dimensions.',
      );
    return libraryValidationReportSchema.parse({
      schemaVersion: '1.0',
      manifestId: manifest.id,
      passed: !findings.some(({ severity, waived }) => severity === 'error' && !waived),
      assets: {
        symbol: manifest.symbolPath,
        footprint: manifest.footprintPath,
        model: manifest.modelPath,
      },
      findings,
      ...(alignment ? { alignment } : {}),
    });
  }
}

function validateSymbol(
  text: string,
  manifest: LibraryAssetManifest,
  findings: LibraryFinding[],
): void {
  const datasheet = /\(property\s+"Datasheet"\s+"([^"]*)"/.exec(text)?.[1];
  if (datasheet !== manifest.datasheet)
    add(
      findings,
      manifest,
      'LIB_SYMBOL_DATASHEET_MISMATCH',
      'error',
      'symbol',
      manifest.symbolPath,
      'property',
      'Datasheet',
      'Symbol datasheet does not match the approved manifest.',
      'Update the symbol Datasheet property.',
    );
  const pins = [
    ...text.matchAll(/\(pin\s+(\S+)\s+\S+.*?\(name\s+"([^"]*)"\).*?\(number\s+"([^"]+)"\)/g),
  ].map((match) => ({ type: match[1]!, name: match[2]!, number: match[3]! }));
  for (const expected of manifest.expectedPins) {
    const pin = pins.find(({ number }) => number === expected.number);
    if (!pin)
      add(
        findings,
        manifest,
        'LIB_SYMBOL_PIN_MISSING',
        'error',
        'symbol',
        manifest.symbolPath,
        'pin',
        expected.number,
        `Expected pin ${expected.number} is missing.`,
        'Add the pin using the approved number and name.',
      );
    else {
      if (pin.name !== expected.name)
        add(
          findings,
          manifest,
          'LIB_SYMBOL_PIN_NAME',
          'error',
          'symbol',
          manifest.symbolPath,
          'pin',
          expected.number,
          `Pin ${expected.number} name differs from the manifest.`,
          'Align the pin name with the datasheet.',
        );
      if (pin.type !== expected.electricalType)
        add(
          findings,
          manifest,
          'LIB_SYMBOL_PIN_TYPE',
          'error',
          'symbol',
          manifest.symbolPath,
          'pin',
          expected.number,
          `Pin ${expected.number} electrical type differs.`,
          'Set the approved KiCad electrical pin type.',
        );
    }
  }
  for (const duplicate of pins.filter(
    (pin, index) => pins.findIndex(({ number }) => number === pin.number) !== index,
  ))
    add(
      findings,
      manifest,
      'LIB_SYMBOL_PIN_DUPLICATE',
      'error',
      'symbol',
      manifest.symbolPath,
      'pin',
      duplicate.number,
      `Pin number ${duplicate.number} is duplicated.`,
      'Assign every logical pin a unique number.',
    );
}
function validateFootprint(
  text: string,
  manifest: LibraryAssetManifest,
  findings: LibraryFinding[],
): [number, number] | undefined {
  for (const match of text.matchAll(
    /^\s*\(pad\s+"([^"]+)".*?\(size\s+([\d.]+)\s+([\d.]+)\)(?:.*?\(drill\s+([\d.]+))?/gm,
  )) {
    const [number, width, height, drill] = [
      match[1]!,
      Number(match[2]),
      Number(match[3]),
      match[4] ? Number(match[4]) : 0,
    ];
    if (drill > Math.min(width, height))
      add(
        findings,
        manifest,
        'LIB_FOOTPRINT_DRILL_OVERSIZE',
        'error',
        'footprint',
        manifest.footprintPath,
        'pad',
        number,
        `Pad ${number} drill exceeds pad size.`,
        'Increase annular pad size or reduce the drill.',
      );
  }
  const courtyard =
    /\(fp_rect\s+\(start\s+(-?[\d.]+)\s+(-?[\d.]+)\)\s+\(end\s+(-?[\d.]+)\s+(-?[\d.]+)\).*?\(layer\s+"F.CrtYd"\)/.exec(
      text,
    );
  if (!courtyard) {
    add(
      findings,
      manifest,
      'LIB_FOOTPRINT_COURTYARD_MISSING',
      'error',
      'footprint',
      manifest.footprintPath,
      'courtyard',
      manifest.id,
      'Footprint has no F.CrtYd boundary.',
      'Add a closed manufacturing courtyard.',
    );
    return undefined;
  }
  return [
    Math.abs(Number(courtyard[3]) - Number(courtyard[1])),
    Math.abs(Number(courtyard[4]) - Number(courtyard[2])),
  ];
}
function add(
  findings: LibraryFinding[],
  manifest: LibraryAssetManifest,
  code: string,
  severity: LibraryFinding['severity'],
  asset: LibraryFinding['asset'],
  path: string,
  objectType: string,
  objectId: string,
  message: string,
  remediation: string,
): void {
  const waiver = manifest.waivers.find(
    (item) => item.findingCode === code && item.objectId === objectId,
  );
  findings.push({
    code,
    severity,
    asset,
    message,
    location: { path, objectType, objectId },
    remediation,
    waived: Boolean(waiver),
    ...(waiver ? { waiver } : {}),
  });
}
function parseManifest(value: unknown): LibraryAssetManifest {
  try {
    return libraryAssetManifestSchema.parse(value);
  } catch (error) {
    throw new PcbError(
      'INVALID_REQUEST',
      `Invalid library manifest: ${error instanceof Error ? error.message : String(error)}`,
      'Correct manifest paths, expectations, tolerances, and waiver approvals.',
      { cause: error },
    );
  }
}
function round(value: number): number {
  return Number(value.toFixed(6));
}
