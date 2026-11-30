import * as vscode from 'vscode';
import {WebviewCreator} from './webviewcreator';
import * as Outline from "../outlineproviderAPI/SymbolDefinition";
import * as utils from '../utils';
import { promises } from 'dns';
import { request } from 'http';
import { VsCodeWindow } from './adapter/vscodewindow';
import {DefinitionOutlineResult} from '../outlineproviderAPI/outlineprovider';
import {translateOutlineRanges} from './outline_entities';
import {CanvasFileV1, parseCanvasFile} from './canvas_format';
import {chooseDefinitionTarget} from './definition_picker';
import {computeDocumentHash} from '../outlineproviderAPI/source_reference';

export interface ResolvedCanvas {
  canvas: CanvasFileV1;
  nodes: Array<{
    id: string;
    outline?: Outline.File | Outline.Symbol;
    unavailable?: string;
  }>;
  edges: Array<{
    id: string;
    anchorStatus: 'exact' | 'changed' | 'missing';
  }>;
}

interface OutlineResponse {
  type: 'visualizeOutline' | 'outline_cancelled' | 'messageBox';
  requestedId: string | null;
  data?: unknown;
}

interface CanvasTabManager {
  saveCanvas(tab?: VisualizingTab, requestedId?: string | null): Promise<void>;
  loadCanvas(tab?: VisualizingTab, requestedId?: string | null): Promise<void>;
  onTabDisposed(tab: VisualizingTab): void;
}

export class VisualizingTab
{
  private readonly _vscodeWindow: any;
  private _vscodeWindow2: VsCodeWindow;
  private _context: any;

  private __webviewPanel: vscode.WebviewPanel | null = null;
  private _isReady = false;
  private readonly _queuedMessages: unknown[] = [];
  private readonly _readyDeferred: Array<{ resolve: () => void; reject: (err: Error) => void }> = [];
  private _nextOperationId = 0;
  private readonly _pendingExportRequests = new Map<string, { resolve: (val: { canvas: CanvasFileV1; pendingNavigation: boolean }) => void; reject: (err: Error) => void }>();
  private readonly _pendingRestoreRequests = new Map<string, { resolve: () => void; reject: (err: Error) => void }>();
  private _manager?: CanvasTabManager;

  // -------------------------------------------------------------------------

  public constructor(vscodeWindow:  any,
                     context:       any,
                     title = 'Code Diagram',
                     manager?: CanvasTabManager)
  {
    this._vscodeWindow = vscodeWindow;
    this._vscodeWindow2 = new VsCodeWindow (vscodeWindow);
    this._context = context;
    this._manager = manager;

    const panel = WebviewCreator.createWebview(this._context, this._vscodeWindow2, title);
    this.__webviewPanel = panel;
    panel.onDidDispose(
      () => {
        this.__webviewPanel = null;
        this._isReady = false;
        this._queuedMessages.length = 0;
        for (const waiter of this._readyDeferred) waiter.reject(new Error('Panel disposed'));
        this._readyDeferred.length = 0;
        for (const req of this._pendingExportRequests.values()) {
          req.reject(new Error('Panel disposed'));
        }
        this._pendingExportRequests.clear();
        for (const req of this._pendingRestoreRequests.values()) {
          req.reject(new Error('Panel disposed'));
        }
        this._pendingRestoreRequests.clear();
        this._manager?.onTabDisposed(this);
      },
      null, this._context.subscriptions
    );
    panel.webview.onDidReceiveMessage(message => {
      return this._receiveMessage(message, panel);
    });
  }

  public get panel(): vscode.WebviewPanel | null {
    return this.__webviewPanel;
  }

  public reveal(): void {
    this.__webviewPanel?.reveal();
  }

  public waitReady(): Promise<void> {
    if (!this.__webviewPanel) return Promise.reject(new Error('Canvas tab is closed'));
    if (this._isReady) return Promise.resolve();
    return new Promise<void>((resolve, reject) => this._readyDeferred.push({ resolve, reject }));
  }

  public postMessageToPanel(message: unknown): void {
    if (!this.__webviewPanel) return;
    if (!this._isReady) {
      this._queuedMessages.push(message);
    } else {
      this._sendMessage(message);
    }
  }

