import { expect, test } from "@playwright/test"

const routes = [
  ["Kontrol Paneli", "/dashboard"],
  ["Servisler", "/services"],
  ["Olay Yönetimi", "/incidents"],
  ["Otomasyonlar", "/automations"],
  ["Bildirimler", "/notifications"],
  ["Simülasyon Merkezi", "/simulations"],
  ["Sistem İzleme", "/monitoring"],
  ["Siparişler", "/orders"],
  ["Ödemeler", "/payments"],
] as const

async function expectNoHorizontalOverflow(page: import("@playwright/test").Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  )

  expect(overflow).toBeLessThanOrEqual(1)
}

async function openNavigation(
  page: import("@playwright/test").Page,
  isMobile: boolean
) {
  if (!isMobile) {
    return
  }

  const sidebar = page.locator("[data-mobile='true']")

  if (!(await sidebar.isVisible())) {
    await page
      .getByRole("button", { name: "Kenar çubuğunu aç veya kapat" })
      .click()
    await expect(sidebar).toBeVisible()
  }
}

async function authenticateContext(page: import("@playwright/test").Page) {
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
}

test("kök adres oturumlu kullanıcıyı kontrol paneline yönlendirir", async ({
  page,
  isMobile,
}) => {
  await authenticateContext(page)
  await page.goto("/")
  await expect(page).toHaveURL(/\/dashboard$/)
  await expect(
    page.getByRole("heading", { name: "Kontrol Paneli" }).first()
  ).toBeVisible()
  await expect(page.getByText(/Sistem olayları ve operasyonel özet/)).toBeVisible()
  await expect(page.getByText("Gösterilecek olay kaydı bulunmuyor.")).toBeVisible()

  if (!isMobile) {
    await expect(page.getByText("Geliştirici")).toBeVisible()
  }

  await expectNoHorizontalOverflow(page)
})

test("menü bağlantıları doğru sayfayı açar ve aktif öğeyi işaretler", async ({
  page,
  isMobile,
}) => {
  await authenticateContext(page)
  await page.goto("/dashboard")

  for (const [title, href] of routes) {
    await openNavigation(page, isMobile)
    await page
      .locator("[data-sidebar='sidebar']")
      .getByRole("link", { name: title })
      .click()
    if (isMobile) {
      await expect(page.locator("[data-mobile='true']")).toBeHidden()
    }
    await expect(page).toHaveURL(new RegExp(`${href}$`), { timeout: 15_000 })
    await expect(page.getByRole("heading", { name: title }).first()).toBeVisible()
    await openNavigation(page, isMobile)
    await expect(page.getByRole("link", { name: title })).toHaveAttribute(
      "aria-current",
      "page"
    )
    await expectNoHorizontalOverflow(page)
  }
})

test("tema tercihi açık ve koyu arasında değişir", async ({ page }) => {
  await authenticateContext(page)
  await page.goto("/dashboard")
  const toggle = page.getByRole("button", { name: /temaya geç/i })
  await toggle.click()

  const theme = await page.evaluate(() => ({
    dark: document.documentElement.classList.contains("dark"),
    stored: localStorage.getItem("incidentops-theme"),
  }))

  expect(theme.stored === "light" || theme.stored === "dark").toBe(true)
  expect(theme.dark).toBe(theme.stored === "dark")

  await toggle.click()
  const nextTheme = await page.evaluate(() =>
    localStorage.getItem("incidentops-theme")
  )
  expect(nextTheme).not.toBe(theme.stored)
})

test("masaüstünde kenar çubuğu daralır", async ({ page, isMobile }) => {
  test.skip(isMobile, "Daraltma masaüstü yerleşimine aittir")
  await authenticateContext(page)
  await page.goto("/dashboard")

  await page.getByRole("button", { name: "Kenar çubuğunu aç veya kapat" }).first().click()
  await expect(page.locator("[data-slot='sidebar']")).toHaveAttribute(
    "data-state",
    "collapsed"
  )
  await expect(page.getByRole("link", { name: "Kontrol Paneli" })).toBeVisible()
  await expectNoHorizontalOverflow(page)
})

test("mobilde kenar çubuğu açılıp kapanır", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Mobil yerleşim ayrı doğrulanır")
  await authenticateContext(page)
  await page.goto("/dashboard")

  const sidebar = page.locator("[data-mobile='true']")
  await expect(sidebar).toBeHidden()

  await page.getByRole("button", { name: "Kenar çubuğunu aç veya kapat" }).click()
  await expect(sidebar).toBeVisible()
  await expect(page.getByRole("link", { name: "Ödemeler" })).toBeVisible()

  await page.keyboard.press("Escape")
  await expect(sidebar).toBeHidden()
  await expectNoHorizontalOverflow(page)
})
