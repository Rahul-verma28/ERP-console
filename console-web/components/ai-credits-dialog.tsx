"use client"

import * as React from "react"
import { toast } from "sonner"
import { ActionDialog } from "@/components/action-dialog"
import { Field } from "@/components/form"
import { NumberStepper } from "@/components/number-stepper"
import { api } from "@/lib/api"
import { cn } from "@/lib/utils"

// + Credits: extra AI credits for one business. "Add an order" makes a credits order that is paid
// like any other (the link is emailed to whoever pays); "Free" (Admin only) adds them at once.
// Extra credits are used after the plan's credits each month and don't expire.

const PACKS = [1000, 5000, 10000] as const
const fmt = (n: number) => n.toLocaleString("en-IN")
const rupees = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`

export interface CreditsTarget {
  id: string
  name: string
  plan: string
  allowance: number
  used: number
  extraLeft: number
  /** What the client asked for from its ERP: the dialog starts with it */
  asked?: number
}

interface Quote {
  taxablePaise: number
  cgstPaise: number
  sgstPaise: number
  igstPaise: number
  totalPaise: number
  billTo: { name: string; kind: "business" | "partner" }
}

export function CreditsDialog({ target, canGiveFree, onClose, onDone }: { target: CreditsTarget; canGiveFree: boolean; onClose: () => void; onDone: () => void }) {
  const askedPack = target.asked === undefined || (PACKS as readonly number[]).includes(target.asked)
  const [pack, setPack] = React.useState<number | "other">(askedPack ? target.asked ?? 1000 : "other")
  const [other, setOther] = React.useState(askedPack ? "" : String(target.asked))
  const [free, setFree] = React.useState(false)
  const [priced, setPriced] = React.useState<{ credits: number; q: Quote } | null>(null)
  const credits = pack === "other" ? Number(other) || 0 : pack
  const valid = credits >= 100 && credits <= 1_000_000
  const quote = !free && valid && priced?.credits === credits ? priced.q : null

  // The price, with GST worked out by the Console (who pays, which state)
  React.useEffect(() => {
    if (!valid || free) return
    let off = false
    const t = setTimeout(() => {
      api.post<Quote>(`/ai/businesses/${target.id}/credits/quote`, { credits }).then((q) => !off && setPriced({ credits, q })).catch(() => undefined)
    }, 250)
    return () => {
      off = true
      clearTimeout(t)
    }
  }, [credits, valid, free, target.id])

  const planLeft = Math.max(0, target.allowance - target.used)
  const tax = quote ? quote.cgstPaise + quote.sgstPaise + quote.igstPaise : 0
  return (
    <ActionDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Add AI credits"
      description={<><span className="font-medium text-foreground">{target.name}</span> · {target.plan} · {fmt(target.used)} of {fmt(target.allowance)} used this month</>}
      submitLabel={free ? `Add ${fmt(credits)} credits` : "Add order"}
      onSubmit={async () => {
        if (!valid) return { credits: "Between 100 and 10,00,000 credits" }
        const out = await api.post<{ order: { totalPaise: number } | null }>(`/ai/businesses/${target.id}/credits`, { credits, free })
        toast.success(out.order ? `Order made for ${rupees(out.order.totalPaise)}. The payment link is emailed; credits arrive when it is paid.` : `${fmt(credits)} credits added. The ERP gets them within a minute.`)
        onDone()
      }}
    >
      <Field label="How many credits" required error={pack === "other" && other !== "" && !valid ? "Between 100 and 10,00,000" : undefined}>
        <div>
        <div className="flex flex-wrap gap-2">
          {PACKS.map((p) => (
            <Pick key={p} on={pack === p} onClick={() => setPack(p)}>{fmt(p)}</Pick>
          ))}
          <Pick on={pack === "other"} onClick={() => setPack("other")}>Other</Pick>
        </div>
        {pack === "other" && <NumberStepper value={other} onChange={setOther} min={100} max={1_000_000} step={100} className="mt-2 max-w-48" aria-label="Credits" />}
        </div>
      </Field>
      <p className="text-xs text-muted-foreground">Used after the plan’s credits run out each month. They don’t expire at month end.</p>

      <Field label="Charge">
        <div className="grid gap-2" role="radiogroup">
          <Choice on={!free} onClick={() => setFree(false)} title="Add an order" text={quote ? `${rupees(quote.totalPaise)}${tax ? ` (${rupees(quote.taxablePaise)} + ${rupees(tax)} GST)` : ""}, paid like any other order. Billed to ${quote.billTo.kind === "partner" ? "the partner" : "the business"}.` : "₹0.10 a credit plus GST, paid like any other order."} />
          {canGiveFree && <Choice on={free} onClick={() => setFree(true)} title="Free, no order" text="Added at once. Kept in the audit log." />}
        </div>
      </Field>

      <div className="rounded-xl bg-muted/60 px-4 py-3 text-sm">
        Credits left after this: <span className="font-semibold tabular-nums">{fmt(planLeft + target.extraLeft + (valid ? credits : 0))}</span>
        <span className="text-muted-foreground"> ({fmt(planLeft)} plan + {fmt(target.extraLeft + (valid ? credits : 0))} extra){!free && " once paid"}</span>
      </div>
    </ActionDialog>
  )
}

function Pick({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on} className={cn("h-9 rounded-full border px-4 text-sm font-medium tabular-nums transition-colors", on ? "border-primary bg-primary/10 text-primary" : "hover:bg-muted")}>
      {children}
    </button>
  )
}

function Choice({ on, onClick, title, text }: { on: boolean; onClick: () => void; title: string; text: string }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on} className={cn("flex items-start gap-3 rounded-xl border p-3 text-left transition-colors", on ? "border-primary bg-primary/5" : "hover:bg-muted/60")}>
      <span className={cn("mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border", on && "border-primary")}>{on && <span className="size-2 rounded-full bg-primary" />}</span>
      <span>
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-xs text-muted-foreground">{text}</span>
      </span>
    </button>
  )
}
