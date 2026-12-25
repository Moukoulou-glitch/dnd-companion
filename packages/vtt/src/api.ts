import { VttCampaign, VttCampaigns, VttMe } from "@dnd/vtt-contract";
import type { z } from "zod";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}

async function get<S extends z.ZodTypeAny>(path: string, schema: S, signal?: AbortSignal): Promise<z.infer<S>> {
  let res: Response;
  try {
    res = await fetch(path, { credentials: "same-origin", redirect: "manual", cache: "no-store", ...(signal ? { signal } : {}) });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new ApiError("No connection. Check your internet and try again.", "offline");
  }
  // A sign-in that ran out sends a redirect to the sign-in page: a reload follows it.
  if (res.type === "opaqueredirect" || res.status === 401) throw new ApiError("Your sign-in has run out.", "signed-out");
  const body: unknown = await res.json().catch(() => undefined);
  if (!res.ok) {
    const b = (body ?? {}) as { error?: string; code?: string };
    throw new ApiError(b.error ?? `Something went wrong (${res.status}).`, b.code ?? "error");
  }
  const read = schema.safeParse(body);
  if (!read.success) throw new ApiError("The answer didn't make sense here. Reload the page for the latest version.", "version-mismatch");
  return read.data as z.infer<S>;
}

export const api = {
  me: (s?: AbortSignal) => get("/api/me", VttMe, s),
  campaigns: (s?: AbortSignal) => get("/api/campaigns", VttCampaigns, s),
  campaign: (id: string, s?: AbortSignal) => get(`/api/campaigns/${encodeURIComponent(id)}`, VttCampaign, s),
};
