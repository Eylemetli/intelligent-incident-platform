import { expect, test } from "@playwright/test"

const REAL_CONTROL_URL = process.env.REAL_CONTROL_URL ?? "http://127.0.0.1:3102"
const ADMIN_PASSWORD = process.env.TEST_DEMO_ADMIN_PASSWORD ?? "TestAdminPass123!"
const MANAGER_PASSWORD = process.env.TEST_DEMO_MANAGER_PASSWORD ?? "TestManagerPass123!"

async function uiLogin(page: import("@playwright/test").Page, email: string, password: string) {
  await page.goto("/login")
  await page.getByLabel("E-posta").fill(email)
  await page.getByLabel("Şifre", { exact: true }).fill(password)

  const [sessionRes] = await Promise.all([
    page.waitForResponse(
      (res) => res.url().includes("/api/session") && res.request().method() === "POST"
    ),
    page.getByRole("button", { name: "Giriş Yap" }).click(),
  ])
  expect(sessionRes.status()).toBe(200)
  await expect(page).toHaveURL(/\/dashboard$/)
}

async function apiLogout(page: import("@playwright/test").Page) {
  const res = await page.request.delete("/api/session", {
    headers: { Origin: "http://127.0.0.1:3002" },
  })
  expect(res.status()).toBe(200)
}

async function uiLogout(page: import("@playwright/test").Page) {
  await page.getByRole("button", {
    name: "Kullanıcı profili menüsü",
  }).click()

  await page.getByRole("menuitem", {
    name: "Çıkış Yap",
  }).click()

  await expect(page).toHaveURL(/\/login$/)
}

async function createOrderViaUi(
  page: import("@playwright/test").Page,
  amount: string,
  currency = "TRY"
): Promise<{ id: string; orderNumber: string }> {
  await page.goto("/orders")
  await page.getByRole("button", { name: "Yeni Sipariş" }).click()
  await page.getByLabel("Sipariş Tutarı").fill(amount)
  if (currency !== "TRY") {
    await page.getByLabel("Para Birimi").click()
    await page.getByRole("option", { name: currency }).click()
  }

  const [createRes] = await Promise.all([
    page.waitForResponse(
      (res) => res.url().includes("/api/orders") && res.request().method() === "POST"
    ),
    page.getByRole("button", { name: "Sipariş Oluştur" }).click(),
  ])
  expect(createRes.status()).toBe(201)
  const created = (await createRes.json()) as { id: string; orderNumber: string }
  await expect(page.getByText("Sipariş başarıyla oluşturuldu.")).toBeVisible()
  await expect(page.getByText(created.orderNumber)).toBeVisible()
  return created
}

