// HTML for the full view webview. Pure string building, so it is testable without VS Code.

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));

// The full web page (the same one the site serves) made loadable in a webview: a <base> so its relative
// paths resolve inside the extension's site/ folder, and a policy that still lets Pyodide run.
export function fullPageHtml(indexHtml: string, baseHref: string, cspSource: string): string {
  const csp = [
    "default-src 'none'",
    // Pyodide compiles WebAssembly and evaluates generated JS.
    `script-src ${cspSource} 'unsafe-eval' 'wasm-unsafe-eval'`,
    // The page has inline style attributes, and Cytoscape sets styles too.
    `style-src ${cspSource} 'unsafe-inline'`,
    `font-src ${cspSource}`,
    `img-src ${cspSource} data: blob:`,
    // fetch() of the analyzer files, the examples and the Pyodide wasm/stdlib.
    `connect-src ${cspSource}`,
  ].join("; ");
  const head = `<base href="${esc(baseHref)}/">\n  <meta http-equiv="Content-Security-Policy" content="${csp}">`;
  return indexHtml.replace("<head>", `<head>\n  ${head}`);
}

// The Godeye page: one graph and an "up" button. The graph itself comes later as a message
// (media/godeye.js draws it), so the page has no project data in it.
export function godeyeHtml(
  src: { cytoscape: string; dagre: string; cytoscapeDagre: string; script: string }, cspSource: string, hint: string,
): string {
  const csp = `default-src 'none'; script-src ${cspSource}; style-src ${cspSource} 'unsafe-inline'; font-src ${cspSource}`;
  const scripts = [src.cytoscape, src.dagre, src.cytoscapeDagre, src.script].map((s) => `<script src="${esc(s)}"></script>`).join("\n");
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="${csp}">
  <style>
    html, body { height: 100%; margin: 0; }
    body { display: flex; flex-direction: column; color: var(--vscode-foreground); font-family: var(--vscode-font-family); }
    header { display: flex; gap: 8px; align-items: center; padding: 6px 10px; border-bottom: 1px solid var(--vscode-panel-border); }
    button { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); border: 0; padding: 2px 10px; cursor: pointer; }
    button:disabled { opacity: 0.4; cursor: default; }
    #title { font-weight: bold; }
    #hint { margin-left: auto; opacity: 0.7; font-size: 12px; }
    #cy { flex: 1; }
  </style>
</head>
<body>
  <header><button id="up" disabled>↑</button><span id="title"></span><span id="hint">${esc(hint)}</span></header>
  <div id="cy"></div>
${scripts}
</body>
</html>`;
}
