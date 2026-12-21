import { jsonNoStore } from "@/lib/server/request-security"

export async function GET() {
  return jsonNoStore({ status: "ok" }, { status: 200 })
}
