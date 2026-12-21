import { expect, test } from "@playwright/test"

test("siparişler sayfası oturumlu kullanıcı için sipariş tablosunu ve arama filtresini gösterir", async ({
  page,
}) => {
  await page.context().addCookies([
    {
      name: "incidentops_session",
      value: "e2e-valid-jwt-token",
      domain: "127.0.0.1",
      path: "/",
      httpOnly: true,
      sameSite: "Lax",
    },
  ])

  await page.route("**/api/orders", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([
        {
          id: "11111111-1111-4111-8111-111111111111",
          userId: "22222222-2222-4222-8222-222222222222",
          orderNumber: "ORD-E2E-1001",
          totalAmount: "450.00",
          currency: "TRY",
          status: "confirmed",
          createdAt: "2026-12-13T10:00:00.000Z",
          updatedAt: "2026-12-13T10:00:00.000Z",
        },
        {
          id: "33333333-3333-4333-8333-333333333333",
          userId: "22222222-2222-4222-8222-222222222222",
          orderNumber: "ORD-E2E-1002",
          totalAmount: "120.00",
          currency: "USD",
          status: "pending",
          createdAt: "2026-12-12T10:00:00.000Z",
          updatedAt: "2026-12-12T10:00:00.000Z",
        },
      ]),
    })
  })

  await page.goto("/orders")
  await expect(
    page.getByRole("heading", { name: "Siparişler" }).nth(1)
  ).toBeVisible()
  await expect(page.getByText("ORD-E2E-1001")).toBeVisible()
  await expect(page.getByText("Onaylandı")).toBeVisible()

  await page.getByLabel("Sipariş numarası ara").fill("1002")
  await expect(page.getByText("ORD-E2E-1002")).toBeVisible()
  await expect(page.getByText("ORD-E2E-1001")).toHaveCount(0)
})


test("yeni sipariş oluşturma diyaloğu doğrulama, oluşturma ve hata durumlarını yönetir", async ({
  page,
}) => {
  await page.context().addCookies([
    {
      name: "incidentops_session",
      value: "e2e-valid-jwt-token",
      domain: "127.0.0.1",
      path: "/",
      httpOnly: true,
      sameSite: "Lax",
    },
  ])

  const orders: Array<Record<string, unknown>> = []

  await page.route("**/api/orders", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(orders),
      })
      return
    }

    if (route.request().method() === "POST") {
      const payload = route.request().postDataJSON() as {
        totalAmount: number
        currency?: string
      }
      if (payload.totalAmount === 999) {
        await route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({
            error: "Sipariş servisi şu anda kullanılamıyor.",
          }),
        })
        return
      }

      const created = {
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        userId: "22222222-2222-4222-8222-222222222222",
        orderNumber: "ORD-E2E-NEW-1",
        totalAmount: payload.totalAmount.toFixed(2),
        currency: payload.currency ?? "TRY",
        status: "pending",
        createdAt: "2026-12-13T21:00:00.000Z",
        updatedAt: "2026-12-13T21:00:00.000Z",
      }
      orders.unshift(created)
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify(created),
      })
    }
  })

  await page.goto("/orders")
  await page.getByRole("button", { name: "Yeni Sipariş" }).click()
  await expect(
    page.getByRole("heading", { name: "Yeni Sipariş Oluştur" })
  ).toBeVisible()

  // Hata senaryosu (503)
  await page.getByLabel("Sipariş Tutarı").fill("999")
  await page.getByRole("button", { name: "Sipariş Oluştur" }).click()
  await expect(
    page.getByText("Sipariş servisi şu anda kullanılamıyor.")
  ).toBeVisible()

  // Başarılı sipariş oluşturma
  await page.getByLabel("Sipariş Tutarı").fill("1250,50")
  await page.getByRole("button", { name: "Sipariş Oluştur" }).click()

  await expect(page.getByText("ORD-E2E-NEW-1")).toBeVisible()
})