  private _sendMessage(message: unknown): void {
    const panel = this.__webviewPanel;
    if (!panel) return;
    const rejectRequest = (error: unknown) => {
      if (!this._isRecord(message) || typeof message.requestId !== 'string') return;
      const id = message.requestId;
      const pending = this._pendingExportRequests.get(id) ?? this._pendingRestoreRequests.get(id);
      this._pendingExportRequests.delete(id);
      this._pendingRestoreRequests.delete(id);
      pending?.reject(error instanceof Error ? error : new Error(String(error)));
    };
    panel.webview.postMessage(message).then(delivered => {
      if (!delivered) rejectRequest(new Error('Canvas did not receive the operation request'));
    }, rejectRequest);
  }

  // ------------------------------------------------------------------------

  /**
   *  Lazy initialization of webview
   **/
  public getWebviewPanel(): vscode.WebviewPanel | null
  {
    return this.__webviewPanel;
  }

  // -------------------------------------------------------------------------

  /**
   * Visualize definition OF THE BEGINNING of a selection
   **/
  public visualizeCurrentDocument(): void
  {
    // setup
    const activeEditor = this._vscodeWindow.activeTextEditor;
    if (null == activeEditor) {
      this._vscodeWindow.showErrorMessage("Cannot visualize. No document is focussed. Please focus a document.");
    }
    let document   = activeEditor.document;

    // run
    this.visualizeDocument(document);
  }

  // -------------------------------------------------------------------------


  public async visualizeDocument(document: vscode.TextDocument)
  {
    const requestPanel = this.__webviewPanel;
    const requestedId: string | null = null;
    try {
      const outlineFile = await vscode.commands.executeCommand <Outline.File>(
                            "vp.executeDocumentDefinitionProvider", document);
      if (!outlineFile) {
        throw new Error("The document outline provider did not return a result.");
      }
      await translateOutlineRanges([outlineFile]);
      this._postOutlineEntities([outlineFile], requestedId, requestPanel);
    } catch (error) {
      const message = this._isRecord(error) && 'message' in error
        ? String(error.message)
        : String(error);
      const response: OutlineResponse = {
        type: 'messageBox',
        requestedId: null,
        data: [{type: 'Error', title: 'Source navigation failed', message}]
      };
      this._postOutlineMessage(response, requestPanel);
    }
  }

  // -------------------------------------------------------------------------

  /**
   * Visualize definition OF THE BEGINNING of a selection
   **/
  public async visualizeSelections(document: vscode.TextDocument, selections: readonly vscode.Selection[]): Promise<void>
  {
    if (!this.__webviewPanel) return;
    this.reveal();
    const panel = this.__webviewPanel;
    for (const selection of selections) {
      await this._getOutlineAndSend(document.uri, selection.start, null, selection.start, panel);
    }
  }


  // -------------------------------------------------------------------------

