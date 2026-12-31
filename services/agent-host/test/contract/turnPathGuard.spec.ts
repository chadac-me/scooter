/**
 * The turn path never calls a workspace primitive directly. Only
 * agent/workspaceAvailability.ts may; elsewhere a call must be `void`ed under a
 * `// turn-path: background` comment, or carry a `signal` under `// turn-path: deadline`.
 */

import { readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";
import { describe, expect, it } from "vitest";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "../../src");

/** Each turn-path module, and the function to scan in it (the whole file when unset). */
const TURN_PATH: { file: string; within?: string }[] = [
  { file: join(SRC, "bridge.ts") },
  { file: join(SRC, "index.ts"), within: "makeBridge" },
  { file: join(SRC, "agent/skillProviders.ts") },
  { file: join(SRC, "agent/workspaceMcpProxy.ts") },
  { file: join(SRC, "agent/mcpServerRegistry.ts") },
  { file: join(SRC, "acp/client.ts") },
  { file: join(SRC, "../../claude-sdk-provider/src/sdkClient.ts") },
];

const PRIMITIVES = new Set(["connectWorkspace", "resolvePodTarget", "workspacePodReady", "waitForWorkspacePod"]);

const isPodUrl = (text: string) => /pod_?ip/i.test(text);

/** Violations in `source`, as "file:line: reason". */
function scanTurnPath(fileName: string, source: string, within?: string): string[] {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const lines = source.split("\n");
  const out: string[] = [];
  const at = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line;
  const report = (n: ts.Node, why: string) => out.push(`${fileName}:${at(n) + 1}: ${why}`);
  const marker = (n: ts.Node) => /\/\/\s*turn-path:\s*(\w+)/.exec(lines[at(n) - 1] ?? "")?.[1];

  // Initializers by name, so `fetch(url)` can see how `url` was built.
  const inits = new Map<string, string>();
  const collect = (n: ts.Node): void => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) inits.set(n.name.text, n.initializer.getText(sf));
    ts.forEachChild(n, collect);
  };
  collect(sf);

  const voided = (n: ts.Node) => {
    let p = n.parent;
    while (p && (ts.isParenthesizedExpression(p) || ts.isPropertyAccessExpression(p) || ts.isCallExpression(p))) p = p.parent;
    return !!p && ts.isVoidExpression(p);
  };
  const hasSignal = (call: ts.CallExpression) =>
    call.arguments.some((a) => ts.isObjectLiteralExpression(a) && a.properties.some((p) => p.name?.getText(sf) === "signal"));

  const check = (call: ts.CallExpression, what: string) => {
    const m = marker(call);
    if (m === "background" && voided(call)) return;
    if (m === "deadline" && hasSignal(call)) return;
    if (m === "background") return report(call, `${what} under turn-path: background is not voided`);
    if (m === "deadline") return report(call, `${what} under turn-path: deadline has no signal`);
    report(call, `${what} on the turn path`);
  };

  const visit = (n: ts.Node): void => {
    if (ts.isIdentifier(n) && n.text === "CoreV1Api") report(n, "CoreV1Api on the turn path");
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
      const name = n.expression.text;
      if (PRIMITIVES.has(name)) check(n, name);
      if (name === "fetch" && n.arguments[0]) {
        const arg = n.arguments[0];
        const text = ts.isIdentifier(arg) ? (inits.get(arg.text) ?? arg.text) : arg.getText(sf);
        if (isPodUrl(text)) check(n, "fetch to a pod IP");
      }
    }
    ts.forEachChild(n, visit);
  };

  if (!within) {
    visit(sf);
    return out;
  }
  let found = false;
  const find = (n: ts.Node): void => {
    if (ts.isFunctionDeclaration(n) && n.name?.text === within) {
      found = true;
      visit(n);
      return;
    }
    ts.forEachChild(n, find);
  };
  find(sf);
  if (!found) out.push(`${fileName}: no function named ${within}`);
  return out;
}

describe("the turn path calls no workspace primitive", () => {
  for (const { file, within } of TURN_PATH) {
    it(`${relative(SRC, file)}${within ? `#${within}` : ""}`, () => {
      expect(scanTurnPath(file, readFileSync(file, "utf8"), within)).toEqual([]);
    });
  }
});

describe("scanTurnPath", () => {
  const scan = (src: string) => scanTurnPath("x.ts", src);

  it("flags a primitive, CoreV1Api and a fetch to a pod IP", () => {
    expect(
      scan(`async function f(podIP: string) {
  await connectWorkspace(ref);
  const api = kc.makeApiClient(CoreV1Api);
  const url = \`http://\${podIP}:80/\`;
  await fetch(url);
}`),
    ).toEqual([
      "x.ts:2: connectWorkspace on the turn path",
      "x.ts:3: CoreV1Api on the turn path",
      "x.ts:5: fetch to a pod IP on the turn path",
    ]);
  });

  it("lets a background comment through only for a voided call", () => {
    expect(
      scan(`async function f() {
  // turn-path: background
  void connectWorkspace(ref).then(() => {});
  // turn-path: background
  await connectWorkspace(ref);
}`),
    ).toEqual(["x.ts:5: connectWorkspace under turn-path: background is not voided"]);
  });

  it("lets a deadline comment through only for a fetch with a signal", () => {
    expect(
      scan(`async function f(podIP: string) {
  // turn-path: deadline
  await fetch(\`http://\${podIP}/\`, { signal });
  // turn-path: deadline
  await fetch(\`http://\${podIP}/\`);
}`),
    ).toEqual(["x.ts:5: fetch to a pod IP under turn-path: deadline has no signal"]);
  });

  it("scans only the named function when asked", () => {
    const src = `function makeBridge() { return 1; }\nasync function other() { await waitForWorkspacePod(sb); }`;
    expect(scanTurnPath("x.ts", src, "makeBridge")).toEqual([]);
    expect(scanTurnPath("x.ts", src, "missing")).toEqual(["x.ts: no function named missing"]);
  });
});
