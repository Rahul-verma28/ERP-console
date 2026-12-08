import { ArrowLeft } from "lucide-react"
import { cn } from "@/lib/utils"
import { WEBSITE_URL } from "@/lib/site"

// The frame every signed-out Console page shares (sign in, forgot, set password): a dark
// panel on the left that says what this place is, the form on a light page on the right. Phones
// see only the form, with the logo on top. The panel stays dark in both themes.

export function Mark({ light = false }: { light?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <span className={cn("grid size-9 place-items-center rounded-xl text-base font-extrabold", light ? "bg-white text-[#141a3a]" : "bg-primary text-primary-foreground")}>A</span>
      <span className="grid leading-tight">
        <span className={cn("text-[15px] font-bold", light && "text-white")}>AHEAD Console</span>
        <span className={cn("text-[11px]", light ? "text-indigo-100/60" : "text-muted-foreground")}>Team · Vendors · Partners</span>
      </span>
    </span>
  )
}

export function AuthFrame({ panel, footer, children }: { panel: React.ReactNode; footer?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex min-h-svh bg-background">
      <aside className="relative hidden w-[44%] max-w-[680px] shrink-0 flex-col overflow-hidden bg-[#0b0f24] text-white lg:flex">
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_10%_0%,rgba(37,51,146,0.6),transparent_55%),radial-gradient(ellipse_at_90%_100%,rgba(88,56,190,0.5),transparent_55%)]" />
        <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.06] [background-image:linear-gradient(rgba(255,255,255,.6)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.6)_1px,transparent_1px)] [background-size:44px_44px] [mask-image:radial-gradient(ellipse_at_center,black,transparent_75%)]" />
        <div className="relative flex flex-1 flex-col px-10 py-9 xl:px-14">
          <Mark light />
          <div className="my-auto grid gap-12 py-10">{panel}</div>
          {footer && <div className="text-xs text-indigo-100/45">{footer}</div>}
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col bg-[#f8f9fc] dark:bg-background">
        <div className="flex min-h-14 items-center justify-between gap-3 px-5 pt-5 sm:px-8">
          <span className="lg:hidden">
            <Mark />
          </span>
          <a href={WEBSITE_URL} className="hidden items-center gap-1.5 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground lg:inline-flex">
            <ArrowLeft className="size-3.5" /> AHEAD website
          </a>
        </div>
        <main className="flex flex-1 items-start justify-center px-5 py-10 sm:items-center sm:px-8">
          <div className="w-full max-w-[400px] [&_[data-slot=input]]:h-11">{children}</div>
        </main>
      </div>
    </div>
  )
}

/** Headline of the left panel, with the last words in a soft gradient */
export function PanelHeadline({ title, accent, text }: { title: string; accent: string; text: string }) {
  return (
    <div className="grid max-w-md gap-3">
      <h2 className="text-[32px] leading-[1.15] font-bold tracking-tight text-balance">
        {title} <span className="bg-gradient-to-r from-indigo-300 to-violet-300 bg-clip-text text-transparent">{accent}</span>
      </h2>
      <p className="text-[15px] leading-relaxed text-indigo-100/70">{text}</p>
    </div>
  )
}

/** Title and line under it, the way every signed-out page opens */
export function AuthTitle({ title, subtitle, icon, tone = "primary" }: { title: React.ReactNode; subtitle?: React.ReactNode; icon?: React.ReactNode; tone?: "primary" | "success" | "danger" }) {
  return (
    <div className="mb-7 grid gap-2">
      {icon && (
        <span className={cn("mb-2 grid size-12 place-items-center rounded-2xl [&_svg]:size-6", tone === "success" ? "bg-emerald-500/10 text-emerald-600" : tone === "danger" ? "bg-destructive/10 text-destructive" : "bg-primary/10 text-primary")}>
          {icon}
        </span>
      )}
      <h1 className="text-[28px] leading-tight font-bold tracking-tight">{title}</h1>
      {subtitle && <p className="text-sm leading-relaxed text-muted-foreground">{subtitle}</p>}
    </div>
  )
}

/** A problem from the server, shown above the main button */
export function AuthError({ message }: { message: string | null }) {
  if (!message) return null
  return (
    <p className="rounded-xl border border-destructive/20 bg-destructive/5 px-3.5 py-2.5 text-sm text-destructive" role="alert">
      {message}
    </p>
  )
}

/** The big button every signed-out page ends with */
export const bigButton = "h-11 w-full shadow-[0_8px_20px_-8px] shadow-primary/60"
