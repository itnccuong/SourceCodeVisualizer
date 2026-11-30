import * as path from 'path';
import * as vscode from 'vscode';
import type {DefinitionTarget} from '../outlineproviderAPI/outlineprovider';

interface HeaderOperand {
  name: string;
  quoted: boolean;
  start: vscode.Position;
}

export function headerOperand(document: vscode.TextDocument, position: vscode.Position): HeaderOperand | undefined {
  const match = /^([\t ]*#[\t ]*include[\t ]*)(?:"([^"\r\n]+)"|<([^>\r\n]+)>)/.exec(document.lineAt(position.line).text);
  if (!match || position.character < match[1].length || position.character >= match[0].length) { return; }
  return {name: match[2] ?? match[3], quoted: match[2] !== undefined,
    start: new vscode.Position(position.line, match[1].length + 1)};
}

// Workspace matches are browsing candidates, not a reconstruction of compiler -I order.
export async function headerFileTargets(document: vscode.TextDocument, header: HeaderOperand): Promise<DefinitionTarget[]> {
  const origin = document.uri;
  const root = new vscode.Range(0, 0, 0, 0);
  const targets = (uris: vscode.Uri[]) => uris.map(uri => ({uri, range: root, selectionRange: root}));
  const links = await vscode.commands.executeCommand<vscode.DocumentLink[]>('vscode.executeLinkProvider', origin);
  const linked = new Map<string, vscode.Uri>();
  for (const {range, target} of links ?? []) {
    if (target && (target.scheme === 'file' || target.scheme === 'vscode-remote') && range.contains(header.start)) {
      linked.set(target.toString(), target);
    }
  }
  if (linked.size) { return targets([...linked.values()]); }

  const name = header.name;
  if (header.quoted && (origin.scheme === 'file' || origin.scheme === 'vscode-remote')) {
    const relative = origin.with({path: path.posix.resolve(path.posix.dirname(origin.path), name), query: '', fragment: ''});
    try {
      const stat = await vscode.workspace.fs.stat(relative);
      if (stat.type & vscode.FileType.File) { return targets([relative]); }
    } catch (error) {
      if (!(error instanceof vscode.FileSystemError) || !['FileNotFound', 'FileNotADirectory'].includes(error.code)) { throw error; }
    }
  }
  const folder = vscode.workspace.getWorkspaceFolder(origin);
  const suffix = path.posix.normalize(name);
  if (!folder || suffix === '..' || suffix.startsWith('../') || path.posix.isAbsolute(suffix)) { return []; }
  // Use the search service, not a recursive filesystem walk. Glob punctuation is
  // only a prefilter; require the literal, case-sensitive suffix before opening.
  const pattern = '**/' + suffix.replace(/[?*\[\]{}\\]/g, '?');
  const candidates = await vscode.workspace.findFiles(new vscode.RelativePattern(folder, pattern));
  return targets(candidates.filter(uri => uri.path.endsWith('/' + suffix)));
}