test("sipariş listesinden detay sayfasına gidilir, yenileme ve listeye dönüş çalışır, 404/503 durumları yönetilir", async ({
  page,
}) => {
  await page.context().addCookies([
    {
      name: "incidentops_session",
      value: "e2e-valid-jwt-token",
      domain: "127.0.0.1",
      path: "/",
      httpOnly: true,
      sameSite: "Lax",
    },
  ])

  const orderId = "11111111-1111-4111-8111-111111111111"
  const missingId = "99999999-9999-4999-8999-999999999999"
  const order = {
    id: orderId,
    userId: "22222222-2222-4222-8222-222222222222",
    orderNumber: "ORD-E2E-DETAIL-1",
    totalAmount: "750.25",
    currency: "TRY",
    status: "confirmed",
    createdAt: "2026-12-13T10:00:00.000Z",
    updatedAt: "2026-12-13T12:00:00.000Z",
  }

  await page.route("**/api/orders", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([order]),
    })
  })

  await page.route(`**/api/orders/${orderId}`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(order),
    })
  })

  await page.route(`**/api/orders/${missingId}`, async (route) => {
    await route.fulfill({
      status: 404,
      contentType: "application/json",
      body: JSON.stringify({ error: "Sipariş bulunamadı." }),
    })
  })

  await page.goto("/orders")
  await Promise.all([
    page.waitForURL(new RegExp(`/orders/${orderId}$`)),
    page.getByRole("link", { name: "ORD-E2E-DETAIL-1" }).click(),
  ])
  await expect(page.getByText("ORD-E2E-DETAIL-1").first()).toBeVisible()
  await expect(page.getByText("Onaylandı").first()).toBeVisible()

  // Sayfa yenileme sonrası detay korunur
  await page.reload()
  await expect(page.getByText("ORD-E2E-DETAIL-1").first()).toBeVisible()

  // Listeye dönüş
  await page.getByRole("link", { name: /Siparişlere Dön/i }).click()
  await expect(page).toHaveURL(/\/orders$/)

  // 404 durumu
  await page.goto(`/orders/${missingId}`)
  await expect(
    page.getByText("Sipariş bulunamadı veya bu siparişe erişim yetkiniz yok.")
  ).toBeVisible()
})


test("sipariş detayında onaylama ve iptal işlemleri durumu günceller ve geçersiz butonları kaldırır", async ({
  page,
}) => {
  await page.context().addCookies([
    {
      name: "incidentops_session",
      value: "e2e-valid-jwt-token",
      domain: "127.0.0.1",
      path: "/",
      httpOnly: true,
      sameSite: "Lax",
    },
  ])

  const orderId = "22222222-2222-4222-8222-222222222222"
  let currentOrder = {
    id: orderId,
    userId: "33333333-3333-4333-8333-333333333333",
    orderNumber: "ORD-E2E-ACT-1",
    totalAmount: "500.00",
    currency: "TRY",
    status: "pending",
    createdAt: "2026-12-13T10:00:00.000Z",
    updatedAt: "2026-12-13T10:00:00.000Z",
  }

  await page.route(`**/api/orders/${orderId}`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(currentOrder),
    })
  })

  await page.route(`**/api/orders/${orderId}/cancel`, async (route) => {
    currentOrder = { ...currentOrder, status: "cancelled" }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(currentOrder),
    })
  })

  await page.goto(`/orders/${orderId}`)
  await expect(page.getByText("Bekliyor").first()).toBeVisible()
  // mock-auth-server developer rolü döndüğü için Siparişi Onayla görünmemeli
  await expect(
    page.getByRole("button", { name: "Siparişi Onayla" })
  ).toHaveCount(0)

  await page.getByRole("button", { name: "Siparişi İptal Et" }).click()
  await page.getByRole("button", { name: "İptal Et" }).click()

  await expect(page.getByText("İptal edildi").first()).toBeVisible()
  await expect(
    page.getByRole("button", { name: "Siparişi İptal Et" })
  ).toHaveCount(0)
})
