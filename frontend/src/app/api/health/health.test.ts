import { describe, expect, it } from "vitest"

import { GET } from "@/app/api/health/route"

describe("GET /api/health", () => {
  it("returns 200 ok with no-store header", async () => {
    const res = await GET()
    expect(res.status).toBe(200)
    expect(res.headers.get("cache-control")).toContain("no-store")
    expect(await res.json()).toEqual({ status: "ok" })
  })
})
