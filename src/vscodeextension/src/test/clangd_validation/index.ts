import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import {execFileSync} from 'child_process';
import * as vscode from 'vscode';
import type * as Outline from '../../outlineproviderAPI/SymbolDefinition';
import type {DefinitionOutlineResult, DefinitionTarget} from '../../outlineproviderAPI/outlineprovider';
import {sleep} from '../suite/utils';

interface Configuration {
  revision: string;
  source: string;
  build: string;
  configuredTranslationUnits: number;
  configuredDatabase: string;
  note: string;
  fixtures: string;
}

interface Counts {
  files: number;
  structuredFiles: number;
  rawFiles: number;
  symbols: number;
  rawUtf16: number;
  sourceUtf16: number;
  sourceLossUtf16: number;
  duplicateUtf16: number;
  renderContractFailures: number;
  extractionFailures: number;
}

const failures: string[] = [];
const limitations: string[] = [];
const probes: Array<{name: string; result: string}> = [];
const isSymbol = (part: Outline.OutlineRange): part is Outline.Symbol => part.CLASS_TYPE === 'Symbol';
const fullRange = (document: vscode.TextDocument) => new vscode.Range(document.positionAt(0), document.positionAt(document.getText().length));

async function extract(document: vscode.TextDocument): Promise<Outline.File> {
  const file = await vscode.commands.executeCommand<Outline.File>('vp.executeDocumentDefinitionProvider', document);
  assert.ok(file, 'registered extension extraction returns an outline');
  return file!;
}

async function open(file: string, preview = true): Promise<vscode.TextDocument> {
  const document = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
  await vscode.window.showTextDocument(document, {preview, preserveFocus: true});
  return document;
}

async function providerSymbols(document: vscode.TextDocument): Promise<vscode.DocumentSymbol[]> {
  const result = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>('vscode.executeDocumentSymbolProvider', document.uri);
  const symbols = result ?? [];
  assert.ok(symbols.every(symbol => symbol.range instanceof vscode.Range && Array.isArray(symbol.children)),
    'sole clangd provider must return hierarchical DocumentSymbols');
  return symbols;
}

function flatten(symbols: readonly vscode.DocumentSymbol[]): vscode.DocumentSymbol[] {
  const result: vscode.DocumentSymbol[] = [];
  const visit = (children: readonly vscode.DocumentSymbol[]) => {
    for (const child of children) { result.push(child); visit(child.children); }
  };
  visit(symbols);
  return result;
}

function rangeText(document: vscode.TextDocument, text: string, within?: string): vscode.Position {
  const source = document.getText();
  const start = within === undefined ? 0 : source.indexOf(within);
  assert.ok(start >= 0, 'source contains enclosing marker ' + within);
  const offset = source.indexOf(text, start);
  assert.ok(offset >= 0, 'source contains marker ' + text);
  return document.positionAt(offset);
}

function validateRange(document: vscode.TextDocument, range: vscode.Range): void {
  assert.ok(range.start.isBeforeOrEqual(range.end), 'range is ordered');
  for (const position of [range.start, range.end]) {
    assert.ok(document.positionAt(document.offsetAt(position)).isEqual(position), 'UTF-16 position round-trips');
  }
}

// The C-family heading is a label and intentionally repeats the selection in the
// full source body. Source coverage counts body partitions, not that extra label.
function validateTree(document: vscode.TextDocument, root: Outline.OutlineRange, counts: Counts): void {
  const visit = (owner: Outline.OutlineRange, range: vscode.Range): void => {
    validateRange(document, range);
    let cursor = document.offsetAt(range.start);
    const end = document.offsetAt(range.end);
    let covered = 0;
    for (const part of owner.parts) {
      assert.strictEqual(part.uri, document.uri.toString());
      const displayed = isSymbol(part) ? part.totalRange : part.displayTextRange;
      assert.ok(displayed, 'each source partition has a range');
      validateRange(document, displayed!);
      const start = document.offsetAt(displayed!.start);
      const stop = document.offsetAt(displayed!.end);
      assert.ok(range.contains(displayed!), 'child source stays inside its owner');
      if (start > cursor) { counts.sourceLossUtf16 += start - cursor; }
      if (start < cursor) { counts.duplicateUtf16 += cursor - start; }
      assert.strictEqual(start, cursor, 'source partitions are contiguous and disjoint');
      covered += stop - start;
      cursor = stop;
      if (isSymbol(part)) {
        ++counts.symbols;
        assert.ok(part.displayTextRange && displayed!.contains(part.displayTextRange), 'heading selection is source-backed');
        validateRange(document, part.displayTextRange!);
        visit(part, displayed!);
      } else {
        counts.rawUtf16 += stop - start;
      }
    }
    if (cursor < end) { counts.sourceLossUtf16 += end - cursor; }
    if (cursor > end) { counts.duplicateUtf16 += cursor - end; }
    assert.strictEqual(cursor, end, 'source partitions reach the exact end');
    assert.strictEqual(covered, end - document.offsetAt(range.start), 'source is displayed exactly once');
  };
  visit(root, isSymbol(root) ? root.totalRange! : fullRange(document));
}

