// Godeye page script: draws the level the extension sends (see core.ts `godeyeView`) and reports
// double-clicks and the up button back. Click a node: its links light up, the rest fades.
(function () {
  const vscode = acquireVsCodeApi();
  try { if (window.cytoscapeDagre) cytoscape.use(window.cytoscapeDagre); } catch (_) { /* already registered */ }

  // Colors follow the VS Code theme, so light and dark both read well.
  const css = (name, fallback) => getComputedStyle(document.body).getPropertyValue(name).trim() || fallback;
  const fg = css("--vscode-foreground", "#333");
  const bg = css("--vscode-editor-background", "#fff");
  const accent = css("--vscode-focusBorder", "#2563eb");
  const box = css("--vscode-editorWidget-background", "#f3f3f3");
  const line = css("--vscode-editorLineNumber-foreground", "#999");

  const up = document.getElementById("up");
  let view = null;
  let cy = null;

  up.addEventListener("click", () => { if (view && view.up) vscode.postMessage({ type: "open", open: view.up }); });

  function draw(next) {
    view = next;
    document.getElementById("title").textContent = view.title;
    up.disabled = !view.up;
    if (cy) cy.destroy();
    cy = cytoscape({
      container: document.getElementById("cy"),
      elements: [
        ...view.nodes.map((n) => ({ data: { ...n, parent: n.parent } })),
        ...view.edges.map((e) => ({ data: { id: `${e.source}>${e.target}`, source: e.source, target: e.target } })),
      ],
      minZoom: 0.2, maxZoom: 2.5, wheelSensitivity: 0.3,
      style: [
        { selector: "node", style: {
          label: "data(label)", "text-wrap": "wrap", "text-max-width": 220, "text-valign": "center", "text-halign": "center",
          "font-size": 12, color: fg, shape: "round-rectangle", width: "label", height: "label", padding: 10,
          "background-color": bg, "border-width": 1.5, "border-color": fg } },
        // Boxes that hold others: a top folder, or a class with its methods.
        { selector: ":parent", style: {
          "text-valign": "top", "text-halign": "center", "font-weight": "bold", "background-color": box,
          "border-color": line, padding: 14 } },
        { selector: "node[kind = 'outside']", style: { "border-style": "dashed", "border-color": line, color: line } },
        { selector: "edge", style: {
          width: 1.5, "line-color": line, "target-arrow-color": line, "target-arrow-shape": "triangle", "curve-style": "bezier" } },
        { selector: ".dim", style: { opacity: 0.15 } },
        { selector: "node.picked", style: { "border-color": accent, "border-width": 3 } },
        { selector: "edge.hot", style: { "line-color": accent, "target-arrow-color": accent, width: 2.5 } },
      ],
      layout: { name: "dagre", rankDir: "LR", nodeSep: 24, rankSep: 70 },
    });
    cy.on("tap", "node", (e) => pick(e.target));
    cy.on("tap", (e) => { if (e.target === cy) clear(); });
    cy.on("dbltap", "node", (e) => { const open = e.target.data("open"); if (open) vscode.postMessage({ type: "open", open }); });
  }

  // A node, its links and the nodes on their other ends stay; a box stays with whatever is inside it.
  function pick(node) {
    clear();
    const near = node.closedNeighborhood().union(node.descendants()).union(node.ancestors());
    near.edges().addClass("hot");
    cy.elements().difference(near.union(near.nodes().ancestors())).addClass("dim");
    node.addClass("picked");
  }

  function clear() { cy.elements().removeClass("dim hot picked"); }

  window.addEventListener("message", (e) => { if (e.data && e.data.type === "view") draw(e.data.view); });
  vscode.postMessage({ type: "ready" });
})();
