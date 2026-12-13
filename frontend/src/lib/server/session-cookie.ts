import type { NextRequest, NextResponse } from "next/server"

export const SESSION_COOKIE_NAME = "incidentops_session"

export function buildSessionCookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: maxAgeSeconds,
  }
}

export function calculateSafeSessionMaxAge(
  expiresInSeconds: number,
  profileExpSeconds?: number,
  nowMs = Date.now()
): number {
  const remainingFromExpiresIn = Math.max(0, Math.floor(expiresInSeconds))
  if (typeof profileExpSeconds !== "number") {
    return remainingFromExpiresIn
  }

  const nowSeconds = Math.ceil(nowMs / 1000)
  const remainingFromExp = Math.max(0, Math.floor(profileExpSeconds - nowSeconds))
  return Math.min(remainingFromExpiresIn, remainingFromExp)
}

export function setSessionCookie(
  response: NextResponse,
  accessToken: string,
  expiresInSeconds: number
): void {
  response.cookies.set(
    SESSION_COOKIE_NAME,
    accessToken,
    buildSessionCookieOptions(expiresInSeconds)
  )
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    ...buildSessionCookieOptions(0),
    expires: new Date(0),
  })
}

export function getSessionTokenFromRequest(
  request: NextRequest
): string | undefined {
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value
  return token && token.length > 0 ? token : undefined
}
