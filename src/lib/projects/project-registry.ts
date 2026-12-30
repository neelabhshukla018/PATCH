import "server-only";
import { LocalProjectAdapter } from "@/lib/projects/adapters/local-project.adapter";
import { CreatedProjectAdapter } from "@/lib/projects/adapters/created-project.adapter";
import { GitHubProjectAdapter } from "@/lib/projects/adapters/github-project.adapter";
import type { ProjectAdapter, ProjectSource } from "@/lib/projects/types";
import { ProjectSessionError } from "@/lib/projects/types";

export class ProjectAdapterRegistry {
  private readonly adapters = new Map<ProjectSource, ProjectAdapter>();

  constructor(initialAdapters: ProjectAdapter[] = []) {
    for (const adapter of initialAdapters) {
      this.register(adapter);
    }
  }

  register(adapter: ProjectAdapter): void {
    this.adapters.set(adapter.source, adapter);
  }

  get(source: ProjectSource): ProjectAdapter {
    const adapter = this.adapters.get(source);
    if (!adapter) {
      throw new ProjectSessionError(
        `No project adapter registered for source "${source}".`,
        500,
        "ADAPTER_NOT_REGISTERED"
      );
    }
    return adapter;
  }

  listSources(): ProjectSource[] {
    return Array.from(this.adapters.keys());
  }
}

export const defaultProjectRegistry = new ProjectAdapterRegistry([
  new LocalProjectAdapter(),
  new CreatedProjectAdapter(),
  new GitHubProjectAdapter(),
]);

export function getProjectAdapter(source: ProjectSource): ProjectAdapter {
  return defaultProjectRegistry.get(source);
}
