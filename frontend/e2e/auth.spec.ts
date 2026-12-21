import { expect, test } from "@playwright/test"

test("login ve register sayfaları dashboard kabuğu olmadan açılır ve birbirine geçer", async ({
  page,
}) => {
  await page.goto("/login")
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.getByRole("button", { name: "Giriş Yap" })).toBeVisible()
  await expect(page.locator("[data-slot='sidebar']")).toHaveCount(0)

  const overflowLogin = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  )
  expect(overflowLogin).toBeLessThanOrEqual(1)

  await page.getByRole("link", { name: "Hesap oluştur" }).click()
  await expect(page).toHaveURL(/\/register$/)
  await expect(page.getByRole("button", { name: "Kayıt Ol" })).toBeVisible()
  await expect(page.locator("[data-slot='sidebar']")).toHaveCount(0)

  const overflowRegister = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  )
  expect(overflowRegister).toBeLessThanOrEqual(1)

  await page.getByRole("link", { name: "Giriş yap" }).click()
  await expect(page).toHaveURL(/\/login$/)
})

test("oturumsuz kullanıcı korumalı rotalardan /login'e yönlendirilir", async ({
  page,
}) => {
  await page.goto("/dashboard")
  await expect(page).toHaveURL(/\/login$/)

  await page.goto("/orders")
  await expect(page).toHaveURL(/\/login$/)
})

test("oturumlu kullanıcı /login ve /register sayfalarından /dashboard'a yönlendirilir", async ({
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

  await page.goto("/login")
  await expect(page).toHaveURL(/\/dashboard$/)

  await page.goto("/register")
  await expect(page).toHaveURL(/\/dashboard$/)
})

test("Auth Service 503 durumunda yönlendirme döngüsü olmadan erişilemiyor ekranı gösterilir", async ({
  page,
}) => {
  await page.context().addCookies([
    {
      name: "incidentops_session",
      value: "e2e-unavailable-token",
      domain: "127.0.0.1",
      path: "/",
      httpOnly: true,
      sameSite: "Lax",
    },
  ])

  await page.goto("/dashboard")
  await expect(page).toHaveURL(/\/dashboard$/)
  await expect(
    page.getByText("Servis Geçici Olarak Erişilemiyor")
  ).toBeVisible()
  await expect(page.getByRole("button", { name: "Tekrar Dene" })).toBeVisible()
})

test("oturumlu kullanıcı çıkış yaptığında cookie temizlenir, tema korunur ve korumalı rotalar /login'e döner", async ({
  page,
  isMobile,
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

  await page.goto("/dashboard")
  await page.evaluate(() => localStorage.setItem("incidentops-theme", "dark"))

  if (isMobile) {
    await page
      .getByRole("button", { name: "Kenar çubuğunu aç veya kapat" })
      .click()
  }

  await page.getByRole("button", { name: "Kullanıcı profili menüsü" }).click()
  await expect(page.getByText("e2e@example.com")).toBeVisible()
  await page.getByRole("menuitem", { name: "Çıkış Yap" }).click()

  await expect(page).toHaveURL(/\/login$/)

  const theme = await page.evaluate(() =>
    localStorage.getItem("incidentops-theme")
  )
  expect(theme).toBe("dark")

  const sessionRes = await page.request.get("/api/session")
  expect(sessionRes.status()).toBe(401)

  await page.goto("/dashboard")
  await expect(page).toHaveURL(/\/login$/)

  await page.goBack()
  await expect(page).toHaveURL(/\/login$/)
})
