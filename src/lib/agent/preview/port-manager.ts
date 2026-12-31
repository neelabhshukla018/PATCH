import net from "node:net";
import { PREVIEW_HOST, PreviewError } from "@/lib/agent/preview/preview-types";

const FALLBACK_PORT_START = 4100;
const FALLBACK_PORT_END = 4999;

export interface PortProbeOptions {
  host?: string;
  isPortAvailable?: (port: number, host: string) => Promise<boolean>;
}

/**
 * Checks whether a TCP port can be bound on the given loopback host without
 * colliding with an existing listener on IPv4 (`127.0.0.1` / `0.0.0.0`) or
 * IPv6 (`::1` / `::`).
 *
 * On Windows, binding specifically to `127.0.0.1:3000` can succeed even when
 * another server (such as the host PATCH Next.js dev server) is already
 * listening on `[::]:3000`. Checking both bindability and active TCP reachability
 * prevents preview servers from colliding with the host app.
 */
function canBindPort(port: number, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once("error", () => {
      resolve(false);
    });
    server.once("listening", () => {
      server.close(() => {
        resolve(true);
      });
    });
    try {
      server.listen({ port, host, exclusive: true });
    } catch {
      resolve(false);
    }
  });
}

function isTcpPortReachable(port: number, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.createConnection({ port, host });
    const done = (reachable: boolean) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(reachable);
    };
    socket.setTimeout(250, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}

export async function checkLoopbackPortAvailable(
  port: number,
  host: string = PREVIEW_HOST
): Promise<boolean> {
  // First verify nothing is already accepting connections on IPv4 or IPv6 loopback
  const [v4Busy, v6Busy] = await Promise.all([
    isTcpPortReachable(port, host),
    host === "127.0.0.1" ? isTcpPortReachable(port, "::1") : Promise.resolve(false),
  ]);
  if (v4Busy || v6Busy) {
    return false;
  }

  // Then verify we can exclusively bind on IPv4 loopback (and wildcard if applicable)
  const v4Bindable = await canBindPort(port, host);
  if (!v4Bindable) {
    return false;
  }
  if (host === "127.0.0.1") {
    const v6Bindable = await canBindPort(port, "::1");
    if (!v6Bindable) {
      return false;
    }
  }

  return true;
}

function getHostAppPort(): number | null {
  const raw = process.env.PORT?.trim();
  if (raw) {
    const parsed = Number.parseInt(raw, 10);
    if (Number.isInteger(parsed) && parsed > 0 && parsed <= 65535) {
      return parsed;
    }
  }
  return 3000;
}

/**
 * Manages safe loopback port allocation for persistent PATCH preview servers.
 * Prevents collisions with both other active PATCH servers and host services.
 */
export class PreviewPortManager {
  private readonly reservedPorts = new Map<number, string>(); // port -> projectId

  getReservedPortForProject(projectId: string): number | null {
    for (const [port, owner] of this.reservedPorts.entries()) {
      if (owner === projectId) return port;
    }
    return null;
  }

  isReserved(port: number): boolean {
    return this.reservedPorts.has(port);
  }

  releasePort(port: number | null | undefined, projectId?: string): void {
    if (!port) return;
    const owner = this.reservedPorts.get(port);
    if (!owner) return;
    if (!projectId || owner === projectId) {
      this.reservedPorts.delete(port);
    }
  }

  releaseProjectPorts(projectId: string): void {
    for (const [port, owner] of this.reservedPorts.entries()) {
      if (owner === projectId) {
        this.reservedPorts.delete(port);
      }
    }
  }

  /**
   * Reserves an available port for `projectId`.
   * Checks the preferred default port first, then the framework range, then a
   * safe fallback range. Never exposes arbitrary host services.
   */
  async allocatePort(
    projectId: string,
    preferredPort: number,
    rangeEnd: number,
    options?: PortProbeOptions
  ): Promise<number> {
    const host = options?.host ?? PREVIEW_HOST;
    const probe = options?.isPortAvailable ?? checkLoopbackPortAvailable;

    // Build ordered candidate list without duplicates
    const seen = new Set<number>();
    const candidates: number[] = [];
    const usingDefaultProbe =
      !options?.isPortAvailable || options.isPortAvailable === checkLoopbackPortAvailable;
    const hostAppPort = usingDefaultProbe ? getHostAppPort() : null;
    const addCandidate = (p: number) => {
      if (!Number.isInteger(p) || p < 1024 || p > 65535) return;
      if (hostAppPort !== null && p === hostAppPort) return;
      if (seen.has(p)) return;
      seen.add(p);
      candidates.push(p);
    };

    const startPort = Math.max(1024, preferredPort);
    const endPort = Math.max(startPort, Math.min(rangeEnd, startPort + 100));
    for (let p = startPort; p <= endPort; p++) {
      addCandidate(p);
    }
    for (let p = FALLBACK_PORT_START; p <= FALLBACK_PORT_END; p++) {
      addCandidate(p);
    }

    for (const port of candidates) {
      const existingOwner = this.reservedPorts.get(port);
      if (existingOwner && existingOwner !== projectId) {
        continue;
      }
      const available = await probe(port, host);
      if (available) {
        this.reservedPorts.set(port, projectId);
        return port;
      }
    }

    throw new PreviewError(
      "PORT_ALLOCATION_FAILED",
      "No available loopback port could be allocated for the preview server.",
      503
    );
  }
}
