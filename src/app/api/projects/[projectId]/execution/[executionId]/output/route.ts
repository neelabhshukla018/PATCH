import { NextResponse } from "next/server";
import { getProjectExecutionDetail } from "@/lib/agent/execution/execution-service";
import {
  handleExecutionRouteError,
  requireAuthorizedExecutionRequest,
} from "@/lib/agent/execution/execution-route-helpers";

interface RouteContext {
  params: Promise<{ projectId: string; executionId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  const auth = await requireAuthorizedExecutionRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const execution = await getProjectExecutionDetail(
      auth.userId,
      auth.projectId,
      auth.executionId!
    );

    return NextResponse.json({
      executionId: execution.id,
      status: execution.status,
      exitCode: execution.exitCode,
      durationMs: execution.durationMs,
      stdout: execution.stdout,
      stderr: execution.stderr,
      stdoutTruncated: execution.stdoutTruncated,
      stderrTruncated: execution.stderrTruncated,
    });
  } catch (error) {
    return handleExecutionRouteError("output", error);
  }
}
