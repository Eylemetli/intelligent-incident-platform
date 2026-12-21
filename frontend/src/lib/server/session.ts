import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { cache } from "react"

import type { SessionUser } from "@/lib/auth/schemas"
import { AuthServiceError, getProfileFromAuthService } from "@/lib/server/auth-client"
import { SESSION_COOKIE_NAME } from "@/lib/server/session-cookie"

export type ServerSessionResult =
  | {
      status: "authenticated"
      user: SessionUser
    }
  | {
      status: "unauthenticated"
      user: null
    }
  | {
      status: "unavailable"
      user: null
      message: string
    }

// Aynı sunucu render'ı içinde mükerrer /auth/profile çağrılarını önler; istekler arası önbellek tutmaz.
export const getServerSession = cache(
  async (): Promise<ServerSessionResult> => {
    const cookieStore = await cookies()
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value

    if (!token) {
      return {
        status: "unauthenticated",
        user: null,
      }
    }

    try {
      const profile = await getProfileFromAuthService(token)
      return {
        status: "authenticated",
        user: {
          id: profile.user.sub,
          email: profile.user.email,
          role: profile.user.role,
        },
      }
    } catch (error) {
      if (error instanceof AuthServiceError) {
        if (error.statusCode === 401) {
          return {
            status: "unauthenticated",
            user: null,
          }
        }

        return {
          status: "unavailable",
          user: null,
          message: error.message,
        }
      }

      return {
        status: "unavailable",
        user: null,
        message: "Kimlik doğrulama servisine şu anda ulaşılamıyor.",
      }
    }
  }
)

export async function requireAuthenticatedSession(): Promise<
  Extract<ServerSessionResult, { status: "authenticated" | "unavailable" }>
> {
  const session = await getServerSession()
  if (session.status === "unauthenticated") {
    redirect("/login")
  }
  return session
}
