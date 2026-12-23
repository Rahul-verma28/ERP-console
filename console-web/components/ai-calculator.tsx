"use client"

import * as React from "react"
import { AlertTriangle, Calculator, Check } from "lucide-react"
import { CREDIT_INR } from "@contracts/ai"
import { Button } from "@/components/ui/button"
import { Field } from "@/components/form"
import { NumberStepper } from "@/components/number-stepper"
import { useApi } from "@/lib/use-api"
import { cn } from "@/lib/utils"

// On a plan's AI step: how many credits a business of a given size needs in a month, what they are
// worth, and what AHEAD pays for them, at the live models' prices. Admin only, like the page.

const WORKING_DAYS = 25
/** Suggested credits are rounded up to this */
const ROUND = 50

interface Typical {
  question: { model: string; credits: number; costInr: number } | null
  bill: { model: string; credits: number; costInr: number } | null
}

const fmt = (n: number) => n.toLocaleString("en-IN")
const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: n > 0 && n < 100 ? 2 : 0, maximumFractionDigits: n < 100 ? 2 : 0 })}`

export function creditsNeeded(size: { people: number; questions: number; bills: number }, t: Typical) {
  const questions = size.people * size.questions * WORKING_DAYS
  const credits = questions * (t.question?.credits ?? 0) + size.bills * (t.bill?.credits ?? 0)
  const costInr = questions * (t.question?.costInr ?? 0) + size.bills * (t.bill?.costInr ?? 0)
  const worth = credits * CREDIT_INR
  return { questions, credits, costInr, worth, margin: worth > 0 ? Math.round((1 - costInr / worth) * 100) : null, suggest: Math.ceil(credits / ROUND) * ROUND }
}

export function PlanCalculator({ isFree, credits, onUse }: { isFree: boolean; credits: number; onUse: (credits: number) => void }) {
  const typical = useApi<Typical>(`/ai/typical?free=${isFree ? 1 : 0}`)
  const [people, setPeople] = React.useState("5")
  const [questions, setQuestions] = React.useState("5")
  const [bills, setBills] = React.useState("100")
  const t = typical.data
  const r = t ? creditsNeeded({ people: Number(people) || 0, questions: Number(questions) || 0, bills: Number(bills) || 0 }, t) : null
  const short = r ? r.credits - credits : 0
  return (
    <div className="grid gap-4 rounded-2xl border bg-muted/30 p-4 sm:p-5">
      <div>
        <h3 className="flex items-center gap-2 text-sm font-semibold"><Calculator className="size-4 text-muted-foreground" aria-hidden /> How many credits does a business need?</h3>
        <p className="mt-0.5 text-xs text-muted-foreground">An estimate from today’s models and prices. Nothing here is saved.</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="People using AI"><NumberStepper value={people} onChange={setPeople} min={0} max={10_000} /></Field>
        <Field label="Questions each, a day" hint={`${WORKING_DAYS} working days`}><NumberStepper value={questions} onChange={setQuestions} min={0} max={500} /></Field>
        <Field label="Bills read, a month"><NumberStepper value={bills} onChange={setBills} min={0} max={100_000} step={10} /></Field>
      </div>
      {typical.error && !t ? (
        <p className="text-sm text-muted-foreground">The model prices could not be loaded. <button type="button" className="font-medium text-primary hover:underline" onClick={() => void typical.reload()}>Try again</button></p>
      ) : !t || !r ? (
        <div className="h-24 animate-pulse rounded-xl bg-muted" />
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border lg:grid-cols-4">
            <Figure label="Credits a month" value={fmt(r.credits)} hint={`${fmt(r.questions)} questions + ${fmt(Number(bills) || 0)} bills`} strong />
            <Figure label="Worth" value={rupees(r.worth)} hint={`₹${CREDIT_INR.toFixed(2)} a credit`} />
            <Figure label="AHEAD pays" value={`≈ ${rupees(r.costInr)}`} hint="To the AI provider" />
            <Figure label="Margin" value={r.margin === null ? "—" : `${r.margin}%`} hint="If all credits are used" />
          </dl>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className={cn("flex min-w-56 flex-1 items-start gap-2 text-sm", short > 0 ? "text-amber-800 dark:text-amber-300" : "text-muted-foreground")}>
              {r.credits === 0 ? "Enter how the business would use AI." : short > 0 ? (
                <><AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> This plan gives {fmt(credits)} credits: {fmt(short)} short for a business like this.</>
              ) : (
                <><Check className="mt-0.5 size-4 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden /> This plan’s {fmt(credits)} credits are enough for a business like this.</>
              )}
            </p>
            {r.suggest > 0 && r.suggest !== credits && <Button type="button" size="sm" variant="outline" onClick={() => onUse(r.suggest)}>Use {fmt(r.suggest)} credits</Button>}
          </div>
          <p className="text-xs text-muted-foreground">
            {t.question ? `A question is ${t.question.credits} credit${t.question.credits === 1 ? "" : "s"} on ${t.question.model}` : "No model answers questions on this plan"}
            {t.bill ? `; a bill is ${t.bill.credits} on ${t.bill.model}.` : "; no model reads bills on this plan."} Change the models in AI › Models.
          </p>
        </>
      )}
    </div>
  )
}

function Figure({ label, value, hint, strong }: { label: string; value: string; hint: string; strong?: boolean }) {
  return (
    <div className="bg-background px-4 py-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn("mt-0.5 text-lg font-semibold tabular-nums", strong && "text-primary")}>{value}</dd>
      <dd className="text-xs text-muted-foreground">{hint}</dd>
    </div>
  )
}
