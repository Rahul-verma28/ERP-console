"use client"

import * as React from "react"
import Link from "next/link"
import { toast } from "sonner"
import { BadgeCheck, CheckCheck, Eye, MessageCircle, Phone, RotateCcw, UserRoundPlus, UserX } from "lucide-react"
import { EmptyState } from "@/components/common"
import { DataList, countBy, localList, type Column } from "@/components/data-list"
import { ActionMenu, Avatar, Pill } from "@/components/page-parts"
import { SummaryCards } from "@/components/summary-cards"
import { ago } from "@/components/kit"
import { api, errorMessage } from "@/lib/api"
import { GST_STATES } from "@/lib/format"
import type { SignupLead } from "@/lib/types"

// Unfinished signups: people who verified their mobile on the signup page and stopped before
// their workspace was made. Call or WhatsApp them, mark who was reached. Someone who later signs
// up with the same mobile moves to "Signed up" by itself.

type Row = SignupLead & { bucket: "open" | "contacted" | "closed" | "done" }

const STAGE: Record<SignupLead["stage"], { label: string; color: string }> = {
  verified: { label: "Verified mobile", color: "slate" },
  business: { label: "Gave business details", color: "blue" },
  about: { label: "On the last step", color: "violet" },
  needs: { label: "On the last step", color: "violet" },
}
const BUCKET: Record<Row["bucket"], { label: string; color: string }> = {
  open: { label: "Not contacted", color: "rose" },
  contacted: { label: "Contacted", color: "amber" },
  closed: { label: "Not interested", color: "slate" },
  done: { label: "Signed up", color: "emerald" },
}
const TEAM: Record<string, string> = { just_me: "Just me", "2_5": "2–5 people", "6_20": "6–20 people", "21_50": "21–50 people", "51_plus": "51+ people" }
const iconBtn = "grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground [&_svg]:size-4"
const STATES = new Map(GST_STATES)
const digits = (m: string) => m.replace(/\D/g, "").slice(-10)
const showMobile = (m: string) => `+91 ${digits(m).replace(/(\d{5})(\d{5})/, "$1 $2")}`

const load = localList<Row>(
  async () =>
    (await api.get<{ data: SignupLead[] }>("/signup-leads")).data.map((l) => ({
      ...l,
      bucket: l.completedAt ? "done" : l.status === "new" ? "open" : l.status,
    })),
  (r, q) => [r.name, r.email, r.mobile, r.businessName ?? "", r.industry ?? ""].some((v) => v.toLowerCase().includes(q)),
  {
    filter: (r, params) => !params.bucket || r.bucket === params.bucket,
    counts: (rows) => countBy(rows, (r) => r.bucket),
    meta: (rows) => ({ week: rows.filter((r) => Date.now() - new Date(r.createdAt).getTime() < 7 * 864e5).length }),
  },
)

