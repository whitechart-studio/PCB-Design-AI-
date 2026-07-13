import { describe, expect, it } from 'vitest';
import { SchematicPatternService } from './schematic-pattern-service.js';
import { FakeSchematicKnowledgeStore, resolverSymbols } from './schematic-resolver-service.test.js';

describe('SchematicPatternService', () => {
  it('lists and explains deterministic support-circuit patterns', () => {
    const service = new SchematicPatternService(new FakeSchematicKnowledgeStore());
    expect(service.list().patterns.map(({ id }) => id)).toContain('pull-up');
    expect(service.explain('pull-up')).toMatchObject({
      requiredOptions: ['target', 'rail', 'value'],
    });
  });

  it('drafts a pull-up support circuit as valid schematic intent', async () => {
    const service = new SchematicPatternService(new FakeSchematicKnowledgeStore());
    const result = await service.draft({
      pattern: 'pull-up',
      target: 'MCU:ESP32.EN',
      rail: '3V3',
      value: '10k',
    });
    expect(result.validation.valid).toBe(true);
    expect(result.intent.supportCircuits).toMatchObject([{ kind: 'pull-up' }]);
    expect(result.intent.connections).toHaveLength(2);
  });

  it('refuses missing or ambiguous component knowledge', async () => {
    await expect(
      new SchematicPatternService(
        new FakeSchematicKnowledgeStore(resolverSymbols.slice(0, 1)),
      ).draft({
        pattern: 'pull-up',
        target: 'MCU:ESP32.EN',
        rail: '3V3',
        value: '10k',
      }),
    ).rejects.toMatchObject({ code: 'ENGINEERING_VALIDATION_FAILED' });
    await expect(
      new SchematicPatternService(new FakeSchematicKnowledgeStore()).draft({
        pattern: 'pull-up',
        target: 'esp.EN',
        rail: '3V3',
        value: '10k',
      }),
    ).rejects.toMatchObject({ code: 'ENGINEERING_VALIDATION_FAILED' });
  });
});
