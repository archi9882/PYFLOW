// Godeye: the whole project, zoomed out, on the same page and canvas as the full view.
// Levels go folders -> a folder's files -> a file's functions (core.ts `godeyeView`); the page
// switches between Godeye and pyflow with its corner button, and a double-click on a function
// zooms all the way in: the same page shows pyflow for that function. The scan is core/pyflow/project.py.
import * as path from "path";
import * as vscode from "vscode";
import { godeyeView, langOf, Level, levelOfFile, Open, Project, tr } from "./core";
import { FullView } from "./fullView";
import { scanProject } from "./runner";

export class Godeye {
  private root: string | undefined;          // the folder that was scanned
  private project: Project | undefined;
  private level: Level = { kind: "project" };
  private showWhenReady = false;              // the page was just opened by the command
  private readonly lang = langOf(vscode.env.language);

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly full: FullView,
    private readonly resolvePython: (uri: vscode.Uri) => Promise<string>,
  ) {
    context.subscriptions.push(vscode.commands.registerCommand("pyflow.godeye", () => this.command()));
    full.onReady = () => { if (this.showWhenReady) { this.showWhenReady = false; this.show(); } };
    full.onMessage = (msg) => {
      if (msg?.type === "godeye-open" && msg.open) void this.go(msg.open as Open);
      if (msg?.type === "godeye-show") void this.backFrom(msg.path as string | undefined);
    };
  }

  // Each run of the command scans again, so the map follows the files on disk.
  private async command(): Promise<void> {
    if (!(await this.scan())) return;
    if (this.full.isOpen) this.show();
    else this.showWhenReady = true;
    this.full.open();
  }

  // The corner button, from pyflow: zoom out one step, to the file pyflow was showing.
  private async backFrom(uri: string | undefined): Promise<void> {
    if (!this.project && !(await this.scan())) return;
    const file = uri ? vscode.Uri.parse(uri).fsPath : undefined;
    const level = file && levelOfFile(this.project!, this.root!, file);
    if (level) this.level = level;
    this.show();
  }

  private async scan(): Promise<boolean> {
    const active = vscode.window.activeTextEditor?.document.uri;
    const folder = (active && vscode.workspace.getWorkspaceFolder(active)) ?? vscode.workspace.workspaceFolders?.[0];
    if (!folder) {
      void vscode.window.showErrorMessage(tr(this.lang, "godeyeNoFolder"));
      return false;
    }
    const python = await this.resolvePython(folder.uri);
    const outcome = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Window, title: tr(this.lang, "godeyeScanning") },
      () => scanProject(python, path.join(this.context.extensionPath, "python"), folder.uri.fsPath),
    );
    if (!outcome.ok) {
      void vscode.window.showErrorMessage(tr(this.lang, "godeyeFailed", { message: outcome.message }));
      return false;
    }
    if (this.root !== folder.uri.fsPath) this.level = { kind: "project" }; // another project starts from the top
    this.root = folder.uri.fsPath;
    this.project = outcome.project;
    return true;
  }

  private show(): void {
    if (this.project) this.full.post({ type: "godeye", view: godeyeView(this.project, this.level) });
  }

  private async go(open: Open): Promise<void> {
    if (open.kind !== "code") {
      this.level = open;
      this.show();
      return;
    }
    // Zoom in past a function: the page has switched to pyflow; give it the file with the cursor on the name.
    const doc = await vscode.workspace.openTextDocument(path.join(this.root!, open.path));
    const text = doc.lineAt(open.line - 1).text;
    const col = Math.max(0, text.indexOf(open.name, text.search(/\b(def|class)\b/)));
    const at = new vscode.Position(open.line - 1, col);
    this.level = { kind: "module", id: open.path.slice(0, -3) }; // coming back lands on this file
    await vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.One, selection: new vscode.Range(at, at), preserveFocus: true });
    this.full.send(doc, { line: open.line, col });
  }
}
