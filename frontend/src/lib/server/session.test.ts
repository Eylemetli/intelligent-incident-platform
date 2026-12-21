import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mockCookiesGet = vi.fn()
const mockRedirect = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`)
})

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: mockCookiesGet,
  }),
}))

vi.mock("next/navigation", () => ({
  redirect: (url: string) => mockRedirect(url),
}))

vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react")
  return {
    ...actual,
    cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
  }
})

import {
  getServerSession,
  requireAuthenticatedSession,
} from "@/lib/server/session"

describe("Phase 2.4 Sunucu Oturum Doğrulaması", () => {
  const originalFetch = globalThis.fetch
  const fetchMock = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    process.env.AUTH_SERVICE_URL = "http://localhost:3001"
    globalThis.fetch = fetchMock as unknown as typeof fetch
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  it("cookie yoksa Auth Service çağırmadan unauthenticated döner ve /login'e yönlendirir", async () => {
    mockCookiesGet.mockReturnValue(undefined)

    const session = await getServerSession()
    expect(session).toEqual({ status: "unauthenticated", user: null })
    expect(fetchMock).not.toHaveBeenCalled()

    await expect(requireAuthenticatedSession()).rejects.toThrow(
      "NEXT_REDIRECT:/login"
    )
  })

  it("geçerli cookie ile Auth Service profilini doğrular ve JWT sızdırmadan authenticated döner", async () => {
    mockCookiesGet.mockReturnValue({ value: "valid-jwt-secret" })
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          message: "OK",
          user: {
            sub: "user-1",
            email: "admin@example.com",
            role: "admin",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    )

    const session = await getServerSession()
    expect(session).toEqual({
      status: "authenticated",
      user: {
        id: "user-1",
        email: "admin@example.com",
        role: "admin",
      },
    })
    expect(JSON.stringify(session)).not.toContain("valid-jwt-secret")
  })

  it("Auth Service 401 dönerse unauthenticated döner", async () => {
    mockCookiesGet.mockReturnValue({ value: "expired-jwt" })
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ message: "Unauthorized" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      })
    )

    const session = await getServerSession()
    expect(session).toEqual({ status: "unauthenticated", user: null })
  })

  it("Auth Service erişilemezse unavailable döner ve redirect yapmaz", async () => {
    mockCookiesGet.mockReturnValue({ value: "valid-jwt" })
    fetchMock.mockRejectedValueOnce(new Error("ECONNREFUSED"))

    const session = await requireAuthenticatedSession()
    expect(session).toEqual({
      status: "unavailable",
      user: null,
      message: "Kimlik doğrulama servisine şu anda ulaşılamıyor.",
    })
    expect(mockRedirect).not.toHaveBeenCalled()
  })
})
