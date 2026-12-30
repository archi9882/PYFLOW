import assert from "node:assert/strict";
import test from "node:test";
import { fullPageHtml } from "../src/html";

test("the full page gets a base and a policy that lets Pyodide run", () => {
  const out = fullPageHtml("<html><head><title>x</title></head></html>", "vscode-webview://abc/site", "vscode-resource:");
  assert.match(out, /<head>\n\s*<base href="vscode-webview:\/\/abc\/site\/">/);
  assert.match(out, /script-src vscode-resource: 'unsafe-eval' 'wasm-unsafe-eval'/);
  assert.match(out, /default-src 'none'/);
  assert.ok(out.includes("<title>x</title>")); // the rest of the page is untouched
});

test("the page's own scripts and styles carry a stamp, so a reinstalled version is not read from the cache", () => {
  const page = '<head></head><link rel="stylesheet" href="style.css"><script src="vendor/cytoscape.min.js"></script><script src="app.js"></script>';
  const out = fullPageHtml(page, "b", "c", "1735600000");
  assert.ok(out.includes('href="style.css?v=1735600000"'));
  assert.ok(out.includes('src="vendor/cytoscape.min.js?v=1735600000"'));
  assert.ok(out.includes('src="app.js?v=1735600000"'));
  assert.equal(fullPageHtml(page, "b", "c"), fullPageHtml(page, "b", "c", "")); // no stamp: paths unchanged
  assert.ok(fullPageHtml(page, "b", "c").includes('src="app.js"'));
});
