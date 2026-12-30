// package.json promises that VS Code reads before any code runs: where the extension lives and where its view is.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as path from "node:path";
import test from "node:test";

const root = path.join(__dirname, "..", "..");
const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));

test("runs where the files are, so the analyzer can read them in WSL and remote windows", () => {
  assert.deepEqual(pkg.extensionKind, ["workspace"]);
});

test("has its own icon in the activity bar, and the impact view lives there", () => {
  const bar = pkg.contributes.viewsContainers.activitybar;
  assert.deepEqual(bar.map((c: { id: string }) => c.id), ["pyflow"]);
  assert.ok(readFileSync(path.join(root, bar[0].icon), "utf8").includes("<svg"));
  assert.deepEqual(Object.keys(pkg.contributes.views), ["pyflow"]);
  const view = pkg.contributes.views.pyflow[0];
  assert.equal(view.id, "pyflow.impact");
  assert.equal(view.when, undefined);              // always there, not only after a first result
});

test("the empty view says what to do and has a button for it, in both languages", () => {
  for (const file of ["package.nls.json", "package.nls.zh-tw.json"]) {
    const text = JSON.parse(readFileSync(path.join(root, file), "utf8"))["view.welcome"];
    assert.ok(text.includes("(command:pyflow.showImpact)"), file);
    assert.ok(text.includes("(command:pyflow.godeye)"), file); // the whole project, zoomed out
  }
});
