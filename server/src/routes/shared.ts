import { Router, type Request, type Response } from "express";
import { timingSafeEqual } from "node:crypto";
import type { StorageProvider, StorageResolver } from "../services/storage";
import type { ShareRegistry } from "../services/share-registry";
import type { ShareSnapshotStore } from "../services/share-snapshot-store";
import type { ResolveOwnerStorage } from "../services/trip-access";
import {
  createSharePreviewRateLimiter,
  createShareLinkRateLimiter,
} from "../middleware/rate-limit";

/**
 * Constant-time string compare used for the share-token lookup below.
 * `===` on JS strings short-circuits at the first mismatched character,
 * which leaks a per-character timing signal — meaningful for legacy
 * tokens issued before commit #155 swapped `generateShareToken` to
 * `crypto.randomBytes` (those tokens are only ~40 bits, and a timing
 * oracle would cut a brute force from "infeasible" down to "scriptable
 * over a weekend"). Rate-limiting is the primary mitigation, but the
 * compare itself should also not leak.
 */
function tokensEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  const aBuf = Buffer.from(a);
  const bBuf = Buffer.from(b);
  // Equal lengths verified above, so timingSafeEqual won't throw.
  return timingSafeEqual(aBuf, bBuf);
}

export interface SharedRoutesOptions {
  resolveStorage: StorageResolver | StorageProvider;
  shareRegistry?: ShareRegistry;
  /**
   * Builds a `StorageProvider` scoped to a given owner-userId. Used
   * to load a shared trip from the owner's Postgres rows on behalf of
   * an unauthenticated /shared/:token request — the registry hands us
   * the ownerUserId for the token; this resolver constructs the
   * matching SupabaseStorage. Returns null when the owner is unknown
   * (memory mode: the test suite injects its own resolver; otherwise
   * the fallback `async () => null` from `app.ts` means we route to
   * the request-level storage).
   */
  resolveOwnerStorage?: ResolveOwnerStorage;
  /**
   * Source for `GET /:token/preview` (unfurl title + date range). When
   * absent the preview route always answers 404.
   */
  shareSnapshotStore?: ShareSnapshotStore;
}

/**
 * Public routes for accessing shared trips (no auth required).
 */
