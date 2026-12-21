import http from "node:http"

const PORT = 3199

const server = http.createServer((req, res) => {
  if (req.method === "POST" && req.url === "/auth/login") {
    let body = ""
    req.on("data", (chunk) => {
      body += chunk
    })
    req.on("end", () => {
      try {
        const parsed = JSON.parse(body)
        if (parsed.email === "e2e@example.com" && parsed.password === "StrongPassword123!") {
          res.writeHead(200, { "Content-Type": "application/json" })
          res.end(
            JSON.stringify({
              accessToken: "e2e-valid-jwt-token",
              tokenType: "Bearer",
              expiresIn: 900,
            })
          )
          return
        }
      } catch {
        // invalid json
      }
      res.writeHead(401, { "Content-Type": "application/json" })
      res.end(JSON.stringify({ message: "E-posta veya şifre hatalı" }))
    })
    return
  }

  if (req.method === "GET" && req.url === "/auth/profile") {
    const auth = req.headers.authorization
    if (auth === "Bearer e2e-valid-jwt-token") {
      res.writeHead(200, { "Content-Type": "application/json" })
      res.end(
        JSON.stringify({
          message: "Korumalı profile erişim başarılı",
          user: {
            sub: "e2e-user-1",
            email: "e2e@example.com",
            role: "developer",
          },
        })
      )
      return
    }

    if (auth === "Bearer e2e-unavailable-token") {
      res.writeHead(503, { "Content-Type": "application/json" })
      res.end(JSON.stringify({ message: "Service Unavailable" }))
      return
    }

    res.writeHead(401, { "Content-Type": "application/json" })
    res.end(JSON.stringify({ message: "Geçersiz veya süresi dolmuş token" }))
    return
  }

  if (req.method === "GET" && req.url === "/orders") {
    const auth = req.headers.authorization
    if (auth === "Bearer e2e-valid-jwt-token") {
      res.writeHead(200, { "Content-Type": "application/json" })
      res.end(JSON.stringify([]))
      return
    }

    res.writeHead(401, { "Content-Type": "application/json" })
    res.end(JSON.stringify({ message: "Yetkisiz" }))
    return
  }

  res.writeHead(404, { "Content-Type": "application/json" })
  res.end(JSON.stringify({ message: "Not Found" }))
})

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Mock Auth Service listening on http://127.0.0.1:${PORT}`)
})
