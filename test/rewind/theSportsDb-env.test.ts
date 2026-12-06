import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import type * as envModule from "~/env.mjs";
import { fetchFootballMatches } from "~/server/utils/rewind/sources/theSportsDb";
import { server } from "../mocks/server";
import { tsdbEvent } from "../mocks/theSportsDb";

// Scripts run with SKIP_ENV_VALIDATION, which applies none of env.mjs's defaults
vi.mock("~/env.mjs", async (importOriginal) => {
  const { env } = await importOriginal<typeof envModule>();
  return { env: { ...env, THESPORTSDB_API_KEY: undefined, THESPORTSDB_DELAY_MS: undefined } };
});

describe("TheSportsDB without its env vars", () => {
  it("uses the free key", async () => {
    const keys: string[] = [];
    server.use(
      http.get("https://www.thesportsdb.com/api/v1/json/:key/eventsround.php", ({ params }) => {
        keys.push(String(params.key));
        return HttpResponse.json({ events: [tsdbEvent()] });
      })
    );

    await fetchFootballMatches({ seasons: ["2026"], delayMs: 0 });

    expect(new Set(keys)).toEqual(new Set(["123"]));
  });
});
