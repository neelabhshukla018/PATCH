import http from "node:http";
import {
  HEALTH_CHECK_INTERVAL_MS,
  HEALTH_CHECK_REQUEST_TIMEOUT_MS,
  PREVIEW_HOST,
} from "@/lib/agent/preview/preview-types";

export interface HttpProbeResult {
  reachable: boolean;
  statusCode: number | null;
}

/**
 * Performs a single loopback HTTP GET health probe against the preview server.
 * Any HTTP response (including 404/500 from an app route) proves the HTTP server
 * socket is accepting connections and responding.
 */
export function probePreviewHttp(
  port: number,
  options?: { host?: string; timeoutMs?: number; path?: string }
): Promise<HttpProbeResult> {
  const host = options?.host ?? PREVIEW_HOST;
  const timeoutMs = options?.timeoutMs ?? HEALTH_CHECK_REQUEST_TIMEOUT_MS;
  const reqPath = options?.path ?? "/";

  return new Promise((resolve) => {
    let settled = false;
    const done = (result: HttpProbeResult) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const req = http.request(
      {
        hostname: host,
        port,
        path: reqPath,
        method: "GET",
        timeout: timeoutMs,
        headers: {
          Accept: "text/html,*/*;q=0.8",
          "User-Agent": "PATCH-Preview-HealthCheck/1.0",
        },
      },
      (res) => {
        res.resume();
        done({ reachable: true, statusCode: res.statusCode ?? null });
      }
    );

    req.on("timeout", () => {
      req.destroy();
      done({ reachable: false, statusCode: null });
    });

    req.on("error", () => {
      done({ reachable: false, statusCode: null });
    });

    req.end();
  });
}

export interface WaitForReadinessOptions {
  port: number;
  host?: string;
  timeoutMs: number;
  intervalMs?: number;
  isProcessAlive: () => boolean;
  hasLogReadinessHint?: () => boolean;
  abortSignal?: AbortSignal;
  probe?: (port: number, host: string) => Promise<HttpProbeResult>;
}

export type ReadinessResult =
  | { ready: true; statusCode: number | null; viaLogHint: boolean; elapsedMs: number }
  | { ready: false; reason: "exited" | "aborted" | "timeout"; elapsedMs: number };

/**
 * Waits until the preview server accepts HTTP requests on its allocated port.
 * Fails fast if the process exits or is stopped before becoming ready.
 */
export async function waitForServerReadiness(
  options: WaitForReadinessOptions
): Promise<ReadinessResult> {
  const startedAt = Date.now();
  const host = options.host ?? PREVIEW_HOST;
  const intervalMs = options.intervalMs ?? HEALTH_CHECK_INTERVAL_MS;
  const probe =
    options.probe ?? ((p, h) => probePreviewHttp(p, { host: h }));

  while (true) {
    if (options.abortSignal?.aborted) {
      return { ready: false, reason: "aborted", elapsedMs: Date.now() - startedAt };
    }
    if (!options.isProcessAlive()) {
      return { ready: false, reason: "exited", elapsedMs: Date.now() - startedAt };
    }

    const result = await probe(options.port, host);
    if (result.reachable) {
      return {
        ready: true,
        statusCode: result.statusCode,
        viaLogHint: Boolean(options.hasLogReadinessHint?.()),
        elapsedMs: Date.now() - startedAt,
      };
    }

    if (Date.now() - startedAt >= options.timeoutMs) {
      return { ready: false, reason: "timeout", elapsedMs: Date.now() - startedAt };
    }

    const waitMs = options.hasLogReadinessHint?.()
      ? Math.min(100, intervalMs)
      : intervalMs;

    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, waitMs);
      timer.unref?.();
    });
  }
}
