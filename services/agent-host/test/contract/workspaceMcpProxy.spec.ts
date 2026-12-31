/**
 * The workspace-MCP proxy: the agent's stable per-server URL, resolved per request to the
 * server's pod IP and manifest port, behind the conversation token.
 */

import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterEach, describe, expect, it, vi } from "vitest";

import { createWorkspaceMcpProxy, type WorkspaceMcpProxyDeps } from "../../src/agent/workspaceMcpProxy.js";
import type { McpServerDescriptor } from "../../src/agent/mcpServerRegistry.js";

const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => new Promise<void>((r) => s.close(() => r()))));
});

async function listen(handler: Parameters<typeof createServer>[0]): Promise<number> {
  const s = createServer(handler);
  servers.push(s);
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  return (s.address() as AddressInfo).port;
}

async function closedPort(): Promise<number> {
  const s = createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  const { port } = s.address() as AddressInfo;
  await new Promise<void>((r) => s.close(() => r()));
  return port;
}

const desc = (port: number, over: Partial<McpServerDescriptor> = {}): McpServerDescriptor => ({
  name: "alpha",
  displayName: "alpha",
  description: "",
  port,
  path: "/mcp",
  unit: "mcp-alpha",
  autoStart: true,
  ...over,
});

/** A front server running the proxy, as the management router mounts it. */
async function front(over: Partial<WorkspaceMcpProxyDeps> & { port?: number } = {}) {
  const deps: WorkspaceMcpProxyDeps = {
    baseUrl: "http://agent-host",
    resolveConversation: (req: IncomingMessage) => (req.headers.authorization === "Bearer good" ? "conv-1" : undefined),
    serverFor: vi.fn((_c: string, name: string) => (name === "alpha" ? desc(over.port ?? 1) : null)),
    podIPFor: vi.fn(() => "127.0.0.1"),
    failed: vi.fn(),
    ...over,
  };
  const proxy = createWorkspaceMcpProxy(deps);
  const port = await listen((req, res) => {
    const name = decodeURIComponent((req.url ?? "").split("/").pop() ?? "");
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => void proxy.handle(req, res, raw ? JSON.parse(raw) : undefined, name));
  });
  return { url: (name: string) => `http://127.0.0.1:${port}/workspace-mcp/${name}`, deps, proxy };
}

const auth = { authorization: "Bearer good", "content-type": "application/json" };