export function createSharedRoutes(options: SharedRoutesOptions): Router {
  const { resolveStorage, shareRegistry, resolveOwnerStorage, shareSnapshotStore } =
    options;

  // Support both a resolver function and a direct storage instance.
  const getStorage: StorageResolver =
    typeof resolveStorage === "function"
      ? resolveStorage
      : () => resolveStorage;

  const router = Router();
  // Single instance so the in-memory counter is shared across requests.
  const shareLinkRateLimit = createShareLinkRateLimiter();
  const sharePreviewRateLimit = createSharePreviewRateLimiter();

  /**
   * GET /shared/:token/preview
   * Title + date range for the share page's Open Graph card. Called
   * server-side by the web app's `generateMetadata`, so link-preview
   * crawlers get a per-trip card. Returns only what the card shows.
   *
   * IO: the in-memory ShareRegistry screens out unknown tokens first, so
   * junk or revoked tokens never reach Postgres. Known tokens cost one
   * primary-key lookup on `share_snapshots`.
   */
  router.get(
    "/:token/preview",
    sharePreviewRateLimit,
    async (req: Request, res: Response) => {
      const token = req.params.token as string;
      // In memory-mode dev nothing is registered (there's no signed-in
      // owner), so only screen when the snapshots are in Postgres.
      const screenedOut =
        shareSnapshotStore?.isPersistent &&
        shareRegistry &&
        !shareRegistry.lookup(token);
      if (!shareSnapshotStore || screenedOut) {
        res.status(404).json({ error: "Shared trip not found" });
        return;
      }
      try {
        const snapshot = await shareSnapshotStore.get(token);
        if (!snapshot) {
          res.status(404).json({ error: "Shared trip not found" });
          return;
        }
        // Crawlers and the web app can reuse this briefly; titles rarely
        // change and a stale card for a few minutes is harmless.
        res.set("Cache-Control", "public, max-age=300");
        res.json(snapshot);
      } catch (err) {
        console.warn(
          `[shared/${token.slice(0, 6)}…] preview lookup failed:`,
          err instanceof Error ? err.message : err,
        );
        res.status(503).json({ error: "Preview unavailable" });
      }
    },
  );

  router.get("/:token", shareLinkRateLimit, async (req: Request, res: Response) => {
    const token = req.params.token as string;
    // Short prefix-only marker for the log lines so we can correlate
    // events without leaking full share tokens to logs.
    const tokenLabel = `${token.slice(0, 6)}…`;

    let storage: StorageProvider;
    let registryHit = false;

    if (shareRegistry) {
      const entry = shareRegistry.lookup(token);
      if (entry) {
        registryHit = true;
        const ownerStorage = resolveOwnerStorage
          ? await resolveOwnerStorage(entry.ownerUserId)
          : null;
        if (ownerStorage) {
          storage = ownerStorage;
        } else {
          // No owner storage available — likely memory-mode dev /
          // tests where the resolver returns null and the in-memory
          // storage holds every trip regardless of owner. Fall
          // through to the request-level storage so dev mode
          // continues to work.
          try {
            storage = getStorage(req);
          } catch (err) {
            console.warn(
              `[shared/${tokenLabel}] registry hit for owner=${entry.ownerUserId} but ownerStorage unavailable:`,
              err instanceof Error ? err.message : err,
            );
            res.status(503).json({
              error: "Shared trip unavailable",
              reason: "owner-storage-unavailable",
            });
            return;
          }
        }
      } else {
        // ShareRegistry is durable (Postgres `trip_shares` in the
        // production path), so a registry miss means the token
        // doesn't exist. Fall through to the request-level storage
        // for the dev-mode in-memory path; in production this is
        // effectively a 404.
        try {
          storage = getStorage(req);
        } catch {
          // Anonymous viewer hit a token that isn't in the registry —
          // the registry is durable in production, so this is just a
          // 404. The request-storage resolve failure is expected here
          // (no auth on /shared routes), not a config error.
          console.log(
            `[shared/${tokenLabel}] share token not found (anonymous viewer)`,
          );
          res.status(404).json({
            error: "Shared trip not found",
            reason: "registry-miss",
          });
          return;
        }
      }
    } else {
      // Development mode — use the shared in-memory storage.
      try {
        storage = getStorage(req);
      } catch (err) {
        console.warn(
          `[shared/${tokenLabel}] dev-mode storage resolve failed:`,
          err instanceof Error ? err.message : err,
        );
        res.status(404).json({
          error: "Shared trip not found",
          reason: "no-storage",
        });
        return;
      }
    }

    let trips;
    try {
      trips = await storage.listTrips();
    } catch (err) {
      console.warn(
        `[shared/${tokenLabel}] storage.listTrips() failed:`,
        err instanceof Error ? err.message : err,
      );
      res.status(404).json({
        error: "Shared trip not found",
        reason: "storage-error",
      });
      return;
    }

    let foundTrip = null;
    let foundShare = null;

    for (const trip of trips) {
      const share = trip.shares.find((s) => tokensEqual(s.shareToken, token));
      if (share) {
        foundTrip = trip;
        foundShare = share;
        break;
      }
    }

    if (!foundTrip || !foundShare) {
      console.warn(
        `[shared/${tokenLabel}] no trip in storage carries this token (registryHit=${registryHit}, trips scanned=${trips.length})`,
      );
      res.status(404).json({
        error: "Shared trip not found",
        reason: registryHit ? "trip-missing" : "registry-miss",
      });
      return;
    }

    // Check expiration
    if (
      foundShare.expiresAt &&
      new Date(foundShare.expiresAt) < new Date()
    ) {
      res.status(410).json({ error: "Share link has expired" });
      return;
    }

    // Filter out costs and todos based on share settings
    const result = {
      id: foundTrip.id,
      title: foundTrip.title,
      startDate: foundTrip.startDate,
      endDate: foundTrip.endDate,
      status: foundTrip.status,
      days: foundTrip.days.map((day) => ({
        ...day,
        segments: day.segments.map((seg) => ({
          ...seg,
          cost: foundShare!.showCosts ? seg.cost : undefined,
        })),
      })),
      todos: foundShare.showTodos ? foundTrip.todos : [],
      // Places carry no cost / personal-task data, so they ride the
      // share's general read access. Public link viewers see the list.
      places: foundTrip.places ?? [],
      permission: foundShare.permission,
    };

    res.json(result);
  });

  return router;
}
