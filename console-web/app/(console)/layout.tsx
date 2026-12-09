"use client"

import * as React from "react"
import { usePathname, useRouter } from "next/navigation"
import { CloudOff, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Shell } from "@/components/shell"
import { useNav, type NavItem } from "@/components/nav"
import { NoAccess } from "@/components/page-states"
import { useAuth } from "@/lib/auth"

// Pages every signed-in person may open, besides their own menu (an invoice opens from Orders)
const ALWAYS = ["/account", "/invoices"]

/** A page opens only if its menu entry (or a page under it) is in this person's menu */
function canOpen(path: string, nav: { groups: { items: NavItem[] }[]; settings: NavItem | null }) {
  const hrefs = [...nav.groups.flatMap((g) => g.items.map((i) => i.href)), ...(nav.settings ? [nav.settings.href] : []), ...ALWAYS]
  return hrefs.some((h) => path === h || (h !== "/" && path.startsWith(`${h}/`)))
}

// Every signed-in page: a session is needed; without one, sign in first.
export default function ConsoleLayout({ children }: { children: React.ReactNode }) {
  const { status } = useAuth()
  const router = useRouter()
  const pathname = usePathname()
  const nav = useNav()
  React.useEffect(() => {
    if (status === "anonymous") router.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`)
  }, [status, router])

  if (status === "unavailable") {
    return (
      <div className="grid min-h-svh place-items-center p-6 text-center text-sm text-muted-foreground">
        <div className="grid justify-items-center gap-3">
          <CloudOff className="size-6" />
          <p className="font-medium text-foreground">The Console can’t be reached right now</p>
          <Button variant="outline" onClick={() => window.location.reload()}>Try again</Button>
        </div>
      </div>
    )
  }
  if (status !== "authenticated") return <div className="grid min-h-svh place-items-center"><Loader2 className="size-5 animate-spin text-muted-foreground" aria-label="Loading" /></div>
  // Typed or old links to another role's page: say so, instead of an empty page with errors
  return <Shell>{canOpen(pathname, nav) ? children : <NoAccess />}</Shell>
}
