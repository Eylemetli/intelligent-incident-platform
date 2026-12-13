"use client"

import { Eye, EyeOff } from "lucide-react"
import { forwardRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

interface PasswordFieldProps
  extends Omit<React.ComponentProps<typeof Input>, "type"> {
  id: string
  label: string
  error?: string
}

export const PasswordField = forwardRef<HTMLInputElement, PasswordFieldProps>(
  function PasswordField({ id, label, error, className, ...props }, ref) {
    const [visible, setVisible] = useState(false)
    const errorId = error ? `${id}-error` : undefined

    return (
      <div className="space-y-1.5">
        <Label htmlFor={id}>{label}</Label>
        <div className="relative">
          <Input
            ref={ref}
            id={id}
            type={visible ? "text" : "password"}
            aria-invalid={error ? true : undefined}
            aria-describedby={errorId}
            className={className ? `pr-10 ${className}` : "pr-10"}
            {...props}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={visible ? "Şifreyi gizle" : "Şifreyi göster"}
            aria-pressed={visible}
            onClick={() => setVisible((prev) => !prev)}
            className="absolute top-1/2 right-1 -translate-y-1/2 text-muted-foreground hover:text-foreground"
          >
            {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </Button>
        </div>
        {error ? (
          <p id={errorId} role="alert" className="text-xs text-destructive">
            {error}
          </p>
        ) : null}
      </div>
    )
  }
)
