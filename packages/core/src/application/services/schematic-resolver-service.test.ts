import { describe, expect, it } from 'vitest';
import type {
  FootprintCatalogRecord,
  SchematicKnowledgeCatalog,
  SymbolCatalogRecord,
} from '@pcb/contracts';
import type { SchematicKnowledgeStorePort } from '../ports/schematic-knowledge-store-port.js';
import { SchematicResolverService } from './schematic-resolver-service.js';

const symbols: SymbolCatalogRecord[] = [
  {
    schemaVersion: '1.0',
    id: 'symbol:ESP32',
    libraryId: 'MCU:ESP32',
    name: 'ESP32',
    sourcePath: 'esp32.kicad_sym',
    sourceHash: `sha256:${'a'.repeat(64)}`,
    aliases: ['esp'],
    properties: {},
    pins: [
      {
        number: '1',
        name: 'EN',
        electricalType: 'input',
        unit: 1,
        hidden: false,
        source: { path: 'esp32.kicad_sym', line: 2 },
      },
      {
        number: '2',
        name: 'NC',
        electricalType: 'no_connect',
        unit: 1,
        hidden: false,
        source: { path: 'esp32.kicad_sym', line: 3 },
      },
    ],
  },
  {
    schemaVersion: '1.0',
    id: 'symbol:ALT_ESP32',
    libraryId: 'MCU:ALT_ESP32',
    name: 'ALT_ESP32',
    sourcePath: 'alt.kicad_sym',
    sourceHash: `sha256:${'b'.repeat(64)}`,
    aliases: ['esp'],
    properties: {},
    pins: [
      {
        number: '1',
        name: 'EN',
        electricalType: 'input',
        unit: 1,
        hidden: false,
        source: { path: 'alt.kicad_sym', line: 2 },
      },
    ],
  },
  {
    schemaVersion: '1.0',
    id: 'symbol:LDO',
    libraryId: 'Power:LDO',
    name: 'LDO',
    sourcePath: 'ldo.kicad_sym',
    sourceHash: `sha256:${'c'.repeat(64)}`,
    aliases: [],
    properties: {},
    pins: [
      {
        number: '1',
        name: 'VOUT',
        electricalType: 'power_out',
        unit: 1,
        hidden: false,
        source: { path: 'ldo.kicad_sym', line: 2 },
      },
    ],
  },
  {
    schemaVersion: '1.0',
    id: 'symbol:BOOST',
    libraryId: 'Power:BOOST',
    name: 'BOOST',
    sourcePath: 'boost.kicad_sym',
    sourceHash: `sha256:${'d'.repeat(64)}`,
    aliases: [],
    properties: {},
    pins: [
      {
        number: '1',
        name: 'VOUT',
        electricalType: 'power_out',
        unit: 1,
        hidden: false,
        source: { path: 'boost.kicad_sym', line: 2 },
      },
    ],
  },
];

class FakeStore implements SchematicKnowledgeStorePort {
  upsertSymbols(): Promise<SymbolCatalogRecord[]> {
    return Promise.reject(new Error('unused'));
  }
  upsertFootprints(): Promise<FootprintCatalogRecord[]> {
    return Promise.reject(new Error('unused'));
  }
  catalog(): Promise<SchematicKnowledgeCatalog> {
    return Promise.resolve({ schemaVersion: '1.0', symbols, footprints: [] });
  }
}

describe('SchematicResolverService', () => {
  const service = new SchematicResolverService(new FakeStore());

  it('resolves exact symbol pins and classifies rails', async () => {
    const result = await service.resolve('MCU:ESP32.EN -> 3V3');
    expect(result.status).toBe('resolved');
    expect(result.references[0]).toMatchObject({
      status: 'resolved',
      candidates: [{ symbolId: 'symbol:ESP32', pinNumber: '1', pinName: 'EN' }],
    });
    expect(result.references[1]).toMatchObject({ kind: 'net', net: { role: 'power' } });
  });

  it('fails closed on ambiguous endpoint aliases', async () => {
    const result = await service.resolve('esp.EN');
    expect(result.status).toBe('ambiguous');
    expect(result.findings.map(({ code }) => code)).toEqual(['SCH_RESOLVE_REFERENCE_AMBIGUOUS']);
  });

  it('reports unknown endpoint references', async () => {
    const result = await service.resolve('missing.EN');
    expect(result.status).toBe('unresolved');
    expect(result.findings.map(({ code }) => code)).toEqual(['SCH_RESOLVE_REFERENCE_UNRESOLVED']);
  });

  it('rejects no-connect pins', async () => {
    const result = await service.resolve('MCU:ESP32.NC');
    expect(result.status).toBe('invalid');
    expect(result.findings.map(({ code }) => code)).toEqual(['SCH_RESOLVE_NO_CONNECT_PIN']);
  });

  it('rejects direct power-output conflicts', async () => {
    const result = await service.resolve('Power:LDO.VOUT -> Power:BOOST.VOUT');
    expect(result.status).toBe('invalid');
    expect(result.findings.map(({ code }) => code)).toEqual(['SCH_RESOLVE_POWER_OUTPUT_CONFLICT']);
  });
});