  private _receiveMessage(JSONmessage: unknown,
                          requestPanel: vscode.WebviewPanel | null = this.__webviewPanel)
  {
    if (!this._isRecord(JSONmessage)) {
      return;
    }
    if (!requestPanel || requestPanel !== this.__webviewPanel) {
      return;
    }
    const requestId = typeof JSONmessage.requestId === 'string' ? JSONmessage.requestId : null;
    const type = JSONmessage.type;
    const data = JSONmessage.data;

    switch (type) {
      case "canvas_ready":
        {
          if (this._isReady) break;
          this._isReady = true;
          for (const queued of this._queuedMessages) this._sendMessage(queued);
          this._queuedMessages.length = 0;
          for (const waiter of this._readyDeferred) waiter.resolve();
          this._readyDeferred.length = 0;
        }
        break;
      case "canvas_save":
        {
          if (requestId) void this._manager?.saveCanvas(this, requestId);
        }
        break;
      case "canvas_load":
        {
          if (requestId) void this._manager?.loadCanvas(this, requestId);
        }
        break;
      case "canvas_export_response":
        {
          if (requestId && this._pendingExportRequests.has(requestId)) {
            const req = this._pendingExportRequests.get(requestId)!;
            this._pendingExportRequests.delete(requestId);
            try {
              if (JSONmessage.error) throw new Error(String(JSONmessage.error));
              if (typeof JSONmessage.pendingNavigation !== 'boolean') throw new Error('Invalid canvas export response');
              req.resolve({
                canvas: parseCanvasFile(JSONmessage.data),
                pendingNavigation: JSONmessage.pendingNavigation
              });
            } catch (error) {
              req.reject(error instanceof Error ? error : new Error(String(error)));
            }
          }
        }
        break;
      case "canvas_restore_result":
        {
          if (requestId && this._pendingRestoreRequests.has(requestId)) {
            const req = this._pendingRestoreRequests.get(requestId)!;
            this._pendingRestoreRequests.delete(requestId);
            if (JSONmessage.error !== null) {
              req.reject(new Error(typeof JSONmessage.error === 'string' ? JSONmessage.error : 'Invalid canvas restore response'));
            } else {
              req.resolve();
            }
          }
        }
        break;
      case "outline_requestByFilePosition":
        {
          const navigationData: Record<string, unknown> = this._isRecord(data) ? data : {};
          return this._getOutlineAndSend(navigationData.uri, navigationData.cursorStart, requestId,
                                        navigationData.cursorEnd, requestPanel, undefined, navigationData.sourceHash);
        }
      case "outline_requestByReference":
        {
          const reference = this._isRecord(data) ? data : {};
          const symbol = this._isRecord(reference.symbol) ? reference.symbol : {};
          const selection = Array.isArray(symbol.selection) ? symbol.selection : [];
          const root = {line: 0, character: 0};
          return this._getOutlineAndSend(reference.uri, selection[0] ?? root, requestId,
                                        selection[1] ?? root, requestPanel, reference);
        }
      case "outline_requestLocationDefiner":
        {
          // return the parent entity of a given outlineEntity.
          // IMPORTANT: this will not return a parent class of
          //            a child class. Instead, it will return
          //            the file or namespace the child class
          //            is in.
          this._outline_requestLocationDefinerAndSend(data, requestId, requestPanel);
        }
        break;
      case "vp_host_openRawSource":
        {
          let outlineEntity: Outline.OutlineRange = Outline.OutlineRange.fromRawObject (data);
          return this._showOutlineEntityInRawSource(outlineEntity);
        }

      default:
    }
    return;
  }

  // ------------------------------------------------------------------------


  private async _showOutlineEntityInRawSource(outlineEntity: Outline.OutlineRange)
  {
    try {
      const document = await vscode.workspace.openTextDocument(vscode.Uri.parse(outlineEntity.uri));
      let range = outlineEntity.displayTextRange;
      if (outlineEntity.language === 'c' || outlineEntity.language === 'cpp') {
        const reference = outlineEntity.sourceReference;
        if (reference?.documentHash && reference.documentHash !== computeDocumentHash(document.getText())) {
          throw new Error('Source changed since this node was opened. Reopen the node before navigating.');
        }
        const selection = reference?.symbol?.selection;
        if (selection) {
          range = new vscode.Range(
            this._normalizeNavigationPosition(selection[0], 'source selection start'),
            this._normalizeNavigationPosition(selection[1], 'source selection end'));
        }
      }
      if (!range || !document.validateRange(range).isEqual(range)) {
        throw new Error('The source selection is outside the current document.');
      }
      const editor = await vscode.window.showTextDocument(document);
      editor.revealRange(range);
      const end = outlineEntity.language === 'c' || outlineEntity.language === 'cpp' ? range.end : range.start;
      editor.selections = [new vscode.Selection(range.start, end)];
    } catch (error) {
      void vscode.window.showErrorMessage('Cannot show source: ' + (error instanceof Error ? error.message : String(error)));
    }
  }


  // ------------------------------------------------------------------------