function emptyCounts(): Counts {
  return {files: 0, structuredFiles: 0, rawFiles: 0, symbols: 0, rawUtf16: 0, sourceUtf16: 0,
    sourceLossUtf16: 0, duplicateUtf16: 0, renderContractFailures: 0, extractionFailures: 0};
}

async function semanticTargets(document: vscode.TextDocument, position: vscode.Position): Promise<DefinitionTarget[]> {
  const result = await vscode.commands.executeCommand<vscode.Location | Array<vscode.Location | vscode.LocationLink>>(
    'vscode.executeDefinitionProvider', document.uri, position);
  const entries = result == null ? [] : Array.isArray(result) ? result : [result];
  return entries.map(entry => 'targetUri' in entry
    ? {uri: entry.targetUri, range: entry.targetRange, selectionRange: entry.targetSelectionRange ?? entry.targetRange}
    : {uri: entry.uri, range: entry.range, selectionRange: entry.range});
}

function targetKey(target: DefinitionTarget): string {
  return JSON.stringify([target.uri.toString(), target.selectionRange.start.line, target.selectionRange.start.character,
    target.selectionRange.end.line, target.selectionRange.end.character]);
}

async function navigate(document: vscode.TextDocument, position: vscode.Position,
                        expected?: {file?: string; token: string}): Promise<DefinitionOutlineResult> {
  const targets = await semanticTargets(document, position);
  assert.ok(targets.length, 'real clangd F12 resolves an active occurrence');
  const selected = expected?.file
    ? targets.find(target => fs.realpathSync(target.uri.fsPath) === fs.realpathSync(expected.file!)) : targets[0];
  assert.ok(selected, 'real clangd selected the expected target file: ' + JSON.stringify(targets.map(target => target.uri.fsPath)));
  const targetDocument = await vscode.workspace.openTextDocument(selected!.uri);
  const targetWord = targetDocument.getWordRangeAtPosition(selected!.selectionRange.start);
  if (expected) {
    assert.ok(targetWord, 'target begins at an identifier');
    assert.strictEqual(targetDocument.getText(targetWord), expected.token, 'F12 target is the exact requested identifier');
  }
  const opened = await vscode.commands.executeCommand<DefinitionOutlineResult>('vp.executeDefinitionProvider',
    document.uri, position, async (choices: readonly DefinitionTarget[]) => {
      const exact = choices.find(choice => targetKey(choice) === targetKey(selected!));
      assert.ok(exact, 'extension chooser retains the real F12 coordinates');
      return exact;
    });
  assert.ok(opened && opened.length === 1, 'one confirmed target opens one outline');
  const actual = opened![0];
  assert.strictEqual(actual.uri, selected!.uri.toString(), 'extension/F12 URI parity');
  assert.strictEqual(actual.language, targetDocument.languageId);
  const reference = actual.sourceReference?.symbol;
  const exactPosition = (actual as Outline.Symbol).definitionPosition;
  const referenceStart = reference && new vscode.Position(reference.selection[0].line, reference.selection[0].character);
  const fileRoot = actual.CLASS_TYPE === 'File' && selected!.selectionRange.isEmpty
    && selected!.selectionRange.start.isEqual(new vscode.Position(0, 0));
  assert.ok(fileRoot || exactPosition?.isEqual(selected!.selectionRange.start) || referenceStart?.isEqual(selected!.selectionRange.start),
    'Show in code retains the exact semantic target, never an enclosing parent');
  validateTree(targetDocument, actual, emptyCounts());
  return opened!;
}