export default function SignupsPage() {
  const [tick, setTick] = React.useState(0)

  const mark = async (r: Row, status: SignupLead["status"]) => {
    try {
      await api.patch(`/signup-leads/${r.id}`, { status })
      toast.success(status === "contacted" ? `${r.name} marked as contacted` : status === "closed" ? `${r.name} marked as not interested` : `${r.name} is back in Not contacted`)
      setTick((t) => t + 1)
    } catch (x) {
      toast.error(errorMessage(x))
    }
  }

  const columns: Column<Row>[] = [
    {
      key: "person", header: "Person", hideable: false, sort: (r) => r.name.toLowerCase(), csv: (r) => r.name,
      cell: (r) => (
        <span className="flex items-center gap-3">
          <Avatar name={r.name} />
          <span className="grid">
            <span className="font-semibold">{r.name}</span>
            <span className="text-xs text-muted-foreground">{showMobile(r.mobile)} · {r.email}</span>
          </span>
        </span>
      ),
    },
    { key: "mobile", header: "Mobile", csv: (r) => showMobile(r.mobile), cell: (r) => <span className="text-sm">{showMobile(r.mobile)}</span>, defaultHidden: true },
    { key: "email", header: "Email", csv: (r) => r.email, cell: (r) => <span className="text-sm">{r.email}</span>, defaultHidden: true },
    {
      key: "business", header: "Business", sort: (r) => (r.businessName ?? "").toLowerCase(), csv: (r) => r.businessName ?? "",
      cell: (r) =>
        r.businessName ? (
          <span className="grid">
            <span className="font-medium">{r.businessName}</span>
            <span className="text-xs text-muted-foreground">{[r.industry, r.teamSize ? TEAM[r.teamSize] : null, r.stateCode ? STATES.get(r.stateCode) : null, r.gstin ? "GST registered" : null].filter(Boolean).join(" · ") || "—"}</span>
          </span>
        ) : (
          <span className="text-sm text-muted-foreground">Not given yet</span>
        ),
    },
    { key: "stage", header: "Got to", csv: (r) => STAGE[r.stage].label, cell: (r) => <Pill color={STAGE[r.stage].color}>{STAGE[r.stage].label}</Pill> },
    { key: "active", header: "Last active", sort: (r) => r.updatedAt, csv: (r) => r.updatedAt, cell: (r) => <span className="text-sm text-muted-foreground">{ago(r.updatedAt)}</span> },
    {
      key: "status", header: "Status", csv: (r) => BUCKET[r.bucket].label,
      cell: (r) => (
        <span className="grid gap-0.5">
          <Pill color={BUCKET[r.bucket].color} dot>{BUCKET[r.bucket].label}</Pill>
          {r.bucket === "contacted" && r.contactedBy && <span className="text-xs text-muted-foreground">by {r.contactedBy}, {ago(r.contactedAt)}</span>}
        </span>
      ),
    },
    {
      key: "actions", header: "Actions", hideable: false,
      cell: (r) => (
        <span className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
          {r.bucket === "done" ? (
            r.businessId && <Link href={`/businesses/${r.businessId}`} className={iconBtn} title="Open business" aria-label={`Open ${r.businessName ?? r.name}`}><Eye /></Link>
          ) : (
            <>
              <a href={`tel:+91${digits(r.mobile)}`} className={iconBtn} title={`Call ${r.name}`} aria-label={`Call ${r.name}`}><Phone /></a>
              <a href={`https://wa.me/91${digits(r.mobile)}`} target="_blank" rel="noreferrer" className={iconBtn} title={`WhatsApp ${r.name}`} aria-label={`WhatsApp ${r.name}`}><MessageCircle /></a>
              {r.bucket === "open" && <button type="button" className={iconBtn} title="Mark as contacted" aria-label="Mark as contacted" onClick={() => void mark(r, "contacted")}><CheckCheck /></button>}
              <ActionMenu items={[
                r.bucket !== "contacted" && { label: "Mark as contacted", icon: CheckCheck, onClick: () => void mark(r, "contacted") },
                r.bucket !== "closed" && { label: "Not interested", icon: UserX, onClick: () => void mark(r, "closed") },
                r.bucket !== "open" && { label: "Back to Not contacted", icon: RotateCcw, onClick: () => void mark(r, "new") },
              ]} />
            </>
          )}
        </span>
      ),
    },
  ]

  return (
    <DataList<Row>
      id="signups"
      load={load}
      params={{ v: String(tick) }}
      header={{ title: "Unfinished signups", description: "People who verified their mobile on the signup page but didn't make their workspace yet. Call them while it's fresh." }}
      columns={columns}
      searchPlaceholder="Search name, mobile, email or business"
      presets={[
        { key: "open", label: "Not contacted", params: { bucket: "open" }, countKey: "open" },
        { key: "contacted", label: "Contacted", params: { bucket: "contacted" }, countKey: "contacted" },
        { key: "closed", label: "Not interested", params: { bucket: "closed" }, countKey: "closed" },
        { key: "done", label: "Signed up", params: { bucket: "done" }, countKey: "done" },
        { key: "all", label: "All", params: {}, countKey: "all" },
      ]}
      tabs
      top={(res) => {
        const c = (res.counts ?? {}) as Record<string, number>
        const m = res as unknown as { week?: number }
        const all = c.all ?? 0
        return (
          <SummaryCards items={[
            { label: "Not contacted", value: c.open ?? 0, hint: "Waiting for a call", color: "rose", icon: Phone },
            { label: "Contacted", value: c.contacted ?? 0, hint: "Reached, not signed up yet", color: "amber", icon: CheckCheck },
            { label: "Signed up later", value: c.done ?? 0, hint: all ? `${Math.round(((c.done ?? 0) / all) * 100)}% of everyone here` : "None yet", color: "emerald", icon: BadgeCheck },
            { label: "New this week", value: m.week ?? 0, hint: "Verified in the last 7 days", color: "blue", icon: UserRoundPlus },
          ]} />
        )
      }}
      exportName="unfinished-signups"
      emptyState={<EmptyState icon={UserRoundPlus} title="No one here" description="People who verify their mobile on the signup page and stop before making their workspace show up here." />}
    />
  )
}
