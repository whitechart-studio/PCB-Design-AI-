import { Command } from 'commander';
import { productVersion } from '../version.js';
import {
  PcbError,
  type ComponentGovernanceService,
  type ComponentSelectionService,
  type BoardService,
  type EngineeringErcService,
  type GeneratedSchematicValidationService,
  type GuardedEditService,
  type BundleService,
  type KnowledgeService,
  type LibraryValidationService,
  type PcbService,
  type RequirementsPolicyService,
  type RoutingRuleService,
  type SecurityHardeningService,
  type ManufacturingDrcService,
  type SchematicIntentService,
  type SchematicDeveloperService,
  type SchematicKnowledgeService,
  type SchematicSymbolResolutionService,
  type SchematicPatternService,
  type SchematicQaService,
  type SchematicQaOptions,
  type SchematicQaRepairOptions,
  type SchematicResolverService,
  type SchematicWriteService,
  type BoardAnalysisService,
  type ManufacturingExportService,
  type ManufacturingJobsetService,
  type MechanicalReviewService,
  type OperationsService,
  type PlacementService,
  type ProjectSessionService,
  type QualityGateService,
  type RevisionDiffService,
  type SchematicService,
  type SystemArchitectureService,
  type WorkspaceService,
  type EditTransactionService,
  type KicadIpcQueryService,
  type LifecycleReadinessService,
} from '@pcb/core';
import { printJson } from '../presenters/json-presenter.js';

