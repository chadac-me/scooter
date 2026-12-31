/**
 * The workspace-MCP proxy, how the agent reaches MCP servers declared in its own pod
 * (`mcpServers.<name>`). The agent connects to a stable agent-host URL per server
 * with its conversation token; each request is resolved to the server's current pod
 * IP and port, so neither a suspend/resume nor a renumbered port changes the URL the
 * session holds. Responses are streamed, never buffered. It reads cached state only.
 */

import type { IncomingMessage, ServerResponse } from "node:http";

import { describeError, formatError, logger } from "../log.js";
import type { McpServerDescriptor } from "./mcpServerRegistry.js";

const log = logger("workspace-mcp-proxy");

export interface WorkspaceMcpProxy {
  /** Handle a request the agent made for server `name`. */
  handle(req: IncomingMessage, res: ServerResponse, body: unknown, name: string): Promise<void>;
  /** The URL to advertise to the agent for server `name`. */
  urlFor(name: string): string;
}

export interface WorkspaceMcpProxyDeps {
  /** The agent-host's own base URL as the agent reaches it. */
  baseUrl: string;
  /** Resolve and verify the caller's conversation token to a conversation id, or undefined. */
  resolveConversation(req: IncomingMessage): string | undefined;
  /** Last known server; null if undeclared, undefined if never read. */
  serverFor(conversationId: string, name: string): McpServerDescriptor | null | undefined;
  /** The pod's IP, only while the workspace is ready. */
  podIPFor(conversationId: string): string | undefined;
  /** An upstream call failed. */
  failed(conversationId: string): void;
}

/** goose's session start waits on the handshake, so bound it. */
export const HANDSHAKE_DEADLINE_MS = 1_000;

/** What an agent sends while loading a server. */
const HANDSHAKE = new Set(["initialize", "notifications/initialized", "tools/list", "ping"]);

const isHandshake = (body: unknown): boolean => {
  const msgs = Array.isArray(body) ? body : [body];
  return msgs.length > 0 && msgs.every((m) => HANDSHAKE.has((m as { method?: unknown } | null)?.method as string));
};

/** Hop-by-hop headers, and the agent's credential meant for this proxy. */
const DROP = new Set([
  "host",
  "connection",
  "keep-alive",
  "transfer-encoding",
  "te",
  "trailer",
  "upgrade",
  "content-length",
  "authorization",
]);

export function createWorkspaceMcpProxy(deps: WorkspaceMcpProxyDeps): WorkspaceMcpProxy {
  const fail = (res: ServerResponse, status: number, message: string) => {
    res.statusCode = status;
    res.end(message);
  };

  return {
    urlFor(name) {
      return `${deps.baseUrl.replace(/\/$/, "")}/workspace-mcp/${encodeURIComponent(name)}`;
    },

    async handle(req, res, body, name) {
      const conversationId = deps.resolveConversation(req);
      if (!conversationId) return fail(res, 401, "missing or invalid conversation token");

      const podIP = deps.podIPFor(conversationId);
      if (!podIP) return fail(res, 503, "the workspace is not ready");
      const server = deps.serverFor(conversationId, name);
      if (server === undefined) return fail(res, 503, "the workspace's MCP servers are not known yet");
      if (!server) return fail(res, 404, `no MCP server named ${JSON.stringify(name)} is declared in this workspace`);

      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(req.headers)) {
        if (DROP.has(k.toLowerCase())) continue;
        if (typeof v === "string") headers[k] = v;
        else if (Array.isArray(v)) headers[k] = v.join(", ");
      }
      const upstream = `http://${podIP}:${server.port}${server.path}`;
      // An agent leaving an SSE stream must not leave it open upstream.
      const gone = new AbortController();
      res.on("close", () => gone.abort());
      // Bounds the wait for headers, not the stream.
      const late = new AbortController();
      const deadline = isHandshake(body) ? setTimeout(() => late.abort(), HANDSHAKE_DEADLINE_MS) : undefined;
      let upstreamRes: Response;
      try {
        // turn-path: deadline
        upstreamRes = await fetch(upstream, {
          method: req.method ?? "POST",
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.any([gone.signal, late.signal]),
        });
      } catch (err) {
        if (gone.signal.aborted) return;
        // The pod or port may have moved.
        deps.failed(conversationId);
        log.warn("could not reach a workspace MCP server", {
          conversation_id: conversationId,
          server: name,
          upstream,
          error: formatError(err),
        });
        const why = late.signal.aborted ? `no answer within ${HANDSHAKE_DEADLINE_MS} ms` : describeError(err);
        return fail(res, 502, `could not reach workspace MCP server ${JSON.stringify(name)}: ${why}`);
      } finally {
        clearTimeout(deadline);
      }

      res.statusCode = upstreamRes.status;
      upstreamRes.headers.forEach((value, key) => {
        // Node re-chunks the body; copying these would corrupt it.
        const k = key.toLowerCase();
        if (k === "content-length" || k === "transfer-encoding") return;
        res.setHeader(key, value);
      });
      const stream = upstreamRes.body;
      if (!stream) return void res.end();
      // Streamed: buffering would hold SSE results until the end.
      const reader = stream.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          res.write(Buffer.from(value));
        }
      } catch (err) {
        if (gone.signal.aborted) return;
        log.warn("workspace MCP response stream failed mid-flight", {
          conversation_id: conversationId,
          server: name,
          error: formatError(err),
        });
      } finally {
        res.end();
      }
    },
  };
}
