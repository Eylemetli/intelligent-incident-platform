"use client"

import { usePathname } from "next/navigation"

import { ThemeToggle } from "@/components/layout/theme-toggle"
import { Separator } from "@/components/ui/separator"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { findNavContext } from "@/types/navigation"

export function AppHeader() {
  const current = findNavContext(usePathname())
  const title = current?.item.title ?? "Sayfa"
  const groupLabel = current?.group.label ?? "Operasyon"

  return (
    <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b border-border bg-background/95 px-3 backdrop-blur md:px-4">
      <SidebarTrigger aria-label="Kenar çubuğunu aç veya kapat" />
      <Separator orientation="vertical" className="h-4" />
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <nav
          aria-label="Konum"
          className="hidden min-w-0 items-center gap-2 text-sm text-muted-foreground md:flex"
        >
          <span className="truncate">{groupLabel}</span>
          <span aria-hidden="true">/</span>
        </nav>
        <h1 className="truncate text-sm font-semibold">{title}</h1>
      </div>
      <ThemeToggle />
    </header>
  )
}