export function createProgram(
  service: PcbService,
  workspaceService: WorkspaceService,
  knowledgeService: KnowledgeService,
  bundleService: BundleService,
  requirementsPolicyService: RequirementsPolicyService,
  systemArchitectureService: SystemArchitectureService,
  libraryValidationService: LibraryValidationService,
  componentGovernanceService: ComponentGovernanceService,
  schematicDeveloperService: SchematicDeveloperService,
  schematicKnowledgeService: SchematicKnowledgeService,
  schematicSymbolResolutionService: SchematicSymbolResolutionService,
  schematicIntentService: SchematicIntentService,
  schematicResolverService: SchematicResolverService,
  schematicPatternService: SchematicPatternService,
  schematicQaService: SchematicQaService,
  schematicWriteService: SchematicWriteService,
  generatedSchematicValidationService: GeneratedSchematicValidationService,
  guardedEditService: GuardedEditService,
  schematicService: SchematicService,
  engineeringErcService: EngineeringErcService,
  componentSelectionService: ComponentSelectionService,
  boardService: BoardService,
  routingRuleService: RoutingRuleService,
  securityHardeningService: SecurityHardeningService,
  manufacturingDrcService: ManufacturingDrcService,
  boardAnalysisService: BoardAnalysisService,
  manufacturingExportService: ManufacturingExportService,
  manufacturingJobsetService: ManufacturingJobsetService,
  mechanicalReviewService: MechanicalReviewService,
  operationsService: OperationsService,
  placementService: PlacementService,
  projectSessionService: ProjectSessionService,
  qualityGateService: QualityGateService,
  revisionDiffService: RevisionDiffService,
  editTransactionService: EditTransactionService,
  kicadIpcQueryService: KicadIpcQueryService,
  lifecycleReadinessService: LifecycleReadinessService,
): Command {
  const program = new Command()
    .name('pcb')
    .description('Professional KiCad automation CLI')
    .version(productVersion);
  program
    .command('doctor')
    .description('Verify the local PCB automation environment')
    .action(async () => {
      const report = await service.discoverCapabilities();
      printJson(report);
      if (report.status === 'unavailable' || report.status === 'incompatible') process.exitCode = 4;
    });
  program
    .command('inspect')
    .description('Inspect a KiCad project')
    .argument('<path>')
    .action(async (path: string) => printJson(await service.inspectProject(path)));
  const revision = program
    .command('revision')
    .description('Compare design revisions and inspect guarded editing audit metadata');
  revision
    .command('diff')
    .description('Compare two schematic or board revisions semantically')
    .argument('<before>')
    .argument('<after>')
    .requiredOption('--kind <kind>', 'schematic or board')
    .option('--actor <actor>', 'actor recorded in the audit event')
    .option('--correlation-id <id>', 'stable correlation ID for release lineage')
    .option('--idempotency-key <key>', 'stable idempotency key for retries')
    .action(
      async (
        beforePath: string,
        afterPath: string,
        options: {
          kind: string;
          actor?: string;
          correlationId?: string;
          idempotencyKey?: string;
        },
      ) => {
        if (options.kind !== 'schematic' && options.kind !== 'board')
          throw new PcbError('INVALID_REQUEST', '--kind must be schematic or board.');
        printJson(
          await revisionDiffService.diff({
            kind: options.kind,
            beforePath,
            afterPath,
            ...(options.actor ? { actor: options.actor } : {}),
            ...(options.correlationId ? { correlationId: options.correlationId } : {}),
            ...(options.idempotencyKey ? { idempotencyKey: options.idempotencyKey } : {}),
          }),
        );
      },
    );
  const edit = program
    .command('edit')
    .description('Preview, approve, apply, validate, and recover guarded KiCad edits');
  edit
    .command('ipc-discover')
    .description('Discover configured KiCad IPC instances without leaking tokens')
    .option('--instance-id <id>', 'explicit KiCad IPC instance ID')
    .option('--project <path>', 'project path to match during discovery')
    .option('--token <token>', 'authentication token; output includes only a fingerprint')
    .action(async (options: { instanceId?: string; project?: string; token?: string }) =>
      printJson(
        await guardedEditService.discover({
          ...(options.instanceId ? { instanceId: options.instanceId } : {}),
          ...(options.project ? { projectPath: options.project } : {}),
          ...(options.token ? { token: options.token } : {}),
        }),
      ),
    );
  edit
    .command('preview')
    .description('Preview a guarded edit transaction without mutating the workspace')
    .argument('<request>')
    .action(async (request: string) => printJson(await guardedEditService.preview(request)));
  edit
    .command('apply')
    .description('Apply an explicitly approved guarded edit transaction and roll back on failure')
    .argument('<request>')
    .action(async (request: string) => {
      const report = await guardedEditService.apply(request);
      printJson(report);
      if (!report.validationPassed || report.rolledBack) process.exitCode = 5;
    });
  const check = program.command('check').description('Run electrical or design-rule validation');
  check
    .command('erc')
    .argument('<schematic>')
    .option('--fail-on <level>', 'error, warning, or never', 'error')
    .action(async (path: string, options: { failOn: string }) => {
      const report = await service.runErc(path, failurePolicy(options.failOn));
      printJson(report);
      if (!report.passed) process.exitCode = 5;
    });
  check
    .command('drc')
    .argument('<board>')
    .option('--fail-on <level>', 'error, warning, or never', 'error')
    .action(async (path: string, options: { failOn: string }) => {
      const report = await service.runDrc(path, failurePolicy(options.failOn));
      printJson(report);
      if (!report.passed) process.exitCode = 5;
    });
  check
    .command('engineering-erc')
    .argument('<schematic>')
    .option('--policy <path>', 'optional engineering ERC policy JSON/YAML')
    .action(async (path: string, options: { policy?: string }) => {
      const report = await engineeringErcService.run(path, options.policy);
      printJson(report);
      if (!report.passed) process.exitCode = 5;
    });
  check
    .command('manufacturing-drc')
    .description('Run profile-driven fabrication and assembly checks')
    .argument('<board>')
    .requiredOption('--profile <path>', 'manufacturing DRC profile JSON/YAML')
    .action(async (boardPath: string, options: { profile: string }) => {
      const report = await manufacturingDrcService.run(boardPath, options.profile);
      printJson(report);
      if (!report.passed) process.exitCode = 5;
    });
  const workspace = program.command('workspace').description('Inspect workspace path policy');
  workspace
    .command('check')
    .argument('<path>')
    .requiredOption('--access <access>', 'read or write')
    .action(async (path: string, options: { access: string }) => {
      if (options.access !== 'read' && options.access !== 'write')
        throw new PcbError('INVALID_REQUEST', '--access must be read or write.');
      const report = await workspaceService.check(path, options.access);
      printJson(report);
      if (!report.allowed) process.exitCode = 3;
    });
  const knowledge = program
    .command('knowledge')
    .description('Manage governed engineering knowledge');
  knowledge
    .command('ingest')
    .description('Ingest a source into the content-addressed knowledge store')
    .argument('<path>')
    .requiredOption('--kind <kind>')
    .requiredOption('--title <title>')
    .requiredOption('--source-version <version>')
    .requiredOption('--license <license>')
    .requiredOption('--access <access>')
    .option('--lifecycle <lifecycle>', 'draft, approved, deprecated, or revoked', 'draft')
    .action(async (path: string, options: Record<string, string>) =>
      printJson(
        await knowledgeService.ingest({
          schemaVersion: '1.0',
          path,
          kind: options['kind'],
          title: options['title'],
          version: options['sourceVersion'],
          license: options['license'],
          access: options['access'],
          lifecycle: options['lifecycle'],
        }),
      ),
    );
  knowledge
    .command('list')
    .description('Return the versioned source and decision catalog')
    .action(async () => printJson(await knowledgeService.catalog()));
  knowledge
    .command('record-decision')
    .description('Record a traceable decision from a JSON object')
    .requiredOption('--input <json>', 'decision JSON matching the v1 contract')
    .action(async (options: { input: string }) => {
      let input: unknown;
      try {
        input = JSON.parse(options.input);
      } catch (error) {
        throw new PcbError('INVALID_REQUEST', 'Decision input must be valid JSON.', undefined, {
          cause: error,
        });
      }
      printJson(await knowledgeService.recordDecision(input));
    });
  const bundle = program
    .command('bundle')
    .description('Manage versioned schematic knowledge bundles');
  bundle
    .command('install')
    .description('Install a local knowledge bundle manifest into the workspace registry')
    .argument('<manifest>')
    .action(async (manifest: string) => printJson(await bundleService.install(manifest)));
  bundle
    .command('list')
    .description('List installed knowledge bundles')
    .action(async () => printJson(await bundleService.list()));
  bundle
    .command('inspect')
    .description('Inspect one installed knowledge bundle')
    .argument('<bundle>')
    .action(async (bundleId: string) => printJson(await bundleService.inspect(bundleId)));
  bundle
    .command('inspect-pattern')
    .description('Inspect one citation-backed schematic pattern inside an installed bundle')
    .argument('<bundle>')
    .argument('<pattern>')
    .action(async (bundleId: string, patternId: string) =>
      printJson(await bundleService.inspectPattern(bundleId, patternId)),
    );
  bundle
    .command('sources')
    .description('List governed bundle sources and citation coverage')
    .argument('<bundle>')
    .action(async (bundleId: string) => printJson(await bundleService.sources(bundleId)));
  bundle
    .command('diff')
    .description('Compare two installed bundle versions')
    .argument('<old>')
    .argument('<next>')
    .action(async (oldRef: string, newRef: string) =>
      printJson(await bundleService.diff(oldRef, newRef)),
    );
  bundle
    .command('update')
    .description('Preview or approve a local bundle manifest update')
    .argument('<manifest>')
    .option('--approve', 'install the update after producing the diff report')
    .action(async (manifest: string, options: { approve?: boolean }) =>
      printJson(await bundleService.update(manifest, !!options.approve)),
    );
  bundle
    .command('impact')
    .description('Analyze which project/intents are affected by an installed bundle')
    .argument('<bundle>')
    .option('--project <path>', 'SchematicIntent, bundle lockfile, or project manifest')
    .action(async (bundleId: string, options: { project?: string }) =>
      printJson(await bundleService.impact(bundleId, options.project)),
    );
  bundle
    .command('lock')
    .description('Write a reproducible bundle lockfile for installed bundles')
    .action(async () => printJson(await bundleService.lock()));
  const kb = program.command('kb').description('Build and query schematic symbol knowledge');
  kb.command('ingest-symbols')
    .description('Ingest KiCad symbol libraries into the schematic knowledge base')
    .argument('<paths...>')
    .action(async (paths: string[]) =>
      printJson(await schematicKnowledgeService.ingestSymbols(paths)),
    );
  kb.command('ingest-footprints')
    .description('Ingest KiCad footprints into the schematic knowledge base')
    .argument('<paths...>')
    .action(async (paths: string[]) =>
      printJson(await schematicKnowledgeService.ingestFootprints(paths)),
    );
  kb.command('catalog')
    .description('Return the schematic symbol and footprint catalog')
    .action(async () => printJson(await schematicKnowledgeService.catalog()));
  kb.command('search-symbol')
    .description('Search ingested symbols by name, alias, property, or pin')
    .argument('<query>')
    .action(async (query: string) =>
      printJson(await schematicKnowledgeService.searchSymbol(query)),
    );
  kb.command('inspect-symbol')
    .description('Return one ingested symbol by catalog ID or KiCad library ID')
    .argument('<symbol>')
    .action(async (symbol: string) =>
      printJson(await schematicKnowledgeService.inspectSymbol(symbol)),
    );
  kb.command('inspect-intelligence')
    .description('Return governed pin roles, support-circuit requirements, and layout cautions')
    .argument('<symbol>')
    .action(async (symbol: string) =>
      printJson(await schematicKnowledgeService.inspectIntelligence(symbol)),
    );
  kb.command('learn-reference-schematic')
    .description('Learn reusable schematic pattern evidence from a reference KiCad schematic')
    .argument('<schematic>')
    .action(async (schematic: string) =>
      printJson(await schematicKnowledgeService.learnReferencePattern(schematic)),
    );
  kb.command('search-reference-patterns')
    .description('Search learned reference schematic patterns by component, net, domain, or source')
    .argument('<query>')
    .action(async (query: string) =>
      printJson(await schematicKnowledgeService.searchReferencePatterns(query)),
    );
  kb.command('inspect-reference-pattern')
    .description('Return one learned reference schematic pattern by ID')
    .argument('<pattern>')
    .action(async (pattern: string) =>
      printJson(await schematicKnowledgeService.inspectReferencePattern(pattern)),
    );
  program
    .command('requirements')
    .description('Validate normalized PCB design requirements')
    .command('validate')
    .argument('<path>')
    .action(async (path: string) =>
      printJson(await requirementsPolicyService.validateSpecification(path)),
    );
  program
    .command('policy')
    .description('Resolve layered engineering policy profiles')
    .command('resolve')
    .argument('<profiles...>')
    .action(async (profiles: string[]) => {
      const result = await requirementsPolicyService.resolvePolicy(profiles);
      printJson(result);
      if (result.status === 'conflicted') process.exitCode = 5;
    });
  program
    .command('architecture')
    .description('Generate traceable hierarchical system plans')
    .command('plan')
    .argument('<specification>')
    .option('--intent <path>', 'optional architecture intent JSON/YAML')
    .action(async (specification: string, options: { intent?: string }) => {
      const plan = await systemArchitectureService.generate(specification, options.intent);
      printJson(plan);
      if (!plan.schematicApproval.allowed) process.exitCode = 5;
    });
  const library = program.command('library').description('Validate governed KiCad library assets');
  library
    .command('validate')
    .argument('<manifest>')
    .action(async (manifest: string) => {
      const report = await libraryValidationService.validate(manifest);
      printJson(report);
      if (!report.passed) process.exitCode = 5;
    });
  library
    .command('promote')
    .description('Append a governed symbol, footprint, or 3D model promotion event')
    .requiredOption('--input <json>', 'promotion request JSON matching the v1 contract')
    .action(async (options: { input: string }) => {
      let input: unknown;
      try {
        input = JSON.parse(options.input);
      } catch (error) {
        throw new PcbError('INVALID_REQUEST', 'Promotion input must be valid JSON.', undefined, {
          cause: error,
        });
      }
      printJson(await componentGovernanceService.promote(input));
    });
  library
    .command('governance')
    .description('Return the local library promotion registry')
    .action(async () => printJson(await componentGovernanceService.registry()));
  const component = program
    .command('component')
    .description('Inspect approved component records and production eligibility');
  component
    .command('inspect')
    .argument('<path>')
    .action(async (path: string) => printJson(await componentGovernanceService.inspect(path)));
  component
    .command('eligibility')
    .argument('<path>')
    .action(async (path: string) => {
      const report = await componentGovernanceService.eligibility(path);
      printJson(report);
      if (!report.eligible) process.exitCode = 5;
    });
  component
    .command('select')
    .description('Rank component candidates against governed constraints and fresh supply evidence')
    .argument('<request>')
    .action(async (path: string) => printJson(await componentSelectionService.rank(path)));
  const schematic = program
    .command('schematic')
    .description('Inspect KiCad schematic engineering data');
  schematic
    .command('capabilities')
    .description('Return the no-GUI schematic developer command surface for agents')
    .action(() => printJson(schematicDeveloperService.capabilities()));
  schematic
    .command('plan')
    .description('Plan a no-GUI schematic generation workflow for an agent')
    .option('--bundle <bundle>', 'installed bundle ID or bundle@version')
    .option('--pattern <pattern>', 'bundle schematic pattern ID')
    .option('--intent <path>', 'SchematicIntent path used by later steps')
    .option('--out <dir>', 'KiCad schematic output directory used by later steps')
    .option('--schematic <path>', 'generated schematic path used by validation')
    .option('--artifacts <dir>', 'validation artifact directory used by later steps')
    .action(
      async (options: {
        bundle?: string;
        pattern?: string;
        intent?: string;
        out?: string;
        schematic?: string;
        artifacts?: string;
      }) => {
        const bundlePattern =
          options.bundle && options.pattern
            ? await bundleService.inspectPattern(options.bundle, options.pattern)
            : undefined;
        const plan = schematicDeveloperService.plan({
          ...(bundlePattern ? { bundlePattern } : {}),
          ...(options.bundle ? { bundleRef: options.bundle } : {}),
          ...(options.pattern ? { patternId: options.pattern } : {}),
          ...(options.intent ? { intentPath: options.intent } : {}),
          ...(options.out ? { outputDirectory: options.out } : {}),
          ...(options.schematic ? { schematicPath: options.schematic } : {}),
          ...(options.artifacts ? { artifactsDirectory: options.artifacts } : {}),
        });
        printJson(plan);
        if (!plan.ready) process.exitCode = 5;
      },
    );
  schematic
    .command('inspect')
    .argument('<path>')
    .action(async (path: string) => printJson(await schematicService.inspect(path)));
  schematic
    .command('netlist')
    .argument('<path>')
    .action(async (path: string) => printJson(await schematicService.netlist(path)));
  schematic
    .command('summary')
    .argument('<path>')
    .action(async (path: string) => printJson(await schematicService.summary(path)));
  schematic
    .command('hierarchy')
    .description('Report hierarchical sheet tree, page order, and cross-sheet labels')
    .argument('<path>')
    .action(async (path: string) => {
      const report = await schematicService.hierarchy(path);
      printJson(report);
      if (!report.valid) process.exitCode = 5;
    });
  schematic
    .command('resolve')
    .description('Resolve user connection intent against the schematic knowledge base')
    .argument('<expression>')
    .action(async (expression: string) => {
      const result = await schematicResolverService.resolve(expression);
      printJson(result);
      if (result.status !== 'resolved') process.exitCode = 5;
    });
  schematic
    .command('resolve-symbols')
    .description('Resolve SchematicIntent component symbols against the KiCad knowledge catalog')
    .argument('<intent>')
    .action(async (intent: string) => {
      const report = await schematicSymbolResolutionService.resolveIntent(intent);
      printJson(report);
      if (!report.valid) process.exitCode = 5;
    });
  const schematicQa = schematic
    .command('qa')
    .description('Analyze SchematicIntent pin connections and propose guarded fixes');
  schematicQa
    .command('analyze')
    .description('Analyze pin-role connectivity before KiCad schematic generation')
    .argument('<intent>')
    .option('--bundle <bundle>', 'installed bundle ID or bundle@version')
    .option('--pattern <pattern>', 'bundle schematic pattern ID')
    .action(async (intent: string, options: { bundle?: string; pattern?: string }) => {
      const report = await schematicQaService.analyze(intent, qaOptions(options));
      printJson(report);
      if (report.status === 'blocked') process.exitCode = 5;
    });
  schematicQa
    .command('propose')
    .description('Create approval-required connection repair proposals from schematic QA findings')
    .argument('<intent>')
    .option('--bundle <bundle>', 'installed bundle ID or bundle@version')
    .option('--pattern <pattern>', 'bundle schematic pattern ID')
    .action(async (intent: string, options: { bundle?: string; pattern?: string }) => {
      const report = await schematicQaService.propose(intent, qaOptions(options));
      printJson(report);
      if (report.status === 'blocked') process.exitCode = 5;
    });
  const schematicQaRepair = schematicQa
    .command('repair')
    .description('Preview and apply explicitly approved schematic intent repairs');
  schematicQaRepair
    .command('preview')
    .description('Build a deterministic repair plan without writing files')
    .argument('<intent>')
    .requiredOption('--output <path>', 'new .json intent artifact path')
    .requiredOption('--proposals <ids>', 'comma-separated proposal IDs from schematic qa propose')
    .option('--bundle <bundle>', 'installed bundle ID or bundle@version')
    .option('--pattern <pattern>', 'bundle schematic pattern ID')
    .action(
      async (
        intent: string,
        options: {
          output: string;
          proposals: string;
          bundle?: string;
          pattern?: string;
        },
      ) => {
        const report = await schematicQaService.previewRepairs(intent, qaRepairOptions(options));
        printJson(report);
        if (report.status === 'blocked') process.exitCode = 5;
      },
    );
  schematicQaRepair
    .command('apply')
    .description('Write a repaired intent after exact plan-hash approval')
    .argument('<intent>')
    .requiredOption('--output <path>', 'new .json intent artifact path')
    .requiredOption('--proposals <ids>', 'comma-separated proposal IDs from schematic qa propose')
    .requiredOption('--approve <plan-hash>', 'exact planHash returned by repair preview')
    .requiredOption('--approved-by <actor>', 'human or system approving the exact plan')
    .option('--bundle <bundle>', 'installed bundle ID or bundle@version')
    .option('--pattern <pattern>', 'bundle schematic pattern ID')
    .action(
      async (
        intent: string,
        options: {
          output: string;
          proposals: string;
          approve: string;
          approvedBy: string;
          bundle?: string;
          pattern?: string;
        },
      ) => {
        printJson(
          await schematicQaService.applyRepairs(intent, qaRepairOptions(options), {
            planHash: options.approve,
            approvedBy: options.approvedBy,
          }),
        );
      },
    );
  const schematicPatterns = schematic
    .command('patterns')
    .description('Discover reusable schematic support-circuit patterns');
  schematicPatterns.command('list').action(() => printJson(schematicPatternService.list()));
  schematicPatterns
    .command('explain')
    .argument('<pattern>')
    .action((pattern: string) => printJson(schematicPatternService.explain(pattern)));
  schematic
    .command('draft')
    .description('Draft schematic intent from a reusable support-circuit pattern')
    .requiredOption('--pattern <pattern>', 'pattern ID such as pull-up')
    .requiredOption('--target <target>', 'target endpoint such as MCU.EN')
    .option('--rail <rail>', 'rail net such as 3V3')
    .option('--value <value>', 'component value such as 10k')
    .option('--vin <value>', 'buck regulator minimum input voltage such as 24V')
    .option('--vin-max <value>', 'buck regulator maximum input voltage such as 36V')
    .option('--vout <value>', 'buck regulator output voltage such as 5V')
    .option('--iout <value>', 'buck regulator output current such as 2A')
    .option('--frequency <value>', 'buck regulator switching frequency such as 1MHz')
    .option('--ripple-current <value>', 'buck inductor ripple current ratio such as 30%')
    .option('--ripple-voltage <value>', 'buck output ripple target such as 50mV')
    .option('--feedback-reference <value>', 'buck feedback reference voltage such as 0.8V')
    .action(
      async (options: {
        pattern: string;
        target: string;
        rail?: string;
        value?: string;
        vin?: string;
        vinMax?: string;
        vout?: string;
        iout?: string;
        frequency?: string;
        rippleCurrent?: string;
        rippleVoltage?: string;
        feedbackReference?: string;
      }) => printJson(await schematicPatternService.draft(options)),
    );
  schematic
    .command('preview-kicad')
    .description('Preview deterministic KiCad schematic generation without writing files')
    .argument('<intent>')
    .option('--production', 'require production-grade catalog-backed symbol geometry')
    .action(async (intent: string, options: { production?: boolean }) => {
      const preview = await schematicWriteService.previewKicad(intent, {
        production: Boolean(options.production),
      });
      printJson(preview);
      if (!preview.valid) process.exitCode = 5;
    });
  schematic
    .command('write-kicad')
    .description('Write deterministic KiCad schematic files from valid schematic intent')
    .argument('<intent>')
    .requiredOption('--out <dir>', 'workspace output directory')
    .option('--production', 'require production-grade catalog-backed symbol geometry')
    .action(async (intent: string, options: { out: string; production?: boolean }) =>
      printJson(
        await schematicWriteService.writeKicad(intent, options.out, {
          production: Boolean(options.production),
        }),
      ),
    );
  schematic
    .command('validate-generated')
    .description(
      'Validate generated KiCad schematic files against SchematicIntent, netlist, ERC, PCB readiness, and visual QA',
    )
    .argument('<intent>')
    .argument('<schematic>')
    .requiredOption('--artifacts <dir>', 'workspace artifact directory')
    .action(async (intent: string, schematicPath: string, options: { artifacts: string }) => {
      const manifest = await generatedSchematicValidationService.validate(
        intent,
        schematicPath,
        options.artifacts,
      );
      printJson(manifest);
      if (!manifest.valid) process.exitCode = 5;
    });
  schematic
    .command('pcb-readiness')
    .description('Validate BOM, footprint, and netlist readiness before PCB handoff')
    .argument('<intent>')
    .argument('<schematic>')
    .requiredOption('--artifacts <dir>', 'workspace artifact directory')
    .action(async (intent: string, schematicPath: string, options: { artifacts: string }) => {
      const manifest = await generatedSchematicValidationService.validate(
        intent,
        schematicPath,
        options.artifacts,
      );
      printJson(manifest.pcbReadiness);
      if (!manifest.pcbReadiness.passed) process.exitCode = 5;
    });
  schematic
    .command('artifacts')
    .description(
      'Read a generated schematic validation manifest with review and visual QA artifacts',
    )
    .argument('<manifest>')
    .action(async (manifest: string) =>
      printJson(await generatedSchematicValidationService.readManifest(manifest)),
    );
  const schematicIntent = schematic
    .command('intent')
    .description('Validate write-side schematic intent before KiCad generation');
  schematicIntent
    .command('validate')
    .argument('<path>')
    .action(async (path: string) => {
      const report = await schematicIntentService.validate(path);
      printJson(report);
      if (!report.valid) process.exitCode = 5;
    });
  const board = program
    .command('board')
    .description('Inspect KiCad PCB geometry and fabrication intent');
  board
    .command('inspect')
    .argument('<path>')
    .action(async (path: string) => printJson(await boardService.inspect(path)));
  board
    .command('mechanical')
    .argument('<path>')
    .option('--requirements <path>', 'optional enclosure/mechanical requirements JSON/YAML')
    .action(async (path: string, options: { requirements?: string }) => {
      const report = await boardService.mechanical(path, options.requirements);
      printJson(report);
      if (!report.validOutline || report.findings.some((finding) => finding.severity === 'error'))
        process.exitCode = 5;
    });
  board
    .command('stackup')
    .argument('<path>')
    .option('--intent <path>', 'optional controlled-impedance intent JSON/YAML')
    .option('--profile <path>', 'optional fabricator capability profile JSON/YAML')
    .action(async (path: string, options: { intent?: string; profile?: string }) => {
      const report = await boardService.stackup(path, options.intent, options.profile);
      printJson(report);
      if (!report.valid) process.exitCode = 5;
    });
  board
    .command('rules')
    .description('Synthesize deterministic KiCad routing rules from governed constraints')
    .argument('<board>')
    .argument('<constraints>')
    .action(async (boardPath: string, constraintsPath: string) => {
      const report = await routingRuleService.synthesize(boardPath, constraintsPath);
      printJson(report);
      if (!report.valid) process.exitCode = 5;
    });
  board
    .command('analyze')
    .description('Analyze routing, power, thermal, EMC, planes, and return paths')
    .argument('<board>')
    .requiredOption('--profile <path>', 'board analysis profile JSON/YAML')
    .action(async (boardPath: string, options: { profile: string }) => {
      const report = await boardAnalysisService.analyze(boardPath, options.profile);
      printJson(report);
      if (!report.passed) process.exitCode = 5;
    });
  const placement = board
    .command('placement')
    .description('Analyze placement quality and create guarded semantic proposals');
  placement
    .command('analyze')
    .argument('<board>')
    .requiredOption('--profile <path>', 'versioned placement profile JSON/YAML')
    .action(async (boardPath: string, options: { profile: string }) => {
      const report = await placementService.analyze(boardPath, options.profile);
      printJson(report);
      if (!report.passed) process.exitCode = 5;
    });
  placement
    .command('propose')
    .argument('<board>')
    .requiredOption('--profile <path>', 'versioned placement profile JSON/YAML')
    .action(async (boardPath: string, options: { profile: string }) => {
      const proposal = await placementService.propose(boardPath, options.profile);
      printJson(proposal);
      if (!proposal.readyForApproval) process.exitCode = 5;
    });
  const manufacturing = program
    .command('manufacturing')
    .description('Create verified, source-traceable manufacturing artifacts');
  manufacturing
    .command('export')
    .argument('<board>')
    .requiredOption('--policy <path>', 'manufacturing export policy JSON/YAML')
    .requiredOption('--output <path>', 'approved artifact output directory')
    .option('--schematic <path>', 'schematic source for required documentation')
    .action(
      async (
        boardPath: string,
        options: { policy: string; output: string; schematic?: string },
      ) => {
        const report = await manufacturingExportService.export(
          boardPath,
          options.policy,
          options.output,
          options.schematic,
        );
        printJson(report);
        if (!report.passed) process.exitCode = 5;
      },
    );
  manufacturing
    .command('plan-jobset')
    .description('Validate and preview a deterministic manufacturing jobset')
    .argument('<jobset>')
    .action(async (jobset: string) => printJson(await manufacturingJobsetService.plan(jobset)));
  manufacturing
    .command('run-jobset')
    .description('Execute a validated manufacturing jobset and retain partial failures')
    .argument('<jobset>')
    .action(async (jobset: string) => {
      const report = await manufacturingJobsetService.run(jobset);
      printJson(report);
      if (!report.passed) process.exitCode = 5;
    });
  manufacturing
    .command('bundle-release')
    .description('Create a signed, hash-verified manufacturing release bundle')
    .argument('<jobset>')
    .option('--output <path>', 'release output directory overriding the jobset release block')
    .action(async (jobset: string, options: { output?: string }) => {
      const release = await manufacturingJobsetService.bundle(jobset, options.output);
      printJson(release);
      if (!release.released) process.exitCode = 5;
    });
  const mechanical = program
    .command('mechanical')
    .description('Create deterministic 3D review artifacts and validate mechanical fit');
  mechanical
    .command('review')
    .argument('<board>')
    .requiredOption('--profile <path>', 'versioned mechanical review profile JSON/YAML')
    .requiredOption('--output <path>', 'approved artifact output directory')
    .action(async (boardPath: string, options: { profile: string; output: string }) => {
      const report = await mechanicalReviewService.review(
        boardPath,
        options.profile,
        options.output,
      );
      printJson(report);
      if (!report.passed) process.exitCode = 5;
    });
  const mcp = program.command('mcp').description('Inspect the governed MCP capability surface');
  mcp
    .command('surface')
    .description('Return tool effects, output bounds, transport policy, and resource template')
    .action(() => printJson(projectSessionService.surface()));
  mcp
    .command('session')
    .description('Validate a project resource session')
    .command('inspect')
    .argument('<manifest>')
    .action(async (manifest: string) => printJson(await projectSessionService.open(manifest)));
  const quality = program
    .command('quality')
    .description('Run deterministic fixture, reference, and performance gates');
  quality
    .command('fixture-matrix')
    .argument('<manifest>')
    .action(async (manifest: string) => {
      const report = await qualityGateService.fixtureMatrix(manifest);
      printJson(report);
      if (!report.passed) process.exitCode = 5;
    });
  quality
    .command('reference-design')
    .argument('<manifest>')
    .action(async (manifest: string) => {
      const report = await qualityGateService.referenceDesign(manifest);
      printJson(report);
      if (!report.passed) process.exitCode = 5;
    });
  quality
    .command('performance-budgets')
    .argument('<manifest>')
    .action(async (manifest: string) => {
      const report = await qualityGateService.performanceBudgets(manifest);
      printJson(report);
      if (!report.passed) process.exitCode = 5;
    });
  const lifecycle = program
    .command('lifecycle')
    .description('Validate end-to-end CLI, MCP, evidence, and release readiness');
  lifecycle
    .command('readiness')
    .argument('<manifest>')
    .action(async (manifest: string) => {
      const report = await lifecycleReadinessService.validate(manifest);
      printJson(report);
      if (!report.passed) process.exitCode = 5;
    });
  const ops = program
    .command('ops')
    .description('Run redacted diagnostics and distribution release readiness checks');
  ops
    .command('diagnostics')
    .description('Return protocol-clean diagnostics with secret and path redaction')
    .option('--correlation-id <id>', 'correlation ID for logs and traces')
    .option('--env <keys>', 'comma-separated environment keys to report in redacted form')
    .action(async (options: { correlationId?: string; env?: string }) =>
      printJson(
        await operationsService.diagnostics({
          ...(options.correlationId ? { correlationId: options.correlationId } : {}),
          ...(options.env
            ? {
                environmentKeys: options.env
                  .split(',')
                  .map((item) => item.trim())
                  .filter(Boolean),
              }
            : {}),
        }),
      ),
    );
  ops
    .command('release-plan')
    .description('Validate reproducible package, SBOM, provenance, smoke, and rollback evidence')
    .argument('<manifest>')
    .action(async (manifest: string) => {
      const report = await operationsService.releasePlan(manifest);
      printJson(report);
      if (!report.passed) process.exitCode = 5;
    });
  const security = program
    .command('security')
    .description('Validate threat models, container hardening, and release gates');
  security
    .command('harden')
    .description('Validate the reviewed security hardening manifest')
    .argument('<manifest>')
    .action(async (manifest: string) => {
      const report = await securityHardeningService.validate(manifest);
      printJson(report);
      if (!report.passed) process.exitCode = 5;
    });
  const transaction = program
    .command('transaction')
    .description('Preview, approve, and recover guarded workspace edits');
  transaction
    .command('preview')
    .argument('<specification>')
    .action(async (specification: string) =>
      printJson(await editTransactionService.preview(specification)),
    );
  transaction
    .command('apply')
    .argument('<specification>')
    .requiredOption('--approve <plan-hash>', 'exact planHash returned by preview')
    .requiredOption('--approved-by <actor>', 'human or system approving the exact plan')
    .action(async (specification: string, options: { approve: string; approvedBy: string }) => {
      const report = await editTransactionService.apply(specification, {
        planHash: options.approve,
        approvedBy: options.approvedBy,
      });
      printJson(report);
      if (report.status === 'rolled-back') process.exitCode = 5;
    });
  transaction
    .command('recover')
    .argument('<transaction-id>')
    .action(async (transactionId: string) =>
      printJson(await editTransactionService.recover(transactionId)),
    );
  const ipc = program.command('ipc').description('Use the authenticated KiCad IPC bridge');
  ipc
    .command('discover')
    .option('--instance <id>', 'explicit instance selection')
    .action(async (options: { instance?: string }) =>
      printJson(await kicadIpcQueryService.discover(options.instance)),
    );
  ipc
    .command('execute')
    .argument('<operation>', 'get-version or get-open-documents')
    .option('--instance <id>', 'explicit instance selection')
    .option('--timeout <milliseconds>', 'bounded request timeout', '5000')
    .option('--retries <count>', 'busy-response retry count', '2')
    .action(
      async (operation: string, options: { instance?: string; timeout: string; retries: string }) =>
        printJson(
          await kicadIpcQueryService.execute(operation, {
            ...(options.instance ? { instanceId: options.instance } : {}),
            timeoutMs: numericOption(options.timeout, '--timeout'),
            retries: numericOption(options.retries, '--retries'),
          }),
        ),
    );
  return program;
}

function numericOption(value: string, name: string): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed))
    throw new PcbError('INVALID_REQUEST', `${name} must be an integer.`);
  return parsed;
}

function qaOptions(options: { bundle?: string; pattern?: string }): SchematicQaOptions {
  return {
    ...(options.bundle ? { bundleRef: options.bundle } : {}),
    ...(options.pattern ? { patternId: options.pattern } : {}),
  };
}

function qaRepairOptions(options: {
  output: string;
  proposals: string;
  bundle?: string;
  pattern?: string;
}): SchematicQaRepairOptions {
  const proposalIds = options.proposals
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  if (proposalIds.length === 0)
    throw new PcbError('INVALID_REQUEST', '--proposals must contain at least one proposal ID.');
  return {
    ...qaOptions(options),
    outputPath: options.output,
    proposalIds,
  };
}

function failurePolicy(value: string): 'error' | 'warning' | 'never' {
  if (value === 'error' || value === 'warning' || value === 'never') return value;
  throw new PcbError('INVALID_REQUEST', '--fail-on must be error, warning, or never.');
}
