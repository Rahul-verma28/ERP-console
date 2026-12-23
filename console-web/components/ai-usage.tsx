"use client"

import type { CreditsTarget } from "@/components/ai-credits-dialog"
import { cn } from "@/lib/utils"

// AI use per business, shared by AI › Usage and the business page's AI card.

export interface AiUsageRow {
  id: string
  name: string
  plan: string
  status: string
  allowance: number
  used: number
  requests: number
  resetsOn: string | null
  extra: { given: number; left: number }
  /** A partner’s client asked for this many from its ERP; gone once credits are added */
  ask?: { credits: number; askedBy: string; askedAt: string } | null
  reportedAt: string | null
  late: boolean
  costUsd?: number
  costInr?: number
}
export interface AiUsageResponse {
  data: AiUsageRow[]
  totals: { credits: number; requests: number; costUsd?: number; costInr?: number; margin?: number | null }
  showCost: boolean
  canGiveFree: boolean
  health?: AiHealth
}

export const pctOf = (r: Pick<AiUsageRow, "used" | "allowance">) => (r.allowance > 0 ? Math.round((r.used / r.allowance) * 100) : r.used > 0 ? 100 : 0)
export const toTarget = (r: AiUsageRow): CreditsTarget => ({ id: r.id, name: r.name, plan: r.plan, allowance: r.allowance, used: r.used, extraLeft: r.extra.left, asked: r.ask?.credits })

const fmt = (n: number) => n.toLocaleString("en-IN")

/** Credits used of the plan's credits: amber from 80%, red from 90% */
export function UsageBar({ row }: { row: Pick<AiUsageRow, "used" | "allowance"> }) {
  const pct = pctOf(row)
  return (
    <div className="grid gap-1">
      <span className="text-sm tabular-nums">
        {fmt(row.used)} <span className="text-muted-foreground">/ {fmt(row.allowance)}</span>
        {pct >= 80 && <span className={cn("ml-2 text-xs font-medium", pct >= 90 ? "text-red-700 dark:text-red-400" : "text-amber-700 dark:text-amber-400")}>{pct}%</span>}
      </span>
      <span className="h-1.5 w-full max-w-48 overflow-hidden rounded-full bg-muted" aria-hidden>
        <span className={cn("block h-full rounded-full", pct >= 90 ? "bg-red-500" : pct >= 80 ? "bg-amber-500" : "bg-primary")} style={{ width: `${Math.min(100, pct)}%` }} />
      </span>
    </div>
  )
}

/** "Asked for 5,000 credits": a client waiting for its partner to add them */
export function CreditsAsked({ ask, className }: { ask: AiUsageRow["ask"]; className?: string }) {
  if (!ask) return null
  return <span className={cn("block max-w-52 text-xs font-medium whitespace-normal text-amber-800 dark:text-amber-300", className)}>{ask.askedBy} asked for {fmt(ask.credits)} credits on {new Date(ask.askedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</span>
}

export interface AiHealthProblem {
  kind: "provider" | "model"
  key: string
  problem: "no_balance" | "bad_key" | "unreachable" | "model_gone"
  detail: string
  firstAt: string
  lastAt: string
  count: number
}
export interface AiHealth {
  at: string | null
  problems: AiHealthProblem[]
}

const WHAT: Record<AiHealthProblem["problem"], (key: string) => { title: string; fix: string }> = {
  no_balance: (k) => ({ title: `${k} has no balance left. Every AI answer on paid models is paused.`, fix: "Top up the provider account (OpenRouter: Settings › Credits). Answers start again on their own." }),
  bad_key: (k) => ({ title: `The ${k} key on the ERP server is missing or wrong. AI is paused.`, fix: "Set the key in the ERP server’s backend/.env and restart the ERP." }),
  unreachable: (k) => ({ title: `The ERP can’t reach ${k}. AI is paused.`, fix: "Check the server’s internet and the provider’s status page." }),
  model_gone: (k) => ({ title: `The provider no longer has ${k}. Its backup is answering.`, fix: "Pick another model for that job in Models and save a version." }),
}
const time = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })

/** Admin: what the ERP last reported as failing, in plain words, with what to do */
export function AiHealthBanner({ health }: { health?: AiHealth | null }) {
  if (!health?.problems.length) return null
  return (
    <div className="grid gap-2 rounded-2xl border border-red-500/30 bg-red-500/5 px-4 py-3 text-sm text-red-900 dark:text-red-200" role="alert">
      {health.problems.map((p) => {
        const w = WHAT[p.problem](p.key)
        return (
          <div key={`${p.kind}:${p.key}`}>
            <p className="font-medium">{w.title}</p>
            <p className="text-xs opacity-80">{w.fix} · Since {time(p.firstAt)}, last {time(p.lastAt)} · {p.count} failed call{p.count === 1 ? "" : "s"} · {p.detail}</p>
          </div>
        )
      })}
    </div>
  )
}

/** 3,40,000 → "3.4 lakh"; 52,000 → "52k" */
export function tokens(n: number) {
  if (n >= 1e7) return `${(n / 1e7).toFixed(1).replace(/\.0$/, "")} crore`
  if (n >= 1e5) return `${(n / 1e5).toFixed(1).replace(/\.0$/, "")} lakh`
  if (n >= 1e3) return `${Math.round(n / 1e3)}k`
  return String(n)
}
