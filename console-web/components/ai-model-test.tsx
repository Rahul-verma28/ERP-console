"use client"

import * as React from "react"
import { Check, Loader2, Play, RotateCw, X } from "lucide-react"
import type { AiModelDef, AiModelTest } from "@contracts/ai"
import { Button } from "@/components/ui/button"
import { api, errorMessage } from "@/lib/api"
import { cn } from "@/lib/utils"

// "Test" on AI › Models: the ERP (which holds the provider keys) tries the model once and says in
// plain words what works. AHEAD pays the few paise; no business's credits are used. Results stay
// on screen until the page is left, and only for the model as it was tested.

export interface TestState {
  /** What was tested; a model changed since then has no result */
  of: string
  running: boolean
  result?: AiModelTest
}

/** The parts of a model a test depends on */
export const testSig = (m: AiModelDef) => JSON.stringify([m.provider, m.model, m.kind, m.tools, m.vision, !!m.audio, m.dims ?? null])

async function runTest(model: AiModelDef): Promise<AiModelTest> {
  try {
    return await api.post<AiModelTest>("/ai/test", { model })
  } catch (e) {
    return { ok: false, message: errorMessage(e), checks: [], ms: 0, costUsd: 0, at: new Date().toISOString() }
  }
}

/** Test results by model key, kept while the page is open */
export function useModelTests() {
  const [tests, setTests] = React.useState<Record<string, TestState>>({})
  const test = React.useCallback(async (m: AiModelDef) => {
    const of = testSig(m)
    setTests((t) => ({ ...t, [m.key]: { of, running: true } }))
    const result = await runTest(m)
    setTests((t) => ({ ...t, [m.key]: { of, running: false, result } }))
    return result
  }, [])
  /** Two at a time, so a provider's limit is not hit */
  const testMany = React.useCallback(async (list: AiModelDef[]) => {
    const queue = [...list]
    const out: AiModelTest[] = []
    const worker = async () => {
      for (let m = queue.shift(); m; m = queue.shift()) out.push(await test(m))
    }
    await Promise.all([worker(), worker()])
    return out
  }, [test])
  const stateOf = (m: AiModelDef) => (tests[m.key]?.of === testSig(m) ? tests[m.key] : undefined)
  return { test, testMany, stateOf }
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`

/** One row's Test button and, once tried, what came of it */
export function TestCell({ state, onTest, name }: { state?: TestState; onTest: () => void; name: string }) {
  if (state?.running) return <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground" role="status"><Loader2 className="size-3.5 animate-spin" /> Testing…</span>
  const r = state?.result
  if (!r) return <Button type="button" size="sm" variant="outline" onClick={onTest} aria-label={`Test ${name}`}><Play /> Test</Button>
  return (
    <span className="grid max-w-56 gap-0.5 whitespace-normal">
      <span className="flex items-center gap-1">
        <span className={cn("inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap", r.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400")}>
          {r.ok ? <Check className="size-3.5" aria-hidden /> : <X className="size-3.5" aria-hidden />} {r.ok ? `Works · ${seconds(r.ms)}` : "Failed"}
        </span>
        <Button type="button" size="icon-sm" variant="ghost" onClick={onTest} aria-label={`Test ${name} again`} title="Test again"><RotateCw /></Button>
      </span>
      {!r.ok && <span className="text-xs text-muted-foreground">{r.message}</span>}
    </span>
  )
}

/** In the model dialog: every check, one line each */
export function TestReport({ state, onTest }: { state?: TestState; onTest?: () => void }) {
  const r = state?.result
  return (
    <div className={cn("grid gap-2 rounded-xl border px-4 py-3 text-sm", r && (r.ok ? "border-emerald-500/40 bg-emerald-500/5" : "border-red-500/40 bg-red-500/5"))} aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>
          <span className="font-medium">{state?.running ? "Testing the model…" : !r ? "Test this model" : r.ok ? `It works. Answered in ${seconds(r.ms)}.` : "The test failed"}</span>
          {!r && <span className="block text-xs text-muted-foreground">{state?.running ? "Usually 2 to 10 seconds." : "Tries everything it is for. Costs AHEAD a few paise; no business’s credits are used."}</span>}
        </span>
        {onTest && <Button type="button" size="sm" variant="outline" onClick={onTest} disabled={state?.running}>{state?.running ? <Loader2 className="animate-spin" /> : r ? <RotateCw /> : <Play />} {r ? "Test again" : "Test"}</Button>}
      </div>
      {r && r.checks.length > 0 && (
        <ul className="grid gap-1 text-xs">
          {r.checks.map((c) => (
            <li key={c.key} className="flex items-start gap-1.5">
              {c.ok ? <Check className="mt-0.5 size-3.5 shrink-0 text-emerald-700 dark:text-emerald-400" aria-label="Works" /> : <X className="mt-0.5 size-3.5 shrink-0 text-red-700 dark:text-red-400" aria-label="Failed" />}
              {c.note}
            </li>
          ))}
        </ul>
      )}
      {r && !r.ok && !r.checks.length && <p className="text-xs">{r.message}</p>}
    </div>
  )
}
