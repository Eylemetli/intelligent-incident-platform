import { spawn, spawnSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import http from "node:http"
import path from "node:path"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const frontendDir = path.resolve(__dirname, "..")
const repoRoot = path.resolve(frontendDir, "..")
const authServiceDir = path.join(repoRoot, "backend", "auth-service")
const orderServiceDir = path.join(repoRoot, "backend", "order-service")
const require = createRequire(path.join(authServiceDir, "package.json"))
const orderRequire = createRequire(path.join(orderServiceDir, "package.json"))

const { Client } = require("pg")
const { DataSource } = require("typeorm")
const { User } = require(path.join(authServiceDir, "dist", "users", "entities", "user.entity.js"))
const {
  CreateUsersTable1793698075811,
} = require(path.join(
  authServiceDir,
  "dist",
  "database",
  "migrations",
  "1793698075811-CreateUsersTable.js"
))
const { Order } = orderRequire(
  path.join(orderServiceDir, "dist", "orders", "entities", "order.entity.js")
)
const {
  CreateOrdersTable1793709965597,
} = orderRequire(
  path.join(
    orderServiceDir,
    "dist",
    "database",
    "migrations",
    "1793709965597-CreateOrdersTable.js"
  )
)


function loadEnvDefaults(envPath) {
  if (!existsSync(envPath)) return {}
  const parsed = {}
  for (const rawLine of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith("#")) continue
    const eqIdx = line.indexOf("=")
    if (eqIdx === -1) continue
    const key = line.slice(0, eqIdx).trim()
    const val = line.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, "")
    parsed[key] = val
  }
  return parsed
}

const fileEnv = loadEnvDefaults(path.join(authServiceDir, ".env"))
const dbHost = process.env.DB_HOST ?? fileEnv.DB_HOST ?? "127.0.0.1"
const dbPort = Number(process.env.DB_PORT ?? fileEnv.DB_PORT ?? 5432)
const dbUser = process.env.DB_USERNAME ?? fileEnv.DB_USERNAME ?? "incident_user"
const dbPassword = process.env.DB_PASSWORD ?? fileEnv.DB_PASSWORD ?? ""
const testDbName = `iip_test_auth_e2e_${Date.now()}`
const testOrderDbName = `iip_test_order_e2e_${Date.now()}`
const authPort = 3101
const controlPort = 3102
const orderPort = 3103
const frontendPort = 3002

const testJwtSecret = "real-e2e-jwt-secret-test-only-32chars"
const testAdminPassword = process.env.TEST_DEMO_ADMIN_PASSWORD ?? "TestAdminPass123!"
const testManagerPassword = process.env.TEST_DEMO_MANAGER_PASSWORD ?? "TestManagerPass123!"

async function waitForHttp(url, timeoutMs = 60_000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url)
      if (res.status < 500) return
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 300))
  }
  throw new Error(`Timed out waiting for ${url}`)
}

function killProcessTree(child) {
  if (!child || child.killed) return Promise.resolve()
  return new Promise((resolve) => {
    if (process.platform === "win32") {
      spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" })
      resolve()
    } else {
      child.once("exit", () => resolve())
      child.kill("SIGTERM")
      setTimeout(resolve, 2000)
    }
  })
}