  private async _getOutlineAndSend(uri: unknown,
                                  cursorStart: unknown,
                                  requestedId: string | null,
                                  cursorEnd: unknown,
                                  requestPanel: vscode.WebviewPanel | null = this.__webviewPanel,
                                  reference?: unknown,
                                  sourceHash?: unknown)
  {
    let response: OutlineResponse;
    try {
      const position = this._normalizeNavigationPosition(cursorStart, 'cursorStart');
      this._normalizeNavigationPosition(cursorEnd, 'cursorEnd');
      let documentUri: vscode.Uri;
      if (uri instanceof vscode.Uri) {
        documentUri = uri;
      } else if (typeof uri === 'string' && uri.length > 0) {
        documentUri = vscode.Uri.parse(uri, true);
      } else {
        throw new Error('A source navigation request must include a valid URI.');
      }

      let definitionResults: DefinitionOutlineResult | undefined;
      if (reference !== undefined) {
        const restored = await vscode.commands.executeCommand<Outline.File | Outline.Symbol>(
          'vp.executeSavedOutlineProvider', reference);
        definitionResults = restored ? [restored] : undefined;
      } else {
        if (typeof sourceHash === 'string') {
          const document = await vscode.workspace.openTextDocument(documentUri);
          if ((document.languageId === 'c' || document.languageId === 'cpp')
              && sourceHash !== computeDocumentHash(document.getText())) {
            throw new Error('Source changed since this node was opened. Reopen the node before navigating.');
          }
        }
        definitionResults = await vscode.commands.executeCommand<DefinitionOutlineResult>(
          'vp.executeDefinitionProvider', documentUri, position, chooseDefinitionTarget);
      }
      if (definitionResults === null) {
        response = {type: 'outline_cancelled', requestedId};
      } else if (definitionResults === undefined) {
        throw new Error('The definition provider did not return a result.');
      } else if (definitionResults.length === 0) {
        response = this._definitionNotFoundMessage(requestedId);
      } else {
        const entities = await translateOutlineRanges(definitionResults);
        response = {type: 'visualizeOutline', requestedId, data: entities};
      }
    } catch (error) {
      const message = this._isRecord(error) && 'message' in error
        ? String(error.message)
        : String(error);
      response = {
        type: 'messageBox',
        requestedId,
        data: [{type: 'Error', title: 'Source navigation failed', message}]
      };
    }
    this._postOutlineMessage(response, requestPanel);
  }

  // -------------------------------------------------------------------------

  private _processFoundOutlineEntities(foundEntities: Outline.OutlineRange[] | Error | undefined,
                                       requestedId: string | null,
                                       requestPanel: vscode.WebviewPanel | null)
  {
    if(!foundEntities)
    {
      foundEntities = [];
    }

    if (foundEntities instanceof Error){
      const message = String(foundEntities.message);
      this._postOutlineMessage({
        type: 'messageBox',
        requestedId,
        data: [{type: 'Error', title: 'Source navigation failed', message}]
      }, requestPanel);
    }
    else
    {
      // send current selection to outliner
      this._postOutlineEntities(foundEntities, requestedId, requestPanel);
    }
  }

  // -------------------------------------------------------------------------

  /**
   *  "LocationDefiner" is in some sense the "parent" of an entity.
   *  File                  <-- "LocationDefiner" of class1, class2
   *    |
   *    |-- class1          <-- "LocationDefiner" of func1, func2
   *    |     |-- func1
   *    |     |-- func2
   *    |
   *    |-- class2
   **/
  private _outline_requestLocationDefinerAndSend(outlineEntity: unknown,
                                          requestId: string | null,
                                          requestPanel: vscode.WebviewPanel | null)
  {
    let self = this;

    if (!this._isRecord(outlineEntity) || typeof outlineEntity.uri !== 'string'
        || !Array.isArray(outlineEntity.displayTextRange))
    {
      self._processFoundOutlineEntities([], requestId, requestPanel);
      return false;
    }
    const uri = vscode.Uri.parse(outlineEntity.uri);

    let position: vscode.Position;
    try {
      position = this._normalizeNavigationPosition(outlineEntity.displayTextRange[0],
                                                   'displayTextRange.start');
    } catch (error) {
      const message = this._isRecord(error) && 'message' in error
        ? String(error.message)
        : String(error);
      this._postOutlineMessage({
        type: 'messageBox',
        requestedId: requestId,
        data: [{type: 'Error', title: 'Source navigation failed', message}]
      }, requestPanel);
      return false;
    }

    let promise = self._outline_getLocationDefiner (uri, position);
    promise.then ( (foundEntities) =>
    {
      self._processFoundOutlineEntities(foundEntities, requestId, requestPanel);
    }, (error) =>
    {
      const message = self._isRecord(error) && 'message' in error
        ? String(error.message)
        : String(error);
      self._postOutlineMessage({
        type: 'messageBox',
        requestedId: requestId,
        data: [{type: 'Error', title: 'Source navigation failed', message}]
      }, requestPanel);
    });

    return true;
  }


