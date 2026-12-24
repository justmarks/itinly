/**
 * HTTP surface of the MCP connector:
 *
 *   GET  /.well-known/oauth-protected-resource[/mcp]  — tells the client
 *        that Supabase is the authorization server (RFC 9728).
 *   POST /mcp  — stateless Streamable HTTP. Requires a token issued by
 *        Supabase's OAuth 2.1 server.
 *
 * First-party web session tokens are rejected here, and OAuth tokens are
 * rejected by `requireAuth` everywhere else.
 */
import { Router, type Request, type Response, type NextFunction } from "express";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { SupabaseJwtValidator } from "../services/supabase-auth";
import type { StorageProvider } from "../services/storage";
import type { ShareRegistry } from "../services/share-registry";
import type { ResolveOwnerStorage } from "../services/trip-access";
import { createMcpRateLimiter } from "../middleware/rate-limit";
import { debugAuth } from "../utils/debug-log";
import { createItinlyMcpServer } from "./server";

export interface McpRouterOptions {
  /** Exact public URL of the endpoint, ending in `/mcp`. */
  publicUrl: string;
  supabaseUrl: string;
  validateToken: SupabaseJwtValidator;
  resolveStorageForUser: (userId: string) => StorageProvider;
  shareRegistry?: ShareRegistry;
  resolveOwnerStorage?: ResolveOwnerStorage;
}

export function createMcpRouter(options: McpRouterOptions): Router {
  const url = new URL(options.publicUrl);
  if (url.pathname !== "/mcp" || url.search || url.hash) {
    throw new Error("MCP_PUBLIC_URL must be the server's public origin followed by /mcp");
  }
  const metadataUrl = `${url.origin}/.well-known/oauth-protected-resource/mcp`;
  const metadata = {
    resource: options.publicUrl,
    authorization_servers: [`${options.supabaseUrl.replace(/\/+$/, "")}/auth/v1`],
    bearer_methods_supported: ["header"],
    resource_name: "itinly",
  };

  const router = Router();

  router.get(
    [
      "/.well-known/oauth-protected-resource",
      "/.well-known/oauth-protected-resource/mcp",
    ],
    (_req, res) => {
      res.json(metadata);
    },
  );

  async function requireOAuthToken(req: Request, res: Response, next: NextFunction) {
    const header = req.headers.authorization;
    if (header?.startsWith("Bearer ")) {
      try {
        const claims = await options.validateToken(header.slice(7));
        if (claims.clientId) {
          req.userId = claims.sub;
          req.userEmail = claims.email;
          return next();
        }
        debugAuth("[auth] /mcp rejected a non-OAuth session token");
      } catch (err) {
        debugAuth("[auth] /mcp rejected token:", err instanceof Error ? err.message : err);
      }
    }
    // The `resource_metadata` pointer is what starts Claude's sign-in flow.
    res
      .status(401)
      .set("WWW-Authenticate", `Bearer resource_metadata="${metadataUrl}"`)
      .json({ error: "Missing or invalid access token" });
  }

  router.post(
    "/mcp",
    requireOAuthToken,
    createMcpRateLimiter(),
    async (req: Request, res: Response) => {
      const server = createItinlyMcpServer({
        userId: req.userId!,
        userEmail: req.userEmail,
        storage: options.resolveStorageForUser(req.userId!),
        shareRegistry: options.shareRegistry,
        resolveOwnerStorage: options.resolveOwnerStorage,
      });
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      res.on("close", () => {
        void transport.close();
        void server.close();
      });
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    },
  );

  // No sessions, so there's no stream to open (GET) or end (DELETE).
  router.all("/mcp", requireOAuthToken, (_req, res) => {
    res.status(405).set("Allow", "POST").json({ error: "Method not allowed" });
  });

  return router;
}