async function main() {
  if (!dbPassword) {
    throw new Error(
      "DB_PASSWORD is required to run real-backend E2E tests against PostgreSQL. Set $env:DB_PASSWORD in PowerShell or configure backend/auth-service/.env."
    )
  }
  if (!existsSync(path.join(authServiceDir, "dist", "main.js"))) {
    throw new Error("backend/auth-service/dist/main.js not found. Run pnpm build in backend/auth-service first.")
  }
  if (!existsSync(path.join(orderServiceDir, "dist", "main.js"))) {
    throw new Error("backend/order-service/dist/main.js not found. Run pnpm build in backend/order-service first.")
  }

  const adminClient = new Client({
    host: dbHost,
    port: dbPort,
    user: dbUser,
    password: dbPassword,
    database: "postgres",
  })
  await adminClient.connect()
  await adminClient.query(`CREATE DATABASE "${testDbName}"`)
  await adminClient.query(`CREATE DATABASE "${testOrderDbName}"`)
  await adminClient.end()

  let authProcess = null
  let orderProcess = null
  let frontendProcess = null
  let controlServer = null

  const startAuthService = async () => {
    if (authProcess && !authProcess.killed) return
    authProcess = spawn(process.execPath, [path.join(authServiceDir, "dist", "main.js")], {
      cwd: authServiceDir,
      env: {
        ...process.env,
        NODE_ENV: "test",
        PORT: String(authPort),
        DB_HOST: dbHost,
        DB_PORT: String(dbPort),
        DB_USERNAME: dbUser,
        DB_PASSWORD: dbPassword,
        DB_DATABASE: testDbName,
        JWT_SECRET: testJwtSecret,
        JWT_EXPIRES_IN_SECONDS: "900",
        CORS_ORIGINS: `http://127.0.0.1:${frontendPort}`,
      },
      stdio: "pipe",
    })
    await waitForHttp(`http://127.0.0.1:${authPort}/health`, 30_000)
  }

  const stopAuthService = async () => {
    if (authProcess) {
      await killProcessTree(authProcess)
      authProcess = null
    }
  }

  const startOrderService = async () => {
    if (orderProcess && !orderProcess.killed) return
    orderProcess = spawn(process.execPath, [path.join(orderServiceDir, "dist", "main.js")], {
      cwd: orderServiceDir,
      env: {
        ...process.env,
        NODE_ENV: "test",
        PORT: String(orderPort),
        DB_HOST: dbHost,
        DB_PORT: String(dbPort),
        DB_USERNAME: dbUser,
        DB_PASSWORD: dbPassword,
        DB_DATABASE: testOrderDbName,
        JWT_SECRET: testJwtSecret,
        CORS_ORIGINS: `http://127.0.0.1:${frontendPort}`,
      },
      stdio: "pipe",
    })
    await waitForHttp(`http://127.0.0.1:${orderPort}/health`, 30_000)
  }

  const stopOrderService = async () => {
    if (orderProcess) {
      await killProcessTree(orderProcess)
      orderProcess = null
    }
  }

  try {
    const extClient = new Client({
      host: dbHost,
      port: dbPort,
      user: dbUser,
      password: dbPassword,
      database: testDbName,
    })
    await extClient.connect()
    await extClient.query('CREATE EXTENSION IF NOT EXISTS "uuid-ossp"')
    await extClient.end()

    const migrationDs = new DataSource({
      type: "postgres",
      host: dbHost,
      port: dbPort,
      username: dbUser,
      password: dbPassword,
      database: testDbName,
      entities: [User],
      migrations: [CreateUsersTable1793698075811],
      synchronize: false,
    })
    await migrationDs.initialize()

    try {
      await migrationDs.runMigrations()

      // Test veritabanının doğrulanması
      const [databaseInfo] = await migrationDs.query(
        "SELECT current_database() AS database"
      )

      if (databaseInfo.database !== testDbName) {
        throw new Error("Seed database isolation check failed")
      }

      console.log(`[real-e2e] Verified database: ${testDbName}`)

      const orderExtClient = new Client({
        host: dbHost,
        port: dbPort,
        user: dbUser,
        password: dbPassword,
        database: testOrderDbName,
      })
      await orderExtClient.connect()
      await orderExtClient.query('CREATE EXTENSION IF NOT EXISTS "uuid-ossp"')
      await orderExtClient.end()

      const orderMigrationDs = new DataSource({
        type: "postgres",
        host: dbHost,
        port: dbPort,
        username: dbUser,
        password: dbPassword,
        database: testOrderDbName,
        entities: [Order],
        migrations: [CreateOrdersTable1793709965597],
        synchronize: false,
      })
      await orderMigrationDs.initialize()
      try {
        await orderMigrationDs.runMigrations()
        const [orderDbInfo] = await orderMigrationDs.query(
          "SELECT current_database() AS database"
        )
        if (orderDbInfo.database !== testOrderDbName) {
          throw new Error("Order database isolation check failed")
        }
        console.log(`[real-e2e] Verified database: ${testOrderDbName}`)
      } finally {
        await orderMigrationDs.destroy()
      }

      // Seed için test ortamı değişkenleri
      const seedEnv = {
        ...process.env,
        NODE_ENV: "test",
        ALLOW_DEMO_SEED: "true",
        DEMO_ADMIN_PASSWORD: testAdminPassword,
        DEMO_MANAGER_PASSWORD: testManagerPassword,
        DB_HOST: dbHost,
        DB_PORT: String(dbPort),
        DB_USERNAME: dbUser,
        DB_PASSWORD: dbPassword,
        DB_DATABASE: testDbName,
      }

const { seedDemoAccounts } = require(path.join(
        authServiceDir,
        "dist",
        "database",
        "seed-demo.js"
      ))

      // Varsayılan DataSource yerine izole DataSource kullan
      const seedResults = await seedDemoAccounts({
        dataSource: migrationDs,
        env: seedEnv,
      })

      if (
        seedResults.length !== 2 ||
        seedResults.some((result) => result.action !== "created")
      ) {
        throw new Error("Fresh test database seeding failed")
      }
    } finally {
      await migrationDs.destroy()
    }

    await startAuthService()
    await startOrderService()

    controlServer = http.createServer(async (req, res) => {
      if (req.method === "POST" && req.url === "/stop-auth") {
        await stopAuthService()
        res.writeHead(200, { "Content-Type": "application/json" })
        res.end(JSON.stringify({ stopped: true }))
        return
      }
      if (req.method === "POST" && req.url === "/start-auth") {
        await startAuthService()
        res.writeHead(200, { "Content-Type": "application/json" })
        res.end(JSON.stringify({ started: true }))
        return
      }
      if (req.method === "POST" && req.url === "/stop-order") {
        await stopOrderService()
        res.writeHead(200, { "Content-Type": "application/json" })
        res.end(JSON.stringify({ stopped: true }))
        return
      }
      if (req.method === "POST" && req.url === "/start-order") {
        await startOrderService()
        res.writeHead(200, { "Content-Type": "application/json" })
        res.end(JSON.stringify({ started: true }))
        return
      }
      if (req.method === "GET" && req.url?.startsWith("/db-order")) {
        const parsedUrl = new URL(req.url, `http://127.0.0.1:${controlPort}`)
        const id = parsedUrl.searchParams.get("id")
        if (!id) {
          res.writeHead(400)
          res.end()
          return
        }
        const dbClient = new Client({
          host: dbHost,
          port: dbPort,
          user: dbUser,
          password: dbPassword,
          database: testOrderDbName,
        })
        try {
          await dbClient.connect()
          const result = await dbClient.query(
            "SELECT id, user_id, order_number, total_amount, currency, status FROM orders WHERE id = $1",
            [id]
          )
          res.writeHead(200, { "Content-Type": "application/json" })
          res.end(JSON.stringify(result.rows[0] ?? null))
        } finally {
          await dbClient.end().catch(() => {})
        }
        return
      }
      res.writeHead(404)
      res.end()
    })
    await new Promise((resolve) => controlServer.listen(controlPort, "127.0.0.1", resolve))

    const nextCli = path.join(
      frontendDir,
      "node_modules",
      "next",
      "dist",
      "bin",
      "next"
    )

    frontendProcess = spawn(
      process.execPath,
      [
        nextCli,
        "dev",
        "--hostname",
        "127.0.0.1",
        "--port",
        String(frontendPort),
      ],
      {
        cwd: frontendDir,
        env: {
          ...process.env,
          NODE_ENV: "development",
          AUTH_SERVICE_URL: `http://127.0.0.1:${authPort}`,
          ORDER_SERVICE_URL: `http://127.0.0.1:${orderPort}`,
          APP_ORIGIN: `http://127.0.0.1:${frontendPort}`,
        },
        stdio: "inherit",
        shell: false,
      }
    )
    await waitForHttp(`http://127.0.0.1:${frontendPort}/login`, 90_000)

    const playwrightCli = path.join(
      frontendDir,
      "node_modules",
      "@playwright",
      "test",
      "cli.js"
    )

    const pwResult = await new Promise((resolve, reject) => {
      const playwrightProcess = spawn(
        process.execPath,
        [playwrightCli, "test", "--config=playwright.real.config.ts"],
        {
          cwd: frontendDir,
          env: {
            ...process.env,
            REAL_AUTH_URL: `http://127.0.0.1:${authPort}`,
            REAL_CONTROL_URL: `http://127.0.0.1:${controlPort}`,
            REAL_JWT_SECRET: testJwtSecret,
            TEST_DEMO_ADMIN_PASSWORD: testAdminPassword,
            TEST_DEMO_MANAGER_PASSWORD: testManagerPassword,
          },
          stdio: "inherit",
          shell: false,
        }
      )

      playwrightProcess.once("error", reject)

      playwrightProcess.once("close", (code) => {
        resolve(code ?? 1)
      })
    })

    process.exitCode = pwResult
  } finally {
    if (controlServer) {
      await new Promise((resolve) => controlServer.close(resolve))
    }
    await stopOrderService()
    await stopAuthService()
    await killProcessTree(frontendProcess)

    const cleanupClient = new Client({
      host: dbHost,
      port: dbPort,
      user: dbUser,
      password: dbPassword,
      database: "postgres",
    })
    try {
      await cleanupClient.connect()
      for (const dbToDrop of [testDbName, testOrderDbName]) {
        await cleanupClient.query(
          `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
          [dbToDrop]
        )
        await cleanupClient.query(`DROP DATABASE IF EXISTS "${dbToDrop}"`)
      }
    } finally {
      await cleanupClient.end().catch(() => { })
    }
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
