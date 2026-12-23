"use client"

import * as React from "react"
import Link from "next/link"
import { AlertTriangle, Bot, Cpu, History, Plus, Server, Settings2, Wallet } from "lucide-react"
import { CREDIT_INR } from "@contracts/ai"
import { Button, buttonVariants } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Chip, Empty, Failed, Loading, Page, Panel, Stat, StatGrid } from "@/components/kit"
import { CreditsDialog, type CreditsTarget } from "@/components/ai-credits-dialog"
import { AiHealthBanner, CreditsAsked, UsageBar, pctOf, toTarget, type AiUsageResponse } from "@/components/ai-usage"
import { useAuth } from "@/lib/auth"
import { useApi } from "@/lib/use-api"
import { cn } from "@/lib/utils"

// AI › Usage: how many credits each business has used this month, who is close to running out,
// and + Credits. Sellers and partners see only their own businesses and never AHEAD's cost.
// Admin also sees the cost and margin, and opens Models.

const fmt = (n: number, d = 0) => n.toLocaleString("en-IN", { maximumFractionDigits: d, minimumFractionDigits: d })
const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" })

export default function AiUsagePage() {
  const { is } = useAuth()
  const usage = useApi<AiUsageResponse>("/ai/usage")
  const [adding, setAdding] = React.useState<CreditsTarget | null>(null)
  if (usage.error && !usage.data) return <Failed error={usage.error} onRetry={usage.reload} />
  if (!usage.data) return <Loading rows={6} />
  const { data, totals, showCost, canGiveFree } = usage.data
  const near = data.filter((r) => pctOf(r) >= 80 && r.extra.left === 0)
  const late = data.filter((r) => r.late && r.used > 0)
  return (
    <Page
      title="AI"
      subtitle="Credits each business has used this month. 1 credit = ₹0.10; plan credits reset every month, extra credits don’t."
      actions={
        is("admin") ? (
          <Link href="/ai/models" className={buttonVariants({ variant: "outline" })}><Settings2 /> Models <Chip tone="violet" className="ml-1 h-5">Admin</Chip></Link>
        ) : undefined
      }
    >
      <AiHealthBanner health={usage.data.health} />
      <StatGrid cols={showCost ? 4 : 3}>
        <Stat label="Credits used this month" value={fmt(totals.credits)} hint={`${fmt(totals.requests)} requests`} icon={Bot} index={0} />
        <Stat label="Businesses near the limit" value={fmt(near.length)} hint="80% or more of the plan’s credits" icon={AlertTriangle} tone={near.length ? "warn" : undefined} index={1} />
        {showCost ? (
          <>
            <Stat label="AHEAD’s model cost" value={`₹${fmt(totals.costInr ?? 0, 2)}`} hint={`US$${fmt(totals.costUsd ?? 0, 4)}`} icon={Wallet} index={2} />
            <Stat label="Margin on credits used" value={totals.margin == null ? "—" : `${totals.margin}%`} hint={`₹${fmt(totals.credits * CREDIT_INR, 2)} of credits`} icon={Server} tone={totals.margin != null && totals.margin < 30 ? "warn" : "good"} index={3} />
          </>
        ) : (
          <Stat label="Businesses using AI" value={fmt(data.filter((r) => r.used > 0).length)} hint={`of ${fmt(data.length)}`} icon={Cpu} index={2} />
        )}
      </StatGrid>

      {(near.length > 0 || late.length > 0) && (
        <div className="grid gap-1 rounded-2xl border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-sm text-amber-900 dark:text-amber-200">
          {near.length > 0 && <p><AlertTriangle className="mr-1.5 inline size-4" />{near.map((r) => r.name).join(", ")} {near.length === 1 ? "has" : "have"} used 80% or more of this month’s credits. Add credits or move to a bigger plan.</p>}
          {late.length > 0 && <p><History className="mr-1.5 inline size-4" />{late.map((r) => r.name).join(", ")}: the ERP hasn’t reported for over a day, so the numbers may be old.</p>}
        </div>
      )}

      <Panel padded={false} title="By business" description="Most used first. From each ERP’s hourly report: counts only, never questions or answers.">
        {data.length === 0 ? (
          <div className="p-5"><Empty icon={Bot} title="No businesses yet" text="Businesses show here once they are set up." /></div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Business</TableHead>
                  <TableHead>Plan</TableHead>
                  <TableHead className="min-w-56">Credits this month</TableHead>
                  <TableHead className="text-right">Extra left</TableHead>
                  <TableHead>Resets</TableHead>
                  {showCost && <TableHead className="text-right">Cost ₹</TableHead>}
                  <TableHead>Last report</TableHead>
                  <TableHead className="w-28" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="font-medium"><Link href={`/businesses/${r.id}`} className="hover:underline">{r.name}</Link><CreditsAsked ask={r.ask} /></TableCell>
                    <TableCell>{r.plan}</TableCell>
                    <TableCell><UsageBar row={r} /></TableCell>
                    <TableCell className="text-right tabular-nums">{r.extra.left ? fmt(r.extra.left) : "—"}</TableCell>
                    <TableCell className="whitespace-nowrap">{r.resetsOn ? day(r.resetsOn) : "—"}</TableCell>
                    {showCost && <TableCell className="text-right tabular-nums">{r.costInr ? fmt(r.costInr, 2) : "—"}</TableCell>}
                    <TableCell className={cn("whitespace-nowrap", r.late && "text-red-700 dark:text-red-400")}>
                      {r.reportedAt ? new Date(r.reportedAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "Not yet"}
                    </TableCell>
                    <TableCell className="text-right">
                      {r.status !== "closed" && <Button size="sm" variant="outline" onClick={() => setAdding(toTarget(r))}><Plus /> Credits</Button>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Panel>
      {adding && <CreditsDialog target={adding} canGiveFree={canGiveFree} onClose={() => setAdding(null)} onDone={() => { setAdding(null); void usage.reload() }} />}
    </Page>
  )
}
