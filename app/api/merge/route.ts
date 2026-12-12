import type { NextRequest } from "next/server";
import { guardAiRequest } from "@/lib/guard";
import { handleRoute, readJson, runHeaders } from "@/lib/http";
import { extractMergeDelta } from "@/lib/mergeExtract";
import { MergeRequestSchema } from "@/lib/schemas";

export const runtime = "nodejs";
export const maxDuration = 60;

/** POST { text, existing: { nodes, edges } } → delta of new nodes and edges. */
export async function POST(req: NextRequest) {
  return handleRoute("merge", async (log) => {
    const who = await guardAiRequest(req);
    log({ session: who.sessionId?.slice(0, 8) });
    const { text, existing } = await readJson(req, MergeRequestSchema);
    log({ chars: text.length, existingNodes: existing.nodes.length });

    const { delta, meta } = await extractMergeDelta(text, existing);
    log({
      variant: meta.variant,
      mode: meta.mode,
      fallback: meta.fallbackUsed,
      repaired: meta.repaired,
      contextTruncated: meta.contextTruncated,
      usage: meta.usage,
      nodes: delta.nodes.length,
      edges: delta.edges.length,
    });

    return Response.json(delta, { headers: runHeaders(meta) });
  });
}
