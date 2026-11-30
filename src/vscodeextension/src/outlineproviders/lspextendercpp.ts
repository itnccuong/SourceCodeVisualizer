import * as vscode from 'vscode';
import {LanguageSpecificSymbolInformation, VpLspExtenderProvider} from '../outlineproviderAPI/lspextenderprovider';
import * as Outline from '../outlineproviderAPI/SymbolDefinition';

/** C-family source views use provider boundaries without guessing C/C++ syntax. */
export class VpLspExtenderCpp implements VpLspExtenderProvider {
  public constructor(private readonly language: 'c' | 'cpp') {}

  public getLanguageStr(): string {
    return this.language;
  }

  public static isValidRange(document: vscode.TextDocument, value: unknown, allowEmpty = false): value is vscode.Range {
    if (!(value instanceof vscode.Range) || !allowEmpty && value.isEmpty) { return false; }
    return [value.start, value.end].every(position =>
      Number.isInteger(position.line) && Number.isInteger(position.character)
      && position.line >= 0 && position.character >= 0
      && document.positionAt(document.offsetAt(position)).isEqual(position));
  }

  public static isValidSymbol(document: vscode.TextDocument, value: unknown): value is vscode.DocumentSymbol {
    if (!value || typeof value !== 'object') { return false; }
    const symbol = value as vscode.DocumentSymbol;
    return typeof symbol.name === 'string' && symbol.name.length > 0
      && Number.isInteger(symbol.kind) && symbol.kind >= vscode.SymbolKind.File
      && symbol.kind <= vscode.SymbolKind.TypeParameter
      && this.isValidRange(document, symbol.range)
      && this.isValidRange(document, symbol.selectionRange)
      && symbol.range.contains(symbol.selectionRange) && Array.isArray(symbol.children);
  }

  public isDefinition(_document: vscode.TextDocument, _position: vscode.Position): boolean {
    return false;
  }

  /** Recover the written directive only at a confirmed definition location. */
  public getDefinitionSymbol(document: vscode.TextDocument, position: vscode.Position): vscode.DocumentSymbol | undefined {
    if (position.line >= document.lineCount) { return undefined; }
    const line = document.lineAt(position.line);
    const match = /^([ \t]*#[ \t]*define[ \t]+)([A-Za-z_][A-Za-z_0-9]*)/.exec(line.text);
    if (!match) { return undefined; }
    const start = match[1].length;
    const end = start + match[2].length;
    if (position.character < start || position.character >= end) { return undefined; }
    const selection = new vscode.Range(position.line, start, position.line, end);
    let last = line;
    while (last.lineNumber + 1 < document.lineCount && /\\[ \t]*$/.test(last.text)) {
      last = document.lineAt(last.lineNumber + 1);
    }
    return new vscode.DocumentSymbol(match[2], '', vscode.SymbolKind.Constant,
      new vscode.Range(line.range.start, last.range.end), selection);
  }

  public getLanguageSpecificSymbolInformation(
    document: vscode.TextDocument, symbol: vscode.DocumentSymbol
  ): LanguageSpecificSymbolInformation {
    const name = symbol.name;
    if (!VpLspExtenderCpp.isValidSymbol(document, symbol)) {
      throw new Error(`Cannot determine declaration boundaries for "${name}". ${document.uri.toString()}: invalid provider range.`);
    }
    return {
      rangeHead: symbol.selectionRange,
      rangeBody: symbol.range,
      rangeDeclaration: symbol.range,
      attributes: [],
      declarationOnly: false,
      definitionPosition: symbol.selectionRange.start,
      isCallable: [vscode.SymbolKind.Function, vscode.SymbolKind.Method,
        vscode.SymbolKind.Constructor, vscode.SymbolKind.Operator].includes(symbol.kind)
    };
  }

  public async provideOutlineForRange(
    _document: vscode.TextDocument, _range: vscode.Range
  ): Promise<Array<Outline.Symbol | Outline.Text>> {
    throw new Error('outlines for ranges are not yet implemented');
  }
}
