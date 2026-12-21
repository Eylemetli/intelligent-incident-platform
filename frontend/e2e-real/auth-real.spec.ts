import crypto from "node:crypto"
import { expect, test } from "@playwright/test"

const REAL_AUTH_URL = process.env.REAL_AUTH_URL ?? "http://127.0.0.1:3101"
const REAL_CONTROL_URL = process.env.REAL_CONTROL_URL ?? "http://127.0.0.1:3102"
const REAL_JWT_SECRET =
  process.env.REAL_JWT_SECRET ?? "real-e2e-jwt-secret-test-only-32chars"
const ADMIN_PASSWORD = process.env.TEST_DEMO_ADMIN_PASSWORD ?? "TestAdminPass123!"
const MANAGER_PASSWORD = process.env.TEST_DEMO_MANAGER_PASSWORD ?? "TestManagerPass123!"
const REAL_FRONTEND_ORIGIN = "http://127.0.0.1:3002"

const PROTECTED_ROUTES = [
  "/dashboard",
  "/services",
  "/incidents",
  "/automations",
  "/notifications",
  "/simulations",
  "/monitoring",
  "/orders",
  "/payments",
]

function createExpiredJwt(secret: string): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url")
  const now = Math.floor(Date.now() / 1000)
  const payload = Buffer.from(
    JSON.stringify({
      sub: "00000000-0000-0000-0000-000000000001",
      email: "expired.test@example.com",
      role: "developer",
      iat: now - 1200,
      exp: now - 60,
    })
  ).toString("base64url")
  const signature = crypto
    .createHmac("sha256", secret)
    .update(`${header}.${payload}`)
    .digest("base64url")
  return `${header}.${payload}.${signature}`
}

async function uiLogin(page: import("@playwright/test").Page, email: string, password: string) {
  await page.goto("/login")
  await page.getByLabel("E-posta").fill(email)
  await page.getByLabel("Şifre", { exact: true }).fill(password)

  const [sessionResponse] = await Promise.all([
    page.waitForResponse(
      (res) => res.url().includes("/api/session") && res.request().method() === "POST"
    ),
    page.getByRole("button", { name: "Giriş Yap" }).click(),
  ])

  const body = await sessionResponse.json()
  expect(sessionResponse.status()).toBe(200)
  expect(body).not.toHaveProperty("accessToken")
  expect(body.authenticated).toBe(true)
  expect(body.user.email).toBe(email)
  await expect(page).toHaveURL(/\/dashboard$/)
}