describe("workspace MCP proxy", () => {
  it("advertises a stable URL per server name", () => {
    const proxy = createWorkspaceMcpProxy({
      baseUrl: "http://127.0.0.1:8080/",
      resolveConversation: () => undefined,
      serverFor: () => null,
      podIPFor: () => undefined,
      failed: () => {},
    });
    expect(proxy.urlFor("alpha")).toBe("http://127.0.0.1:8080/workspace-mcp/alpha");
  });

  it("refuses a caller without a valid conversation token", async () => {
    const f = await front();
    const res = await fetch(f.url("alpha"), { method: "POST", body: "{}" });
    expect(res.status).toBe(401);
    expect(f.deps.serverFor).not.toHaveBeenCalled();
  });

  it("404s a server this workspace does not declare", async () => {
    const f = await front();
    const res = await fetch(f.url("nope"), { method: "POST", headers: auth, body: "{}" });
    expect(res.status).toBe(404);
    expect(await res.text()).toContain("nope");
  });

  it("forwards to the manifest's port and path, without the agent's credential", async () => {
    const seen: { path?: string; auth?: string; session?: string; body?: string } = {};
    const upstream = await listen((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        Object.assign(seen, { path: req.url, auth: req.headers.authorization, session: req.headers["mcp-session-id"], body });
        res.setHeader("content-type", "application/json");
        res.setHeader("mcp-session-id", "s-2");
        res.end('{"jsonrpc":"2.0","id":1,"result":{}}');
      });
    });
    const f = await front({ port: upstream, serverFor: () => desc(upstream, { path: "/custom" }) });
    const res = await fetch(f.url("alpha"), {
      method: "POST",
      headers: { ...auth, "mcp-session-id": "s-1" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("mcp-session-id")).toBe("s-2");
    expect(await res.json()).toEqual({ jsonrpc: "2.0", id: 1, result: {} });
    expect(seen.path).toBe("/custom");
    expect(seen.auth, "the conversation token is for the proxy, not the server").toBeUndefined();
    expect(seen.session).toBe("s-1");
    expect(JSON.parse(seen.body ?? "")).toMatchObject({ method: "tools/list" });
  });

  it("streams an SSE response instead of buffering it", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const upstream = await listen((_req, res) => {
      res.setHeader("content-type", "text/event-stream");
      res.write("data: first\n\n");
      void gate.then(() => res.end("data: second\n\n"));
    });
    const f = await front({ port: upstream });
    const res = await fetch(f.url("alpha"), { method: "POST", headers: auth, body: "{}" });
    const reader = res.body!.getReader();
    const first = new TextDecoder().decode((await reader.read()).value);
    expect(first, "the first event arrives before the upstream finishes").toContain("first");
    release();
    let rest = "";
    for (let r = await reader.read(); !r.done; r = await reader.read()) rest += new TextDecoder().decode(r.value);
    expect(rest).toContain("second");
  });

  it("closes the upstream stream when the agent disconnects", async () => {
    // An MCP client's GET stream stays open until the client leaves.
    let upstreamClosed!: () => void;
    const closed = new Promise<void>((r) => (upstreamClosed = r));
    const upstream = await listen((req, res) => {
      res.setHeader("content-type", "text/event-stream");
      res.write(": open\n\n");
      req.socket.on("close", upstreamClosed);
    });
    const f = await front({ port: upstream });
    const ac = new AbortController();
    const res = await fetch(f.url("alpha"), { method: "GET", headers: auth, signal: ac.signal });
    await res.body!.getReader().read();
    ac.abort();
    await closed;
  });

  it("502s an unreachable server with the reason, and reports the failure", async () => {
    const f = await front({ port: await closedPort() });
    const res = await fetch(f.url("alpha"), { method: "POST", headers: auth, body: "{}" });
    expect(res.status).toBe(502);
    expect(await res.text()).toContain("ECONNREFUSED");
    expect(f.deps.failed).toHaveBeenCalledWith("conv-1");
  });

  it("gives a hung pod 1 s to answer a handshake", async () => {
    // Accepts the request and never answers.
    const upstream = await listen(() => {});
    const f = await front({ port: upstream });
    const t0 = Date.now();
    const res = await fetch(f.url("alpha"), {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }),
    });
    expect(res.status).toBe(502);
    expect(await res.text()).toContain("no answer within 1000 ms");
    expect(Date.now() - t0).toBeLessThan(2_000);
    expect(f.deps.failed).toHaveBeenCalledWith("conv-1");
  });

  it("waits as long as a tool call takes", async () => {
    const upstream = await listen((_req, res) => void setTimeout(() => res.end("{}"), 1_300));
    const f = await front({ port: upstream });
    const res = await fetch(f.url("alpha"), {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call" }),
    });
    expect(res.status).toBe(200);
  });

  it("503s at once when the workspace is not ready", async () => {
    const f = await front({ podIPFor: () => undefined });
    const res = await fetch(f.url("alpha"), { method: "POST", headers: auth, body: "{}" });
    expect(res.status).toBe(503);
    expect(await res.text()).toContain("not ready");
    expect(f.deps.serverFor).not.toHaveBeenCalled();
  });

  it("503s while the workspace's servers have never been read", async () => {
    const f = await front({ serverFor: () => undefined });
    const res = await fetch(f.url("alpha"), { method: "POST", headers: auth, body: "{}" });
    expect(res.status).toBe(503);
    expect(await res.text()).toContain("not known yet");
  });
});
