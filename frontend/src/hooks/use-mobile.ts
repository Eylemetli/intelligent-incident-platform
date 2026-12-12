"use client"

import { useSyncExternalStore } from "react"

const MOBILE_BREAKPOINT = 768

const MOBILE_QUERY = `(max-width: ${MOBILE_BREAKPOINT - 1}px)`

// Ekran boyutundaki değişiklikleri dinler.
function subscribe(callback: () => void) {
  const mediaQuery = window.matchMedia(MOBILE_QUERY)

  mediaQuery.addEventListener("change", callback)

  return () => {
    mediaQuery.removeEventListener("change", callback)
  }
}

// Tarayıcıdaki güncel ekran durumunu döndürür.
function getSnapshot() {
  return window.matchMedia(MOBILE_QUERY).matches
}

// Sunucu tarafında varsayılan ekran durumu.
function getServerSnapshot() {
  return false
}

export function useIsMobile() {
  return useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot
  )
}