test.describe("Real Backend Auth Integration", () => {
  const devEmail = `dev.real.${Date.now()}@example.com`
  const devPassword = "DevUserPass123!"
  test.beforeAll(async ({ request }) => {
    const response = await request.post("/api/register", {
      headers: {
        Origin: REAL_FRONTEND_ORIGIN,
      },
      data: {
        name: "Integration Test Developer",
        email: devEmail,
        password: devPassword,
      },
    })

    expect(response.status()).toBe(201)

    const body = await response.json()
    expect(body.user.role).toBe("developer")
  })

  test("kayıt, varsayılan developer rolü, mükerrer e-posta ve role alanı reddi", async ({
    page,
    request,
  }) => {
    const registrationEmail = `register.real.${Date.now()}@example.com`
    await page.goto("/register")
    await page.getByLabel("Ad Soyad").fill("Real Test Developer")
    await page.getByLabel("E-posta").fill(registrationEmail)
    await page.getByLabel("Şifre", { exact: true }).fill(devPassword)
    await page.getByLabel("Şifre Tekrarı").fill(devPassword)

    const [regRes] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes("/api/register") && res.request().method() === "POST"
      ),
      page.getByRole("button", { name: "Kayıt Ol" }).click(),
    ])
    expect(regRes.status()).toBe(201)
    const regBody = await regRes.json()
    expect(regBody.user.role).toBe("developer")
    expect(regBody).not.toHaveProperty("accessToken")
    await expect(page).toHaveURL(/\/login$/)

    // Mükerrer e-posta reddi
    const dupRes = await request.post("/api/register", {
      headers: {
        Origin: REAL_FRONTEND_ORIGIN,
      },
      data: {
        name: "Dup User",
        email: registrationEmail,
        password: devPassword,
      },
    })
    expect(dupRes.status()).toBe(409)

    // Public register içinde role alanı reddedilir
    const roleInjectRes = await request.post("/api/register", {
      headers: {
        Origin: REAL_FRONTEND_ORIGIN,
      },
      data: {
        name: "Hacker",
        email: `role.inject.${Date.now()}@example.com`,
        password: devPassword,
        role: "admin",
      },
    })

    expect(roleInjectRes.status()).toBe(400)
  })
  test("geçersiz kimlik bilgileri 401 döner ve yönlendirme yapmaz", async ({ page }) => {
    await page.goto("/login")
    await page.getByLabel("E-posta").fill(devEmail)
    await page.getByLabel("Şifre", { exact: true }).fill("WrongPassword123!")

    const [loginRes] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes("/api/session") && res.request().method() === "POST"
      ),
      page.getByRole("button", { name: "Giriş Yap" }).click(),
    ])
    expect(loginRes.status()).toBe(401)
    await expect(page).toHaveURL(/\/login$/)
  })

  test("admin, manager ve developer girişi, Türkçe rol etiketleri, HttpOnly cookie ve JWT gizliliği", async ({
    page,
  }) => {
    const cases = [
      { email: "admin.demo@example.com", password: ADMIN_PASSWORD, label: "Yönetici" },
      { email: "manager.demo@example.com", password: MANAGER_PASSWORD, label: "Operasyon Yöneticisi" },
      { email: devEmail, password: devPassword, label: "Geliştirici" },
    ]

    for (const c of cases) {
      await uiLogin(page, c.email, c.password)
      await expect(page.getByRole("button", { name: "Kullanıcı profili menüsü" })).toContainText(c.email.split("@")[0])
      await expect(page.getByRole("button", { name: "Kullanıcı profili menüsü" })).toContainText(c.label)

      // Sayfa yenileme sonrası oturum kalıcılığı
      await page.reload()
      await expect(page).toHaveURL(/\/dashboard$/)
      await expect(page.getByRole("button", { name: "Kullanıcı profili menüsü" })).toContainText(c.email.split("@")[0])

      // HttpOnly cookie kontrolü
      const cookies = await page.context().cookies()
      const sessionCookie = cookies.find((cookie) => cookie.name === "incidentops_session")
      expect(sessionCookie).toBeDefined()
      expect(sessionCookie?.httpOnly).toBe(true)

      // Client storage içinde JWT olmamalı
      const storageDump = await page.evaluate(() => ({
        local: JSON.stringify(window.localStorage),
        session: JSON.stringify(window.sessionStorage),
      }))
      expect(storageDump.local).not.toContain("eyJ")
      expect(storageDump.session).not.toContain("eyJ")

      // Çıkış yap
      await page.getByRole("button", { name: "Kullanıcı profili menüsü" }).click()
      await page.getByRole("menuitem", { name: "Çıkış Yap" }).click()
      await expect(page).toHaveURL(/\/login$/)
    }
  })

  test("oturumsuz, geçersiz ve süresi dolmuş token ile korumalı rotalar reddedilir", async ({
    page,
  }) => {
    for (const route of PROTECTED_ROUTES) {
      await page.goto(route)
      await expect(page).toHaveURL(/\/login$/)
    }

    // Geçersiz token
    await page.context().addCookies([
      {
        name: "incidentops_session",
        value: "invalid.jwt.token",
        domain: "127.0.0.1",
        path: "/",
        httpOnly: true,
        sameSite: "Lax",
      },
    ])
    await page.goto("/dashboard")
    await expect(page).toHaveURL(/\/login$/)

    // Süresi dolmuş token
    await page.context().addCookies([
      {
        name: "incidentops_session",
        value: createExpiredJwt(REAL_JWT_SECRET),
        domain: "127.0.0.1",
        path: "/",
        httpOnly: true,
        sameSite: "Lax",
      },
    ])
    await page.goto("/orders")
    await expect(page).toHaveURL(/\/login$/)
  })

  test("çıkış sonrası cookie temizlenir, geri tuşu korumalı içeriği açmaz, tema korunur ve hesap değişimi temizdir", async ({
    page,
  }) => {
    await uiLogin(page, "admin.demo@example.com", ADMIN_PASSWORD)

    // Tema tercihi ayarla
    await page.getByRole("button", {
      name: /Koyu temaya geç|Açık temaya geç/
    }).click()
    const isDarkAfterToggle = await page.evaluate(() =>
      document.documentElement.classList.contains("dark")
    )

    // Çıkış yap
    await page.getByRole("button", { name: "Kullanıcı profili menüsü" }).click()
    await page.getByRole("menuitem", { name: "Çıkış Yap" }).click()
    await expect(page).toHaveURL(/\/login$/)

    const cookiesAfterLogout = await page.context().cookies()
    expect(cookiesAfterLogout.find((c) => c.name === "incidentops_session")).toBeUndefined()

    // Geri tuşu ile korumalı içerik açılmamalı
    await page.goBack()

    await expect(page).toHaveURL(/(?:\/login|about:blank)$/)

    await expect(
      page.getByRole("button", {
        name: "Kullanıcı profili menüsü",
      })
    ).not.toBeVisible()

    // Çıkış sonrasında korumalı rotaya doğrudan erişim engellenmeli
    await page.goto("/dashboard")
    await expect(page).toHaveURL(/\/login$/)

    // Tema tercihi korunmuş olmalı
    const isDarkAfterLogout = await page.evaluate(() =>
      document.documentElement.classList.contains("dark")
    )
    expect(isDarkAfterLogout).toBe(isDarkAfterToggle)

    // Farklı hesapla giriş yapıldığında önceki kullanıcı bilgisi görünmemeli
    await uiLogin(page, "manager.demo@example.com", MANAGER_PASSWORD)
    await expect(page.getByRole("button", { name: "Kullanıcı profili menüsü" })).toContainText("manager.demo")
    await expect(page.getByRole("button", { name: "Kullanıcı profili menüsü" })).not.toContainText("admin.demo")
  })

  test("gerçek Auth Service RBAC endpoint doğrulaması (200, 403, 401)", async ({ request }) => {
    // Unauthenticated -> 401
    const unauthRes = await request.get(`${REAL_AUTH_URL}/auth/admin-only`)
    expect(unauthRes.status()).toBe(401)

    const loginAndGetToken = async (email: string, password: string) => {
      const res = await request.post(`${REAL_AUTH_URL}/auth/login`, {
        data: { email, password },
      })
      expect(res.status()).toBe(200)
      const data = await res.json()
      return data.accessToken as string
    }

    const adminToken = await loginAndGetToken("admin.demo@example.com", ADMIN_PASSWORD)
    const managerToken = await loginAndGetToken("manager.demo@example.com", MANAGER_PASSWORD)
    const devToken = await loginAndGetToken(devEmail, devPassword)

    // Admin
    expect((await request.get(`${REAL_AUTH_URL}/auth/admin-only`, { headers: { Authorization: `Bearer ${adminToken}` } })).status()).toBe(200)
    expect((await request.get(`${REAL_AUTH_URL}/auth/manager-only`, { headers: { Authorization: `Bearer ${adminToken}` } })).status()).toBe(403)
    expect((await request.get(`${REAL_AUTH_URL}/auth/developer-only`, { headers: { Authorization: `Bearer ${adminToken}` } })).status()).toBe(403)

    // Manager
    expect((await request.get(`${REAL_AUTH_URL}/auth/manager-only`, { headers: { Authorization: `Bearer ${managerToken}` } })).status()).toBe(200)
    expect((await request.get(`${REAL_AUTH_URL}/auth/admin-only`, { headers: { Authorization: `Bearer ${managerToken}` } })).status()).toBe(403)

    // Developer
    expect((await request.get(`${REAL_AUTH_URL}/auth/developer-only`, { headers: { Authorization: `Bearer ${devToken}` } })).status()).toBe(200)
    expect((await request.get(`${REAL_AUTH_URL}/auth/admin-only`, { headers: { Authorization: `Bearer ${devToken}` } })).status()).toBe(403)
    expect((await request.get(`${REAL_AUTH_URL}/auth/manager-only`, { headers: { Authorization: `Bearer ${devToken}` } })).status()).toBe(403)
  })

  test("cross-origin mutasyon reddi ve Auth Service 503 kesintisinde cookie korunarak toparlanma", async ({
    page,
    request,
  }) => {
    // Cross-origin CSRF reddi
    const csrfRes = await request.post("/api/session", {
      headers: { Origin: "https://evil.example.com" },
      data: { email: "admin.demo@example.com", password: ADMIN_PASSWORD },
    })
    expect(csrfRes.status()).toBe(403)

    // Oturum aç
    await uiLogin(page, "admin.demo@example.com", ADMIN_PASSWORD)

    // Test-owned Auth Service'i durdur
    const stopRes = await request.post(`${REAL_CONTROL_URL}/stop-auth`)
    expect(stopRes.status()).toBe(200)

    try {
      await page.goto("/dashboard")
      await expect(page).toHaveURL(/\/dashboard$/)
      await expect(
        page.getByText(
          "Kimlik doğrulama servisine şu anda ulaşılamıyor.",
          { exact: true }
        )
      ).toBeVisible()

      const unavailableRes = await page.request.get("/api/session")

      expect(unavailableRes.status()).toBe(503)

      // Cookie silinmemiş olmalı
      const cookiesDuringOutage = await page.context().cookies()
      expect(cookiesDuringOutage.find((c) => c.name === "incidentops_session")).toBeDefined()
    } finally {
      // Auth Service'i tekrar başlat
      const startRes = await request.post(`${REAL_CONTROL_URL}/start-auth`)
      expect(startRes.status()).toBe(200)
    }

    // Toparlanma sonrası dashboard erişilebilir olmalı
    await page.goto("/dashboard")
    await expect(page).toHaveURL(/\/dashboard$/)
    await expect(page.getByRole("button", { name: "Kullanıcı profili menüsü" })).toContainText("admin.demo")
  })
})