async function probe(name: string, action: () => Promise<string>): Promise<void> {
  try { probes.push({name, result: await action()}); }
  catch (error) {
    const message = name + ': ' + (error instanceof Error ? error.message : String(error));
    failures.push(message);
    console.error('CLANGD_VALIDATION_FAILURE ' + message);
  }
}

async function validateCpp(configuration: Configuration): Promise<void> {
  const file = (name: string) => path.join(configuration.fixtures, name);
  const documents = new Map<string, vscode.TextDocument>();
  for (const name of ['c_api.c', 'c_api.h', 'api.cpp', 'api.hpp', 'consumer.cpp']) {
    documents.set(name, await open(file(name), false));
  }
  const implementation = documents.get('api.cpp')!;
  const header = documents.get('api.hpp')!;
  const consumer = documents.get('consumer.cpp')!;
  const deadline = Date.now() + 30000;
  while (true) {
    const symbols = flatten(await providerSymbols(consumer));
    const definitions = await semanticTargets(consumer, rangeText(consumer, 'choose(7)'));
    if (symbols.some(symbol => consumer.getText(symbol.selectionRange) === 'consume') && definitions.length) { break; }
    assert.ok(Date.now() < deadline, 'clangd readiness timed out: expected real consume symbol and choose definition');
    await sleep(100);
  }
  await probe('configured C++ whole-source extraction', async () => {
    for (const document of documents.values()) {
      const symbols = await providerSymbols(document);
      const original = JSON.stringify(symbols);
      const outline = await extract(document);
      validateTree(document, outline, emptyCounts());
      assert.strictEqual(JSON.stringify(symbols), original, 'real provider objects remain immutable');
      assert.ok(outline.parts.length === 1 && !isSymbol(outline.parts[0]), 'one continuous source surface');
    }
    return 'five C/C++ translation units and headers; exact contiguous source and immutable provider ranges';
  });
  await probe('configured C++ overloads', async () => {
    for (const [reference, signature] of [['choose(7)', 'int demo::choose(int value)'], ['choose(2.5)', 'double demo::choose(double value)']]) {
      const opened = await navigate(consumer, rangeText(consumer, reference), {file: file('api.cpp'), token: 'choose'});
      const actual = opened![0] as Outline.Symbol;
      assert.ok(implementation.getText(actual.totalRange ?? fullRange(implementation)).includes(signature),
        'overload selection retains the selected implementation');
    }
    return 'integer and double calls reach their own implementations';
  });
  await probe('configured templates, members, C linkage and header include', async () => {
    await navigate(consumer, rangeText(consumer, 'twice(11)'), {file: file('api.hpp'), token: 'twice'});
    await navigate(consumer, rangeText(consumer, 'read()'), {file: file('api.cpp'), token: 'read'});
    await navigate(consumer, rangeText(consumer, 'apply(first)'), {file: file('api.cpp'), token: 'apply'});
    await navigate(consumer, rangeText(consumer, 'c_add(first'), {file: file('c_api.c'), token: 'c_add'});
    const include = await semanticTargets(consumer, rangeText(consumer, 'api.hpp'));
    assert.ok(include.some(target => fs.realpathSync(target.uri.fsPath) === fs.realpathSync(file('api.hpp'))),
      'real include target is the exact header');
    await navigate(consumer, rangeText(consumer, 'api.hpp'));
    return 'template, two members, extern-C implementation and include target match F12';
  });
  await probe('configured braced constructor and nested lambdas', async () => {
    const constructor = flatten(await providerSymbols(header)).find(symbol =>
      header.getText(symbol.range).includes('explicit Widget(int initial) : value{initial} {}'));
    assert.ok(constructor, 'real provider exposes the braced constructor');
    const headerOutline = await extract(header);
    validateTree(header, headerOutline, emptyCounts());
    const lambdaOutline = await extract(implementation);
    validateTree(implementation, lambdaOutline, emptyCounts());
    await navigate(implementation, rangeText(implementation, 'owned(amount)'), {file: file('api.cpp'), token: 'owned'});
    await navigate(implementation, rangeText(implementation, 'nested(n)'), {file: file('api.cpp'), token: 'nested'});
    return 'constructor initializer and both lambda declarations preserved; exact local targets';
  });
  await probe('unsaved source and unresolved references', async () => {
    const original = consumer.getText();
    const old = 'const int first = demo::choose(7);';
    const start = rangeText(consumer, old);
    const edit = new vscode.WorkspaceEdit();
    edit.replace(consumer.uri, new vscode.Range(start, consumer.positionAt(consumer.offsetAt(start) + old.length)),
      'const int first = demo::choose(9);\n    auto overloaded = demo::choose;\n    never_declared_scv();');
    try {
      assert.ok(await vscode.workspace.applyEdit(edit));
      assert.ok(consumer.isDirty, 'validation uses a real unsaved editor buffer');
      const outline = await extract(consumer);
      validateTree(consumer, outline, emptyCounts());
      assert.ok(consumer.getText().includes('never_declared_scv();'));
      await navigate(consumer, rangeText(consumer, 'choose(9)'), {file: file('api.cpp'), token: 'choose'});
      const unknown = rangeText(consumer, 'never_declared_scv');
      assert.strictEqual((await semanticTargets(consumer, unknown)).length, 0);
      const unresolved = await vscode.commands.executeCommand<DefinitionOutlineResult>(
        'vp.executeDefinitionProvider', consumer.uri, unknown);
      assert.ok(unresolved !== null && unresolved?.length === 0, 'unresolved reference is not a parent/file link');
      const overloaded = rangeText(consumer, 'choose;', 'auto overloaded');
      const overloadTargets = await semanticTargets(consumer, overloaded);
      if (new Set(overloadTargets.map(targetKey)).size > 1) {
        const cancelled = await vscode.commands.executeCommand<DefinitionOutlineResult>(
          'vp.executeDefinitionProvider', consumer.uri, overloaded, async () => undefined);
        assert.strictEqual(cancelled, null, 'cancelling a real multiple-target chooser opens no node');
        probes.push({name: 'real overload chooser cancellation', result: overloadTargets.length + ' actual clangd targets; cancellation retained'});
      } else {
        limitations.push('clangd returned no multiple-target overload occurrence; live chooser cancellation remains a separate UI gate.');
      }
    } finally {
      const restore = new vscode.WorkspaceEdit();
      restore.replace(consumer.uri, fullRange(consumer), original);
      await vscode.workspace.applyEdit(restore);
      await vscode.window.showTextDocument(consumer, {preview: true});
      await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor');
    }
    return 'fresh unsaved text is lossless and unknown reference has no fabricated target';
  });
}

