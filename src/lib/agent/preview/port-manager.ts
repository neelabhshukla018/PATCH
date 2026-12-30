import net from "node:net";
import { PREVIEW_HOST, PreviewError } from "@/lib/agent/preview/preview-types";

const FALLBACK_PORT_START = 4100;
const FALLBACK_PORT_END = 4999;

export interface PortProbeOptions {
  host?: string;
  isPortAvailable?: (port: number, host: string) => Promise<boolean>;
}

/**
 * Checks whether a loopback TCP port is currently free to bind.
 */
export function checkLoopbackPortAvailable(
  port: number,
  host: string = PREVIEW_HOST
): Promise<boolean> {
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
      server.listen(port, host);
    } catch {
      resolve(false);
    }
  });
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
    const addCandidate = (p: number) => {
      if (!Number.isInteger(p) || p < 1024 || p > 65535) return;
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
