import type { NextRequest } from "next/server"

import { checkAllServicesHealth } from "@/lib/server/health-client"
import { jsonNoStore } from "@/lib/server/request-security"
import { getSessionTokenFromRequest } from "@/lib/server/session-cookie"

export async function GET(request: NextRequest) {
  const token = getSessionTokenFromRequest(request)
  if (!token) {
    return jsonNoStore({ error: "Oturum bulunamadı." }, { status: 401 })
  }

  const health = await checkAllServicesHealth()
  return jsonNoStore(health, { status: 200 })
}