async function validateNamedCorpus(configuration: Configuration): Promise<void> {
  const declarations: Array<[string, string]> = [
    ['Python/ceval.c', 'Py_SetRecursionLimit'], ['Python/context.c', 'PyContext_Copy'],
    ['Include/cpython/pystate.h', '_ts'], ['Python/pytime.c', 'py_get_system_clock'],
    ['Python/remote_debug.h', '_Py_RemoteDebug_ValidatePyRuntimeCookie'],
    ['Modules/readline.c', 'on_startup_hook'], ['Modules/readline.c', 'readline_read_history_file_impl']
  ];
  for (const [file, name] of declarations) {
    await probe('CPython ' + name, async () => {
      const document = await open(path.join(configuration.source, file));
      const outline = await extract(document);
      validateTree(document, outline, emptyCounts());
      const matches = flatten(await providerSymbols(document)).filter(symbol => document.getText(symbol.selectionRange) === name);
      assert.ok(matches.length, 'configured clangd exposes the named active declaration');
      await navigate(document, matches[0].selectionRange.start, {token: name});
      return file + ': exact configured F12 identifier and lossless source';
    });
  }
  await probe('CPython readline locals and PyObject', async () => {
    const document = await open(path.join(configuration.source, 'Modules/readline.c'));
    await navigate(document, rangeText(document, 'filename_bytes', '&filename_bytes'),
      {file: document.uri.fsPath, token: 'filename_bytes'});
    await navigate(document, rangeText(document, 'PyObject', 'readline_read_history_file_impl('), {token: 'PyObject'});
    return 'local filename_bytes and PyObject type reach exact F12 identifiers';
  });
  await probe('CPython inactive Windows and free-threaded text', async () => {
    const document = await open(path.join(configuration.source, 'Python/pytime.c'));
    validateTree(document, await extract(document), emptyCounts());
    const symbols = flatten(await providerSymbols(document));
    assert.ok(!symbols.some(symbol => document.getText(symbol.selectionRange) === '_PyTime_calc_yday'),
      'configured macOS provider does not claim Windows-only declarations');
    for (const [text, within] of [['_PyTime_calc_yday', '// Calculate day of year'],
      ['days_before_month', 'int yday = days_before_month'], ['st', 'int yday = days_before_month']]) {
      const targets = await semanticTargets(document, rangeText(document, text, within));
      probes.push({name: 'inactive Windows ' + text, result: 'source preserved; configured macOS F12 targets=' + targets.length});
    }
    const thread = await open(path.join(configuration.source, 'Include/cpython/pystate.h'));
    assert.ok(thread.getText().includes('Py_GIL_DISABLED'));
    validateTree(thread, await extract(thread), emptyCounts());
    limitations.push('Windows _PyTime_calc_yday/days_before_month/st and Py_GIL_DISABLED are readable source, not Windows/free-threaded semantic validation.');
    return 'inactive source retained unchanged; no emulated Windows configuration';
  });
}

