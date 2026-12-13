export function PreparationPage({ description }: { description: string }) {
  return (
    <section className="rounded-xl border border-dashed border-border bg-card px-5 py-8 shadow-panel">
      <p className="text-sm font-medium">Hazırlık aşamasında</p>
      <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
        {description}
      </p>
    </section>
  )
}
