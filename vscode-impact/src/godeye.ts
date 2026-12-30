// Godeye: the whole project, zoomed out. A panel with one graph: folders, then a folder's files,
// then a file's functions (levels come from core.ts `godeyeView`). Double-clicking a function opens
// its code and the full view, the zoomed-in layer. The project is scanned by core/pyflow/project.py.
import * as path from "path";
import * as vscode from "vscode";
import { godeyeView, langOf, Level, Open, Project, tr } from "./core";
import { godeyeHtml } from "./html";
import { scanProject } from "./runner";

export class Godeye {
  private panel: vscode.WebviewPanel | undefined;
  private root: string | undefined;          // the folder that was scanned
  private project: Project | undefined;
  private level: Level = { kind: "project" };
  private readonly lang = langOf(vscode.env.language);

  constructor(private readonly context: vscode.ExtensionContext, private readonly resolvePython: (uri: vscode.Uri) => Promise<string>) {
    context.subscriptions.push(vscode.commands.registerCommand("pyflow.godeye", () => this.open()));
  }

  // Each run of the command scans again, so the map follows the files on disk.
  private async open(): Promise<void> {
    const active = vscode.window.activeTextEditor?.document.uri;
    const folder = (active && vscode.workspace.getWorkspaceFolder(active)) ?? vscode.workspace.workspaceFolders?.[0];
    if (!folder) {
      void vscode.window.showErrorMessage(tr(this.lang, "godeyeNoFolder"));
      return;
    }
    const python = await this.resolvePython(folder.uri);
    const outcome = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Window, title: tr(this.lang, "godeyeScanning") },
      () => scanProject(python, path.join(this.context.extensionPath, "python"), folder.uri.fsPath),
    );
    if (!outcome.ok) {
      void vscode.window.showErrorMessage(tr(this.lang, "godeyeFailed", { message: outcome.message }));
      return;
    }
    if (this.root !== folder.uri.fsPath) this.level = { kind: "project" }; // another project starts from the top
    this.root = folder.uri.fsPath;
    this.project = outcome.project;
    if (this.panel) {
      this.panel.reveal(vscode.ViewColumn.Beside);
      this.show();
    } else {
      this.createPanel();
    }
  }

  private createPanel(): void {
    const vendor = vscode.Uri.file(path.join(this.context.extensionPath, "site", "vendor"));
    const media = vscode.Uri.file(path.join(this.context.extensionPath, "media"));
    const panel = vscode.window.createWebviewPanel("pyflow.godeye", "Godeye", vscode.ViewColumn.Beside, {
      enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [vendor, media],
    });
    this.panel = panel;
    const uri = (base: vscode.Uri, file: string) => panel.webview.asWebviewUri(vscode.Uri.joinPath(base, file)).toString();
    panel.webview.html = godeyeHtml({
      cytoscape: uri(vendor, "cytoscape.min.js"), dagre: uri(vendor, "dagre.min.js"),
      cytoscapeDagre: uri(vendor, "cytoscape-dagre.js"), script: uri(media, "godeye.js"),
    }, panel.webview.cspSource, tr(this.lang, "godeyeHint"));
    // The page says "ready" once it listens, and "open" on a double-click or the up button.
    panel.webview.onDidReceiveMessage((msg: { type?: string; open?: Open }) => {
      if (msg?.type === "ready") this.show();
      if (msg?.type === "open" && msg.open) void this.go(msg.open);
    }, null, this.context.subscriptions);
    panel.onDidDispose(() => { if (this.panel === panel) this.panel = undefined; }, null, this.context.subscriptions);
  }

  private show(): void {
    if (!this.panel || !this.project) return;
    void this.panel.webview.postMessage({ type: "view", view: godeyeView(this.project, this.level) });
  }

  private async go(open: Open): Promise<void> {
    if (open.kind !== "code") {
      this.level = open;
      this.show();
      return;
    }
    // Zoom in past a function: put the cursor on its name, so the full view asks about it.
    const doc = await vscode.workspace.openTextDocument(path.join(this.root!, open.path));
    const text = doc.lineAt(open.line - 1).text;
    const at = new vscode.Position(open.line - 1, Math.max(0, text.indexOf(open.name, text.search(/\b(def|class)\b/))));
    await vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.One, selection: new vscode.Range(at, at) });
    await vscode.commands.executeCommand("pyflow.openFull");
  }
}