async function validateCorpus(configuration: Configuration): Promise<Counts> {
  const files = execFileSync('git', ['-C', configuration.source, 'ls-files', '-z', '--', '*.c', '*.h'], {encoding: 'utf8'})
    .split('\0').filter(file => file && fs.existsSync(path.join(configuration.source, file))).sort();
  const counts = emptyCounts();
  for (const file of files) {
    ++counts.files;
    try {
      const document = await open(path.join(configuration.source, file));
      counts.sourceUtf16 += document.getText().length;
      // A completed document-symbol request after the readiness sentinel is the
      // provider result, not a timer-based assumption that indexing has finished.
      const symbols = await providerSymbols(document);
      const original = JSON.stringify(symbols);
      const outline = await extract(document);
      assert.strictEqual(JSON.stringify(symbols), original, 'provider ranges are immutable');
      if (symbols.length) { ++counts.structuredFiles; } else { ++counts.rawFiles; }
      counts.symbols += flatten(symbols).length;
      try { validateTree(document, outline, counts); }
      catch (error) { ++counts.renderContractFailures; throw error; }
    } catch (error) {
      ++counts.extractionFailures;
      const message = file + ': ' + (error instanceof Error ? error.message : String(error));
      failures.push(message);
      console.error('CLANGD_CORPUS_FAILURE ' + message);
    }
    if (counts.files % 100 === 0) { console.log('CLANGD_CORPUS_PROGRESS ' + counts.files + '/' + files.length); }
  }
  return counts;
}

/** Dedicated real-provider host entry; intentionally outside the normal unit suite. */
export async function run(): Promise<void> {
  const configurationDirectory = process.env.SCV_CLANGD_COMPILE_COMMANDS_DIR;
  assert.ok(configurationDirectory, 'prepare-clangd-corpus.js output is required');
  const configuration: Configuration = JSON.parse(fs.readFileSync(path.join(configurationDirectory!, 'configuration.json'), 'utf8'));
  const clangd = vscode.extensions.getExtension('llvm-vs-code-extensions.vscode-clangd');
  const visualizer = vscode.extensions.getExtension('itnccuong.source-code-visualizer');
  assert.ok(clangd && visualizer, 'isolated profile must contain clangd and the extension under test');
  await visualizer!.activate();
  await clangd!.activate();
  assert.ok(clangd!.isActive && visualizer!.isActive);
  assert.ok(!vscode.extensions.getExtension('ms-vscode.cpptools')?.isActive, 'Microsoft C/C++ must not contribute merged results');
  const start = Date.now();
  const scope = process.env.SCV_CLANGD_VALIDATION_SCOPE ?? 'all';
  assert.ok(scope === 'all' || scope === 'probes', 'validation scope is all or probes');
  await validateCpp(configuration);
  await validateNamedCorpus(configuration);
  const counts = scope === 'all' ? await validateCorpus(configuration) : emptyCounts();
  const summary = {host: vscode.version, provider: {id: clangd!.id, version: clangd!.packageJSON.version,
    clangd: execFileSync('/usr/bin/clangd', ['--version'], {encoding: 'utf8'}).split('\n')[0]},
    configuration, validationScope: scope, counts, probes, limitations, failureCount: failures.length, failures: failures.slice(0, 20),
    elapsedSeconds: (Date.now() - start) / 1000,
    scope: 'Actual registered extension extraction and real clangd commands; source-range render contract, not a substitute for live canvas inspection.'};
  console.log('CLANGD_VALIDATION_SUMMARY ' + JSON.stringify(summary));
  if (failures.length) { throw new Error('Clangd validation failed in ' + failures.length + ' cases.'); }
}
