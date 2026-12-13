import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { POST as registerPost } from "@/app/api/register/route"
import {
  DELETE as sessionDelete,
  GET as sessionGet,
  POST as sessionPost,
} from "@/app/api/session/route"
import { SESSION_COOKIE_NAME } from "@/lib/server/session-cookie"

const TRUSTED_ORIGIN = "http://localhost:3000"

function makeRequest(
  url: string,
  options: {
    method: string
    body?: unknown
    origin?: string | null
    contentType?: string | null
    cookie?: string
  }
): NextRequest {
  const headers = new Headers()
  if (options.origin !== null) {
    headers.set("origin", options.origin ?? TRUSTED_ORIGIN)
  }
  if (options.contentType !== null && options.body !== undefined) {
    headers.set("content-type", options.contentType ?? "application/json")
  }
  if (options.cookie) {
    headers.set("cookie", options.cookie)
  }

  return new NextRequest(url, {
    method: options.method,
    headers,
    body:
      options.body !== undefined
        ? typeof options.body === "string"
          ? options.body
          : JSON.stringify(options.body)
        : undefined,
  })
}

describe("Phase 2.1 BFF Session & Register Route Handlers", () => {
  const originalFetch = globalThis.fetch
  const fetchMock = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    process.env.AUTH_SERVICE_URL = "http://localhost:3001"
    process.env.APP_ORIGIN = TRUSTED_ORIGIN
    globalThis.fetch = fetchMock as unknown as typeof fetch
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  it("başarılı login ile güvenli HttpOnly cookie oluşturur ve response gövdesinde JWT sızdırmaz", async () => {
    fetchMock
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            accessToken: "jwt-secret-token-value",
            tokenType: "Bearer",
            expiresIn: 900,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            message: "Korumalı profile erişim başarılı",
            user: {
              sub: "user-123",
              email: "dev@example.com",
              role: "developer",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )

    const res = await sessionPost(
      makeRequest("http://localhost:3000/api/session", {
        method: "POST",
        body: { email: "dev@example.com", password: "StrongPassword123!" },
      })
    )

    expect(res.status).toBe(200)
    expect(res.headers.get("cache-control")).toBe("no-store")

    const body = await res.json()
    expect(body).toEqual({
      authenticated: true,
      user: {
        id: "user-123",
        email: "dev@example.com",
        role: "developer",
      },
    })
    expect(JSON.stringify(body)).not.toContain("jwt-secret-token-value")
    expect(body).not.toHaveProperty("accessToken")

    const setCookie = res.headers.get("set-cookie") ?? ""
    expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=jwt-secret-token-value`)
    expect(setCookie.toLowerCase()).toContain("httponly")
    expect(setCookie.toLowerCase()).toContain("samesite=lax")
    expect(setCookie.toLowerCase()).toContain("path=/")
    expect(setCookie.toLowerCase()).toContain("max-age=900")
  })

  it("cookie Max-Age değeri profile exp süresini aşmaz", async () => {
    const nowSeconds = Math.floor(Date.now() / 1000)
    fetchMock
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            accessToken: "short-lived-jwt",
            tokenType: "Bearer",
            expiresIn: 900,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            message: "Korumalı profile erişim başarılı",
            user: {
              sub: "user-123",
              email: "dev@example.com",
              role: "developer",
              exp: nowSeconds + 120,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )

    const res = await sessionPost(
      makeRequest("http://localhost:3000/api/session", {
        method: "POST",
        body: { email: "dev@example.com", password: "StrongPassword123!" },
      })
    )

    expect(res.status).toBe(200)
    const setCookie = res.headers.get("set-cookie") ?? ""
    const match = /max-age=(\d+)/i.exec(setCookie)
    expect(match).not.toBeNull()
    const maxAge = Number(match![1])
    expect(maxAge).toBeGreaterThan(0)
    expect(maxAge).toBeLessThanOrEqual(120)
  })

  it("hatalı kimlik bilgileriyle 401 döner ve cookie oluşturmaz", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ message: "E-posta veya şifre hatalı" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      })
    )

    const res = await sessionPost(
      makeRequest("http://localhost:3000/api/session", {
        method: "POST",
        body: { email: "dev@example.com", password: "WrongPassword!" },
      })
    )

    expect(res.status).toBe(401)
    expect(res.headers.get("set-cookie")).toBeNull()
    expect(await res.json()).toEqual({ error: "E-posta veya şifre hatalı." })
  })

  it("geçersiz login girdisini ve desteklenmeyen Content-Type başlığını reddeder", async () => {
    const invalidInputRes = await sessionPost(
      makeRequest("http://localhost:3000/api/session", {
        method: "POST",
        body: { email: "not-an-email", password: "" },
      })
    )
    expect(invalidInputRes.status).toBe(400)
    expect(fetchMock).not.toHaveBeenCalled()

    const badContentTypeRes = await sessionPost(
      makeRequest("http://localhost:3000/api/session", {
        method: "POST",
        body: "email=a@b.com",
        contentType: "text/plain",
      })
    )
    expect(badContentTypeRes.status).toBe(415)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("oturum cookie yoksa GET /api/session 401 döner", async () => {
    const res = await sessionGet(
      makeRequest("http://localhost:3000/api/session", {
        method: "GET",
        origin: null,
      })
    )

    expect(res.status).toBe(401)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("geçerli oturumda GET /api/session güvenli kullanıcı bilgisi döner", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          message: "Korumalı profile erişim başarılı",
          user: {
            sub: "admin-1",
            email: "admin@example.com",
            role: "admin",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    )

    const res = await sessionGet(
      makeRequest("http://localhost:3000/api/session", {
        method: "GET",
        origin: null,
        cookie: `${SESSION_COOKIE_NAME}=valid-jwt-token`,
      })
    )

    expect(res.status).toBe(200)
    expect(res.headers.get("cache-control")).toBe("no-store")
    const body = await res.json()
    expect(body).toEqual({
      authenticated: true,
      user: {
        id: "admin-1",
        email: "admin@example.com",
        role: "admin",
      },
    })
    expect(JSON.stringify(body)).not.toContain("valid-jwt-token")
  })

  it("süresi dolmuş veya geçersiz tokenda GET /api/session 401 döner ve cookie'yi temizler", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ message: "Geçersiz veya süresi dolmuş token" }),
        { status: 401, headers: { "Content-Type": "application/json" } }
      )
    )

    const res = await sessionGet(
      makeRequest("http://localhost:3000/api/session", {
        method: "GET",
        origin: null,
        cookie: `${SESSION_COOKIE_NAME}=expired-jwt`,
      })
    )

    expect(res.status).toBe(401)
    const setCookie = res.headers.get("set-cookie") ?? ""
    expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=;`)
    expect(setCookie.toLowerCase()).toContain("max-age=0")
  })

  it("Auth Service geçici olarak erişilemezse GET /api/session 503 döner ve oturum cookie'sini silmez", async () => {
    fetchMock.mockRejectedValueOnce(new Error("ECONNREFUSED"))

    const res = await sessionGet(
      makeRequest("http://localhost:3000/api/session", {
        method: "GET",
        origin: null,
        cookie: `${SESSION_COOKIE_NAME}=valid-jwt-token`,
      })
    )

    expect(res.status).toBe(503)
    expect(res.headers.get("set-cookie")).toBeNull()
  })

  it("DELETE /api/session idempotent şekilde cookie'yi temizler", async () => {
    const first = await sessionDelete(
      makeRequest("http://localhost:3000/api/session", {
        method: "DELETE",
        cookie: `${SESSION_COOKIE_NAME}=valid-jwt-token`,
      })
    )
    expect(first.status).toBe(200)
    expect(first.headers.get("cache-control")).toBe("no-store")
    expect(await first.json()).toEqual({ authenticated: false })
    expect(first.headers.get("set-cookie")?.toLowerCase()).toContain("max-age=0")

    const second = await sessionDelete(
      makeRequest("http://localhost:3000/api/session", {
        method: "DELETE",
      })
    )
    expect(second.status).toBe(200)
    expect(await second.json()).toEqual({ authenticated: false })
  })

  it("başarılı kayıt işlemi 201 döner ve otomatik oturum açmaz", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: "user-99",
          name: "Yeni Kullanıcı",
          email: "yeni@example.com",
          role: "developer",
          createdAt: "2026-12-13T14:00:00.000Z",
        }),
        { status: 201, headers: { "Content-Type": "application/json" } }
      )
    )

    const res = await registerPost(
      makeRequest("http://localhost:3000/api/register", {
        method: "POST",
        body: {
          name: "Yeni Kullanıcı",
          email: "yeni@example.com",
          password: "StrongPassword123!",
        },
      })
    )

    expect(res.status).toBe(201)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(res.headers.get("set-cookie")).toBeNull()
    expect(await res.json()).toEqual({
      user: {
        id: "user-99",
        name: "Yeni Kullanıcı",
        email: "yeni@example.com",
        role: "developer",
        createdAt: "2026-12-13T14:00:00.000Z",
      },
    })
  })

  it("kayıt isteğinde role alanı enjekte edilirse 400 döner ve backend'e iletmez", async () => {
    const res = await registerPost(
      makeRequest("http://localhost:3000/api/register", {
        method: "POST",
        body: {
          name: "Saldırgan",
          email: "attacker@example.com",
          password: "StrongPassword123!",
          role: "admin",
        },
      })
    )

    expect(res.status).toBe(400)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("cross-origin mutasyon isteklerini 403 ile reddeder", async () => {
    const crossLogin = await sessionPost(
      makeRequest("http://localhost:3000/api/session", {
        method: "POST",
        origin: "https://evil.example.com",
        body: { email: "dev@example.com", password: "StrongPassword123!" },
      })
    )
    expect(crossLogin.status).toBe(403)

    const crossLogout = await sessionDelete(
      makeRequest("http://localhost:3000/api/session", {
        method: "DELETE",
        origin: "https://evil.example.com",
      })
    )
    expect(crossLogout.status).toBe(403)

    const crossRegister = await registerPost(
      makeRequest("http://localhost:3000/api/register", {
        method: "POST",
        origin: "https://evil.example.com",
        body: {
          name: "Test",
          email: "test@example.com",
          password: "StrongPassword123!",
        },
      })
    )
    expect(crossRegister.status).toBe(403)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("bozuk upstream yanıtında 502 döner ve cookie oluşturmaz", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ unexpected: "shape" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    )

    const res = await sessionPost(
      makeRequest("http://localhost:3000/api/session", {
        method: "POST",
        body: { email: "dev@example.com", password: "StrongPassword123!" },
      })
    )

    expect(res.status).toBe(502)
    expect(res.headers.get("set-cookie")).toBeNull()
  })
})