  // -------------------------------------------------------------------------

  private _isRecord(value: unknown): value is Record<string, unknown>
  {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  private _normalizeNavigationPosition(position: unknown, name: string): vscode.Position
  {
    if (this._isRecord(position)) {
      const {line, character} = position;
      if (typeof line === 'number' && Number.isSafeInteger(line) && line >= 0
          && typeof character === 'number' && Number.isSafeInteger(character) && character >= 0) {
        return new vscode.Position(line, character);
      }
    }
    throw new Error(`Invalid ${name}: expected nonnegative integer line and character values.`);
  }


  // -------------------------------------------------------------------------

  /**
   *
   **/
  private async _outline_getLocationDefiner(document: vscode.Uri,
                                          position: vscode.Position):
    Promise<Outline.OutlineRange[] | Error | undefined>
  {
    let definitionResults = await vscode.commands.executeCommand<Outline.OutlineRange[]>(
                          "vp.executeLocationDefinerProvider", document, position);

    // translate
    if (definitionResults){
      return translateOutlineRanges (definitionResults);
    }

    return definitionResults;
  }

  // ------------------------------------------------------------------------


  // ------------------------------------------------------------------------

  private _postOutlineEntities(outlineEntities: Outline.OutlineRange[],
                                requestedId: string | null = null,
                                requestPanel: vscode.WebviewPanel | null = this.__webviewPanel)
  {
    if (0 == outlineEntities.length) {
      this._postOutlineMessage(this._definitionNotFoundMessage(requestedId), requestPanel);
      return false;
    } else {
      this.message_post_visualizeOutline(outlineEntities, requestedId, requestPanel);
      return true;
    }
  }

  // -------------------------------------------------------------------------

  private message_post_visualizeOutline(entities: Outline.OutlineRange[],
    requestedId: string | null = null,
    requestPanel: vscode.WebviewPanel | null = this.__webviewPanel) {
    this._postOutlineMessage({
      type: 'visualizeOutline',
      data: entities,
      requestedId
    }, requestPanel);
  }

  // -------------------------------------------------------------------------

  private _definitionNotFoundMessage(requestedId: string | null): OutlineResponse {
    return {
      type: 'messageBox',
      requestedId,
      data: [{
        type: 'Error',
        title: 'Definition not found',
        message: 'No source definition was returned for this location.'
      }]
    };
  }

  private _postOutlineMessage(message: OutlineResponse,
                              requestPanel: vscode.WebviewPanel | null = this.__webviewPanel) {
    const panel = requestPanel ?? this.__webviewPanel;
    if (!panel || panel !== this.__webviewPanel) {
      return;
    }
    this.postMessageToPanel(message);
  }

  public exportCanvasState(): Promise<{ canvas: CanvasFileV1; pendingNavigation: boolean }> {
    if (!this.__webviewPanel) {
      return Promise.reject(new Error('Canvas tab is closed'));
    }
    const requestId = 'export_' + (++this._nextOperationId);
    return new Promise((resolve, reject) => {
      this._pendingExportRequests.set(requestId, { resolve, reject });
      this.postMessageToPanel({
        type: 'canvas_export_request',
        requestId
      });
    });
  }

  public async restoreCanvas(state: ResolvedCanvas): Promise<void> {
    if (!this.__webviewPanel) {
      throw new Error('Canvas tab is closed');
    }
    await this.waitReady();
    if (!this.__webviewPanel) throw new Error('Canvas tab is closed');
    const requestId = 'restore_' + (++this._nextOperationId);
    return new Promise<void>((resolve, reject) => {
      this._pendingRestoreRequests.set(requestId, { resolve, reject });
      this.postMessageToPanel({
        type: 'canvas_restore',
        requestId,
        data: state
      });
    });
  }
  // ------------------------------------------------------------------------

}
