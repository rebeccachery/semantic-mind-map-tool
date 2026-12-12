import type { NextRequest } from "next/server";
import { extractMap } from "@/lib/extract";
import { guardAiRequest } from "@/lib/guard";
import { handleRoute, readJson, runHeaders } from "@/lib/http";
import { ExtractRequestSchema } from "@/lib/schemas";

export const runtime = "nodejs";
export const maxDuration = 60;

/** POST { text } → { nodes, edges } for the first memo of a map. */
export async function POST(req: NextRequest) {
  return handleRoute("extract", async (log) => {
    const who = await guardAiRequest(req);
    log({ session: who.sessionId?.slice(0, 8) });
    const { text } = await readJson(req, ExtractRequestSchema);
    log({ chars: text.length });

    const { map, meta } = await extractMap(text);
    log({
      variant: meta.variant,
      mode: meta.mode,
      fallback: meta.fallbackUsed,
      repaired: meta.repaired,
      usage: meta.usage,
      nodes: map.nodes.length,
      edges: map.edges.length,
    });

    return Response.json(map, { headers: runHeaders(meta) });
  });
}
