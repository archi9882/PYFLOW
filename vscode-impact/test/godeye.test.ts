import assert from "node:assert/strict";
import test from "node:test";
import { godeyeView, parseProject, Project } from "../src/core";
import { godeyeHtml } from "../src/html";

// A small project in the shape core/pyflow/project.py returns.
const def = (id: string, kind: string, line: number, parent: string | null = null, params: string[] = []) => ({
  id, name: id.split(/[:.]/).pop()!, qualname: id.split(":")[1], kind, line, doc: "", parent,
  params: params.map((name) => ({ name, kind: "positional", annotation: null, default: null })), returns: null,
});
const P: Project = {
  root: "demo",
  modules: {
    "app/api": { path: "app/api.py", doc: "Entry point.", imports: ["contracts/__init__", "engine/urban/inp"],
      defs: [def("app/api:Api", "class", 3), def("app/api:Api.open", "method", 4, "app/api:Api", ["self", "path"]),
        def("app/api:Api.check", "method", 8, "app/api:Api", ["self", "model"])] },
    "contracts/__init__": { path: "contracts/__init__.py", doc: "Shared data types.", imports: [], defs: [] },
    "engine/urban/inp": { path: "engine/urban/inp.py", doc: "", imports: ["engine/urban/helpers", "engine/river/steady"],
      defs: [def("engine/urban/inp:read", "function", 5, null, ["path", "a", "b", "c", "d"])] },
    "engine/urban/helpers": { path: "engine/urban/helpers.py", doc: "", imports: [], defs: [def("engine/urban/helpers:clean", "function", 1)] },
    "engine/river/steady": { path: "engine/river/steady.py", doc: "", imports: [], defs: [def("engine/river/steady:solve", "function", 1)] },
  },
  folders: {
    app: { doc: "", modules: ["app/api"], uses: ["contracts", "engine/urban"], used_by: [] },
    contracts: { doc: "Shared data types.", modules: ["contracts/__init__"], uses: [], used_by: ["app"] },
    "engine/river": { doc: "", modules: ["engine/river/steady"], uses: [], used_by: ["engine/urban"] },
    "engine/urban": { doc: "", modules: ["engine/urban/helpers", "engine/urban/inp"], uses: ["engine/river"], used_by: ["app"] },
  },
  links: [["app", "contracts"], ["app", "engine/urban"], ["engine/urban", "engine/river"]],
  calls: [
    { source: "app/api:Api.open", target: "app/api:Api.check", lines: [6] },
    { source: "app/api:Api.open", target: "engine/urban/inp:read", lines: [5] },
    { source: "engine/urban/inp:read", target: "engine/urban/helpers:clean", lines: [6] },
    { source: "engine/urban/inp:read", target: "engine/river/steady:solve", lines: [7] },
  ],
  tests: [], unparsed: [],
};
const ids = (v: { nodes: { id: string }[] }) => v.nodes.map((n) => n.id).sort();
const edges = (v: { edges: { source: string; target: string }[] }) => v.edges.map((e) => `${e.source}>${e.target}`).sort();

test("project level: one node per folder, a box per top folder that holds several, links between folders", () => {
  const v = godeyeView(P, { kind: "project" });
  assert.equal(v.title, "demo");
  assert.equal(v.up, null);
  assert.deepEqual(ids(v), ["app", "contracts", "engine", "engine/river", "engine/urban"]);
  const by = Object.fromEntries(v.nodes.map((n) => [n.id, n]));
  assert.equal(by.engine.kind, "group");
  assert.equal(by["engine/urban"].parent, "engine");
  assert.equal(by.app.parent, undefined); // a top folder with only itself gets no box
  assert.equal(by.contracts.label, "contracts\nShared data types.");
  assert.deepEqual(by["engine/urban"].open, { kind: "folder", id: "engine/urban" });
  assert.deepEqual(edges(v), ["app>contracts", "app>engine/urban", "engine/urban>engine/river"]);
});

test("folder level: its files, imports among them, and outside folders on both sides", () => {
  const v = godeyeView(P, { kind: "folder", id: "engine/urban" });
  assert.equal(v.title, "demo / engine/urban");
  assert.deepEqual(v.up, { kind: "project" });
  assert.deepEqual(ids(v), ["engine/urban/helpers", "engine/urban/inp", "out:app", "out:engine/river"]);
  const by = Object.fromEntries(v.nodes.map((n) => [n.id, n]));
  assert.equal(by["engine/urban/inp"].label, "inp.py");
  assert.deepEqual(by["engine/urban/inp"].open, { kind: "module", id: "engine/urban/inp" });
  assert.equal(by["out:app"].kind, "outside");
  assert.deepEqual(by["out:app"].open, { kind: "folder", id: "app" });
  assert.deepEqual(edges(v), ["engine/urban/inp>engine/urban/helpers", "engine/urban/inp>out:engine/river", "out:app>engine/urban/inp"]);
});

test("file level: functions, classes holding their methods, calls, and outside files", () => {
  const v = godeyeView(P, { kind: "module", id: "app/api" });
  assert.equal(v.title, "demo / app/api.py");
  assert.deepEqual(v.up, { kind: "folder", id: "app" });
  const by = Object.fromEntries(v.nodes.map((n) => [n.id, n]));
  assert.equal(by["app/api:Api.open"].parent, "app/api:Api");
  assert.equal(by["app/api:Api.open"].label, "open(path)"); // self is left out
  assert.deepEqual(by["app/api:Api.open"].open, { kind: "code", path: "app/api.py", line: 4, name: "open" });
  assert.deepEqual(by["out:engine/urban/inp"].open, { kind: "module", id: "engine/urban/inp" });
  assert.deepEqual(edges(v), ["app/api:Api.open>app/api:Api.check", "app/api:Api.open>out:engine/urban/inp"]);
  const inp = godeyeView(P, { kind: "module", id: "engine/urban/inp" });
  assert.equal(inp.nodes.find((n) => n.id === "engine/urban/inp:read")!.label, "read(path, a, b, c, …)"); // long lists are cut
});

test("scan output: JSON becomes a project, anything else an error with the last lines", () => {
  const ok = parseProject(JSON.stringify(P), "", 0);
  assert.ok(ok.ok && ok.project.root === "demo");
  const bad = parseProject("", "Traceback\n  File x\nModuleNotFoundError: pyflow", 1);
  assert.ok(!bad.ok && bad.message.endsWith("ModuleNotFoundError: pyflow"));
});

test("the Godeye page loads its scripts under a strict policy", () => {
  const out = godeyeHtml({ cytoscape: "u/c.js", dagre: "u/d.js", cytoscapeDagre: "u/cd.js", script: "u/g.js" }, "vscode-resource:", "Double-click");
  assert.match(out, /default-src 'none'; script-src vscode-resource:;/);
  for (const src of ["u/c.js", "u/d.js", "u/cd.js", "u/g.js"]) assert.ok(out.includes(`<script src="${src}"></script>`));
  assert.ok(out.includes("Double-click"));
});