test.describe("Real Backend Order E2E", () => {
  const devEmail = `order.dev.${Date.now()}@example.com`
  const devPassword = "DevOrderPass123!"

  test("Scenario A & B: Admin ve Manager tam sipariş yaşam döngüsü ve PostgreSQL doğrulaması", async ({
    page,
    request,
  }) => {
    // Admin lifecycle
    await uiLogin(page, "admin.demo@example.com", ADMIN_PASSWORD)
    const adminOrder = await createOrderViaUi(page, "1250,50")

    await page.getByRole("link", { name: adminOrder.orderNumber }).click()
    await expect(page).toHaveURL(new RegExp(`/orders/${adminOrder.id}$`))
    await expect(page.getByText("Bekliyor").first()).toBeVisible()

    // Confirm
    await page.getByRole("button", { name: "Siparişi Onayla" }).click()
    await page.getByRole("button", { name: "Onayla" }).click()
    await expect(page.getByText("Onaylandı").first()).toBeVisible()

    // Cancel
    await page.getByRole("button", { name: "Siparişi İptal Et" }).click()
    await page.getByRole("button", { name: "İptal Et" }).click()
    await expect(page.getByText("İptal edildi").first()).toBeVisible()
    await expect(page.getByRole("button", { name: "Siparişi Onayla" })).toHaveCount(0)
    await expect(page.getByRole("button", { name: "Siparişi İptal Et" })).toHaveCount(0)

    await page.reload()
    await expect(page.getByText("İptal edildi").first()).toBeVisible()

    const dbRes = await request.get(`${REAL_CONTROL_URL}/db-order?id=${adminOrder.id}`)
    expect(dbRes.status()).toBe(200)
    const dbOrder = (await dbRes.json()) as { status: string; total_amount: string }
    expect(dbOrder.status).toBe("cancelled")
    expect(dbOrder.total_amount).toBe("1250.50")

    await apiLogout(page)

    // Manager lifecycle
    await uiLogin(page, "manager.demo@example.com", MANAGER_PASSWORD)
    const mgrOrder = await createOrderViaUi(page, "450.00", "USD")
    await page.getByRole("link", { name: mgrOrder.orderNumber }).click()
    await page.getByRole("button", { name: "Siparişi Onayla" }).click()
    await page.getByRole("button", { name: "Onayla" }).click()
    await expect(page.getByText("Onaylandı").first()).toBeVisible()

    await page.getByRole("button", { name: "Siparişi İptal Et" }).click()
    await page.getByRole("button", { name: "İptal Et" }).click()
    await expect(page.getByText("İptal edildi").first()).toBeVisible()
    await apiLogout(page)
  })

  test("Scenario C & D: Developer izinleri, BFF 403 ve kullanıcılar arası sahiplik (IDOR) koruması", async ({
    page,
  }) => {
    // Admin bir sipariş oluşturur
    await uiLogin(page, "admin.demo@example.com", ADMIN_PASSWORD)
    const adminOrder = await createOrderViaUi(page, "300.00")
    await apiLogout(page)

    // Developer kayıt olur ve giriş yapar
    await page.goto("/register")
    await page.getByLabel("Ad Soyad").fill("Order Dev User")
    await page.getByLabel("E-posta").fill(devEmail)
    await page.getByLabel("Şifre", { exact: true }).fill(devPassword)
    await page.getByLabel("Şifre Tekrarı").fill(devPassword)
    await page.getByRole("button", { name: "Kayıt Ol" }).click()
    await expect(page).toHaveURL(/\/login$/)

    await uiLogin(page, devEmail, devPassword)
    const devOrder = await createOrderViaUi(page, "150.00")

    // Developer kendi listesinde admin siparişini görmemeli
    await expect(page.getByText(adminOrder.orderNumber)).toHaveCount(0)

    // Developer kendi sipariş detayında Siparişi Onayla görmemeli
    await page.getByRole("link", { name: devOrder.orderNumber }).click()
    await expect(page.getByRole("button", { name: "Siparişi Onayla" })).toHaveCount(0)

    // Doğrudan BFF confirm isteği 403 dönmeli
    const devConfirmRes = await page.request.patch(`/api/orders/${devOrder.id}/confirm`, {
      headers: { Origin: "http://127.0.0.1:3002" },
    })
    expect(devConfirmRes.status()).toBe(403)

    // Başka kullanıcının siparişine erişim 404 dönmeli
    const foreignDetailRes = await page.request.get(`/api/orders/${adminOrder.id}`)
    expect(foreignDetailRes.status()).toBe(404)
    const foreignCancelRes = await page.request.patch(`/api/orders/${adminOrder.id}/cancel`, {
      headers: { Origin: "http://127.0.0.1:3002" },
    })
    expect(foreignCancelRes.status()).toBe(404)

    // UI üzerinden kendi siparişini iptal edebilmeli
    await page.getByRole("button", { name: "Siparişi İptal Et" }).click()
    await page.getByRole("button", { name: "İptal Et" }).click()
    await expect(page.getByText("İptal edildi").first()).toBeVisible()
    await apiLogout(page)

    // Admin bile developer'ın siparişine erişememeli
    await uiLogin(page, "admin.demo@example.com", ADMIN_PASSWORD)
    expect((await page.request.get(`/api/orders/${devOrder.id}`)).status()).toBe(404)
    expect(
      (
        await page.request.patch(`/api/orders/${devOrder.id}/confirm`, {
          headers: { Origin: "http://127.0.0.1:3002" },
        })
      ).status()
    ).toBe(404)
    expect(
      (
        await page.request.patch(`/api/orders/${devOrder.id}/cancel`, {
          headers: { Origin: "http://127.0.0.1:3002" },
        })
      ).status()
    ).toBe(404)
    await apiLogout(page)
  })

  test("Scenario E, F & G: Girdi doğrulama (400), geçersiz durum geçişleri (409), CSRF (403) ve 401", async ({
    page,
    request,
  }) => {
    // Oturumsuz istekler 401
    expect((await request.get("/api/orders")).status()).toBe(401)

    await uiLogin(page, "admin.demo@example.com", ADMIN_PASSWORD)
    const order = await createOrderViaUi(page, "200.00")

    // Geçersiz UUID -> 400
    expect((await page.request.get("/api/orders/not-a-uuid")).status()).toBe(400)
    // Enjekte alanlar -> 400
    expect(
      (
        await page.request.post("/api/orders", {
          headers: { Origin: "http://127.0.0.1:3002" },
          data: { totalAmount: 100, userId: "11111111-1111-4111-8111-111111111111" },
        })
      ).status()
    ).toBe(400)
    expect(
      (
        await page.request.post("/api/orders", {
          headers: { Origin: "http://127.0.0.1:3002" },
          data: { totalAmount: 100, status: "paid" },
        })
      ).status()
    ).toBe(400)

    // Cross-origin mutasyonlar -> 403
    expect(
      (
        await page.request.post("/api/orders", {
          headers: { Origin: "https://evil.example.com" },
          data: { totalAmount: 100 },
        })
      ).status()
    ).toBe(403)
    expect(
      (
        await page.request.patch(`/api/orders/${order.id}/confirm`, {
          headers: { Origin: "https://evil.example.com" },
        })
      ).status()
    ).toBe(403)

    // Durum çakışmaları (409)
    expect(
      (
        await page.request.patch(`/api/orders/${order.id}/confirm`, {
          headers: { Origin: "http://127.0.0.1:3002" },
        })
      ).status()
    ).toBe(200)
    expect(
      (
        await page.request.patch(`/api/orders/${order.id}/confirm`, {
          headers: { Origin: "http://127.0.0.1:3002" },
        })
      ).status()
    ).toBe(409)
    expect(
      (
        await page.request.patch(`/api/orders/${order.id}/cancel`, {
          headers: { Origin: "http://127.0.0.1:3002" },
        })
      ).status()
    ).toBe(200)
    expect(
      (
        await page.request.patch(`/api/orders/${order.id}/cancel`, {
          headers: { Origin: "http://127.0.0.1:3002" },
        })
      ).status()
    ).toBe(409)
    expect(
      (
        await page.request.patch(`/api/orders/${order.id}/confirm`, {
          headers: { Origin: "http://127.0.0.1:3002" },
        })
      ).status()
    ).toBe(409)

    await apiLogout(page)
  })

  test("Scenario H: Order Service 503 kesintisi, cookie korunumu ve toparlanma", async ({
    page,
    request,
  }) => {
    await uiLogin(page, "admin.demo@example.com", ADMIN_PASSWORD)
    const adminOrder = await createOrderViaUi(page, "777.00")

    // Order Service durdurulur -> 503 UI, cookie korunur, /login'e atmaz
    await request.post(`${REAL_CONTROL_URL}/stop-order`)
    try {
      await page.goto("/orders")
      await expect(page).toHaveURL(/\/orders$/)
      await expect(page.getByText("Siparişler yüklenemedi")).toBeVisible()
      const cookies = await page.context().cookies()
      expect(cookies.find((c) => c.name === "incidentops_session")).toBeDefined()
    } finally {
      await request.post(`${REAL_CONTROL_URL}/start-order`)
    }

    await page.getByRole("button", { name: "Tekrar Dene" }).click()
    await expect(page.getByText(adminOrder.orderNumber)).toBeVisible()
  })

  test("Scenario I: Hesap değişiminde önbellek izolasyonu ve tema korunumu", async ({
    page,
  }) => {
    await uiLogin(page, "admin.demo@example.com", ADMIN_PASSWORD)
    const adminOrder = await createOrderViaUi(page, "888.00")

    await page.goto("/dashboard")
    await page.getByRole("button", { name: /temaya geç/i }).click()
    const isDark = await page.evaluate(() =>
      document.documentElement.classList.contains("dark")
    )

    await uiLogout(page)
    await uiLogin(page, "manager.demo@example.com", MANAGER_PASSWORD)
    await page.goto("/orders")
    await expect(page.getByText(adminOrder.orderNumber)).toHaveCount(0)

    const isDarkAfterSwitch = await page.evaluate(() =>
      document.documentElement.classList.contains("dark")
    )
    expect(isDarkAfterSwitch).toBe(isDark)
  })
})
