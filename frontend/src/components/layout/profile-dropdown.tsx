"use client"

import { ChevronsUpDown, LogOut } from "lucide-react"
import { toast } from "sonner"

import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { SidebarMenuButton, useSidebar } from "@/components/ui/sidebar"
import { useLogoutMutation } from "@/features/auth/auth-api"
import type { SessionUser, UserRole } from "@/lib/auth/schemas"

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: "Yönetici",
  manager: "Operasyon Yöneticisi",
  developer: "Geliştirici",
}

export function getEmailDisplayLabel(email: string): string {
  const [localPart] = email.split("@")
  return localPart || email
}

export function getAvatarInitials(email: string): string {
  const localPart = getEmailDisplayLabel(email)
  const segments = localPart.split(/[._-]+/).filter(Boolean)
  if (segments.length >= 2) {
    return `${segments[0][0]}${segments[1][0]}`.toUpperCase()
  }
  return localPart.slice(0, 2).toUpperCase() || "IO"
}

interface ProfileDropdownProps {
  user: SessionUser
  onLoggedOut?: () => void
}

export function ProfileDropdown({ user, onLoggedOut }: ProfileDropdownProps) {
  const { isMobile, setOpenMobile } = useSidebar()
  const logoutMutation = useLogoutMutation()

  const displayLabel = getEmailDisplayLabel(user.email)
  const initials = getAvatarInitials(user.email)
  const roleLabel = ROLE_LABELS[user.role]

  const handleLogout = async () => {
    if (logoutMutation.isPending) return

    try {
      await logoutMutation.mutateAsync()
      if (isMobile) {
        setOpenMobile(false)
      }
      if (onLoggedOut) {
        onLoggedOut()
      } else {
        window.location.replace("/login")
      }
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Çıkış yapılırken beklenmeyen bir hata oluştu."
      toast.error(message)
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <SidebarMenuButton
          size="lg"
          aria-label="Kullanıcı profili menüsü"
          className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
        >
          <Avatar className="size-8 rounded-full border border-sidebar-border">
            <AvatarFallback className="bg-sidebar-primary text-xs font-semibold text-sidebar-primary-foreground">
              {initials}
            </AvatarFallback>
          </Avatar>
          <div className="grid flex-1 text-left text-sm leading-tight group-data-[collapsible=icon]:hidden">
            <span className="truncate font-medium">{displayLabel}</span>
            <span className="truncate text-xs text-muted-foreground">
              {roleLabel}
            </span>
          </div>
          <ChevronsUpDown
            className="ml-auto size-4 shrink-0 text-muted-foreground group-data-[collapsible=icon]:hidden"
            aria-hidden="true"
          />
        </SidebarMenuButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side={isMobile ? "bottom" : "right"}
        align="end"
        sideOffset={8}
        className="w-60"
      >
        <DropdownMenuLabel className="font-normal">
          <div className="flex items-center gap-2.5 py-1">
            <Avatar className="size-8 rounded-full border border-border">
              <AvatarFallback className="bg-primary text-xs font-semibold text-primary-foreground">
                {initials}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-foreground">
                {user.email}
              </p>
              <p className="truncate text-xs text-muted-foreground">
                {roleLabel}
              </p>
            </div>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={logoutMutation.isPending}
          onSelect={(event) => {
            event.preventDefault()
            void handleLogout()
          }}
          className="text-destructive focus:text-destructive"
        >
          <LogOut className="size-4" aria-hidden="true" />
          <span>
            {logoutMutation.isPending ? "Çıkış yapılıyor..." : "Çıkış Yap"}
          </span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
