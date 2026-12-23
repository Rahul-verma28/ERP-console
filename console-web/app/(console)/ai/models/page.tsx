"use client"

import * as React from "react"
import { toast } from "sonner"
import { Cpu, History, Loader2, Play, Plus, RotateCcw } from "lucide-react"
import { AI_JOBS, CREDIT_INR, routingError, typicalCost, type AiModelDef, type AiProfile, type AiRoutingConfig } from "@contracts/ai"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ActionDialog } from "@/components/action-dialog"
import { Field } from "@/components/form"
import { SearchSelect } from "@/components/search-select"
import { ActionMenu } from "@/components/page-parts"
import { Chip, Failed, Loading, Panel } from "@/components/kit"
import { EmptyState } from "@/components/common"
import { DataList, countBy, localList, type Column } from "@/components/data-list"
import { AiHealthBanner, tokens, type AiHealth } from "@/components/ai-usage"
import { TestCell, TestReport, testSig, useModelTests } from "@/components/ai-model-test"

interface CatalogModel {
  id: string
  name: string
  kind: AiModelDef["kind"]
  tools: boolean
  vision: boolean
  audio: boolean
  contextTokens: number
  maxOutput: number
  costIn: number
  costOut: number
  free: boolean
}
import { api, errorMessage } from "@/lib/api"
import { useAuth } from "@/lib/auth"
import { useApi } from "@/lib/use-api"

// AI › Models (Admin only): which model does each job on the Free plan and on paid plans (a main
// model and a backup that answers when it fails), the models AHEAD pays for, and one markup.
// Test tries a model through the ERP; a new one is added only once it passes.
// Each save is a signed version every ERP gets within seconds; History goes back to any version.

interface ModelUse {
  requests: number
  credits: number
  tokensIn: number
  tokensOut: number
  costInr: number
  businesses: number
}
interface Routing {
  version: number
  config: AiRoutingConfig
  use?: Record<string, ModelUse>
  health?: AiHealth
  history: { version: number; note: string; by: string; createdAt: string }[]
}
type Level = "free" | "economy"
type ModelRow = AiModelDef & { id: string; roles: string[]; use?: ModelUse; gone: boolean }
const STATUS = {
  in_use: { label: "In use", tone: "green" },
  not_used: { label: "Not used", tone: "grey" },
  inactive: { label: "Inactive", tone: "grey" },
  problem: { label: "Gone from provider", tone: "red" },
} as const
/** A short fingerprint, so the list reloads when the models change */
const hashOf = (t: string) => { let h = 0; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; return String(h) }

const fmt = (n: number) => n.toLocaleString("en-IN")
const money = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: n < 1 ? 3 : 2 })
const fmtTokens = (n: number) => tokens(n)
/** What the model can take and do */
/** Where a model is used: "Chat · Paid · main" */
function usedFor(cfg: AiRoutingConfig, key: string) {
  const out: string[] = []
  for (const job of AI_JOBS) {
    for (const level of ["free", "economy"] as const) {
      const list = (cfg.profiles[job.profiles[0]]?.[level] ?? []) as string[]
      const at = list.indexOf(key)
      if (at >= 0) out.push(`${job.label} · ${level === "free" ? "Free" : "Paid"} · ${at === 0 ? "main" : "backup"}`)
    }
  }
  return out
}

/** Credits a typical question costs on a model (6,000 tokens in, 600 out) */
const perQuestion = (m: AiModelDef, usdToInr: number) => typicalCost(m, "question", usdToInr).credits
/** Which models can do a job */
const CAN: Record<string, (m: AiModelDef) => boolean> = {
  chat: (m) => m.kind === "llm" || m.kind === "vision",
  read: (m) => m.kind === "vision" || !!m.vision,
  search: (m) => m.kind === "embedding",
  voice: (m) => m.kind === "stt" || !!m.audio,
}

export default function AiModelsPage() {
  const { is } = useAuth()
  const routing = useApi<Routing>(is("admin") ? "/ai/routing" : null)
  // Kept here, so saving a version (which reloads the editor) does not lose the results
  const tests = useModelTests()
  if (!is("admin")) return <Failed error={new Error("Only Admin can open Models.")} />
  if (routing.error && !routing.data) return <Failed error={routing.error} onRetry={routing.reload} />
  if (!routing.data) return <Loading rows={6} />
  return <Editor key={routing.data.version} routing={routing.data} tests={tests} onSaved={routing.reload} />
}

type Tests = ReturnType<typeof useModelTests>

function Editor({ routing, tests, onSaved }: { routing: Routing; tests: Tests; onSaved: () => Promise<void> | void }) {
  const [testingAll, setTestingAll] = React.useState(false)
  const [cfg, setCfg] = React.useState<AiRoutingConfig>(routing.config)
  const [saveOpen, setSaveOpen] = React.useState(false)
  const [historyOpen, setHistoryOpen] = React.useState(false)
  const [markupOpen, setMarkupOpen] = React.useState(false)
  const [editing, setEditing] = React.useState<{ index: number; model: AiModelDef } | null>(null)
  const [note, setNote] = React.useState("")
  const dirty = JSON.stringify(cfg) !== JSON.stringify(routing.config)
  const problem = dirty ? routingError({ ...cfg, version: routing.version + 1 }) : null
  const paid = cfg.models.filter((m) => !m.free)
  const markups = [...new Set(paid.map((m) => m.markup))]

  const push = (out: { version: number; delivered: boolean; error?: string }) =>
    out.delivered ? toast.success(`Version ${out.version} is live on the ERP`) : toast.warning(`Version ${out.version} saved. The ERP will pick it up within the hour (${out.error ?? "not reachable now"}).`)

  /** One job's list at one level: the same for each of its profiles */
  const listOf = (profiles: readonly AiProfile[], level: Level) => (cfg.profiles[profiles[0]]?.[level] ?? []) as string[]
  const setJob = (profiles: readonly AiProfile[], level: Level, list: string[]) => {
    const next = { ...cfg.profiles }
    for (const p of profiles) next[p] = { free: (next[p]?.free ?? []) as string[], economy: (next[p]?.economy ?? []) as string[], [level]: list }
    setCfg({ ...cfg, profiles: next })
  }

  const inUse = cfg.models.filter((m) => m.active && usedFor(cfg, m.key).length)
  const testAll = async () => {
    setTestingAll(true)
    const out = await tests.testMany(inUse)
    setTestingAll(false)
    const bad = out.filter((r) => !r.ok).length
    if (bad) toast.warning(`${bad} of ${out.length} models failed the test. The list says why.`)
    else toast.success(`All ${out.length} models in use work`)
    // A model that answers again clears its warning; one that stopped may show a new one
    await onSaved()
  }

  /** Rows for the list: the models being edited, with where each is used and this month's use */
  const rows: ModelRow[] = cfg.models.map((m, i) => ({
    ...m,
    id: m.key || `new-${i}`,
    roles: usedFor(cfg, m.key),
    use: routing.use?.[m.key],
    gone: !!routing.health?.problems.some((p) => p.kind === "model" && p.key === m.key),
  }))
  /** The model behind a row, by name: the list shows the old rows for a moment after a change */
  const indexOf = (r: ModelRow) => cfg.models.findIndex((m) => m.key === r.key)
  const edit = (r: ModelRow) => {
    const index = indexOf(r)
    if (index >= 0) setEditing({ index, model: cfg.models[index] })
  }
  const statusOf = (r: ModelRow) => (r.gone ? "problem" : !r.active ? "inactive" : r.roles.length ? "in_use" : "not_used")
  const load = localList<ModelRow>(
    async () => rows,
    (r, q) => [r.key, r.model, r.provider, TYPES[typeOf(r)].label, ...r.roles].some((v) => v.toLowerCase().includes(q)),
    {
      filter: (r, p) => (!p.status || statusOf(r) === p.status) && (!p.type || typeOf(r) === p.type) && (!p.price || (p.price === "free") === r.free),
      counts: (all) => countBy(all, statusOf),
    },
  )
  const inr = (usd: number) => usd * cfg.usdToInr

  const columns: Column<ModelRow>[] = [
    {
      key: "model", header: "Model", hideable: false, sort: (r) => r.key, csv: (r) => r.key, className: "min-w-44 max-w-72 whitespace-normal break-words",
      cell: (r) => (
        <span className="grid">
          <span className="font-mono text-xs font-medium">{r.key}</span>
          <span className="text-xs text-muted-foreground">{r.provider} · {r.model}</span>
          <span className="text-[11px] text-muted-foreground">{TYPES[typeOf(r)].label} · reads up to {fmtTokens(r.contextTokens)} tokens{r.mayTrain && <span className="font-medium text-amber-700 dark:text-amber-400"> · provider may keep prompts</span>}</span>
        </span>
      ),
    },
    { key: "used", header: "Used for", csv: (r) => r.roles.join("; "), className: "min-w-32 whitespace-normal", cell: (r) => (r.roles.length ? <span className="grid gap-1">{r.roles.map((x) => <span key={x} className="text-xs">{x}</span>)}</span> : <span className="text-xs text-muted-foreground">Not used</span>) },
    {
      key: "cost", header: "Cost / 1M tokens", align: "right", sort: (r) => r.costIn + r.costOut, csv: (r) => (r.free ? "Free" : `₹${money(inr(r.costIn))} / ₹${money(inr(r.costOut))}`),
      cell: (r) => (r.free ? "Free" : <span className="grid tabular-nums"><span>₹{money(inr(r.costIn))} in · ₹{money(inr(r.costOut))} out</span><span className="text-xs text-muted-foreground">US${r.costIn} / {r.costOut}</span></span>),
    },
    {
      key: "charge", header: "A question", align: "right", sort: (r) => perQuestion(r, cfg.usdToInr), csv: (r) => (r.kind === "embedding" || r.kind === "stt" ? "" : perQuestion(r, cfg.usdToInr)),
      cell: (r) => (r.kind === "embedding" ? <span className="text-muted-foreground">No credits</span> : r.kind === "stt" ? "—" : <span className="tabular-nums" title="A typical question: 6,000 tokens in, 600 out. Never less than 1 credit.">~{perQuestion(r, cfg.usdToInr)} credit{perQuestion(r, cfg.usdToInr) === 1 ? "" : "s"}</span>),
    },
    {
      key: "month", header: "This month", align: "right", sort: (r) => r.use?.costInr ?? 0, csv: (r) => (r.use ? `${r.use.requests} requests, ₹${money(r.use.costInr)}` : ""),
      cell: (r) => (r.use ? <span className="grid tabular-nums whitespace-nowrap"><span>{fmt(r.use.requests)} asked · ₹{money(r.use.costInr)}</span><span className="text-xs text-muted-foreground">{fmtTokens(r.use.tokensIn)} in · {fmtTokens(r.use.tokensOut)} out</span></span> : <span className="text-muted-foreground">—</span>),
    },
    { key: "status", header: "Status", csv: (r) => STATUS[statusOf(r)].label, cell: (r) => <Chip tone={STATUS[statusOf(r)].tone}>{STATUS[statusOf(r)].label}</Chip> },
    {
      key: "test", header: "Test", className: "min-w-28",
      cell: (r) => {
        const m = cfg.models[indexOf(r)]
        return m ? <span onClick={(e) => e.stopPropagation()}><TestCell state={tests.stateOf(m)} onTest={() => void tests.test(m)} name={r.key} /></span> : null
      },
    },
    {
      key: "actions", header: "Actions", hideable: false,
      cell: (r) => (
        <span onClick={(e) => e.stopPropagation()}>
          <ActionMenu
            items={[
              { label: "Edit", onClick: () => edit(r) },
              { label: r.active ? "Make inactive" : "Make active", onClick: () => setCfg({ ...cfg, models: cfg.models.map((x) => (x.key === r.key ? { ...x, active: !x.active } : x)) }) },
              !r.roles.length && { label: "Remove", destructive: true, onClick: () => setCfg({ ...cfg, models: cfg.models.filter((x) => x.key !== r.key) }) },
            ]}
          />
        </span>
      ),
    },
  ]

  return (
    <>
      <DataList<ModelRow>
        id="ai-models"
        load={load}
        params={{ v: hashOf(JSON.stringify([cfg.models, cfg.profiles, routing.use, routing.health])) }}
        header={{
          breadcrumb: "AI",
          title: "Models",
          description: `Which AI model does each job. Prices are per 1 million tokens (a token ≈ ¾ of a word); businesses pay in credits at ${markups.length === 1 ? `${markups[0]}×` : "each model’s markup"}, ₹${CREDIT_INR} a credit, never less than 1 credit a question.`,
          actions: (
            <>
              <Chip tone="green">Version {routing.version} live</Chip>
              <Button variant="ghost" onClick={() => setHistoryOpen(true)}><History /> History</Button>
              <Button variant="ghost" onClick={() => setMarkupOpen(true)}>Markup {markups.length === 1 ? `${markups[0]}×` : "differs"}</Button>
              {dirty && <Button variant="ghost" onClick={() => setCfg(routing.config)}>Discard</Button>}
              {dirty && <Button onClick={() => setSaveOpen(true)} disabled={!!problem} title={problem ?? undefined}>Save as version {routing.version + 1}</Button>}
            </>
          ),
          primary: <Button variant={dirty ? "outline" : "default"} onClick={() => setEditing({ index: -1, model: blankModel(cfg) })}><Plus /> Add model</Button>,
        }}
        columns={columns}
        searchPlaceholder="Search model, provider or job"
        presets={[
          { key: "all", label: "All", params: {}, countKey: "all" },
          { key: "in_use", label: "In use", params: { status: "in_use" }, countKey: "in_use" },
          { key: "not_used", label: "Not used", params: { status: "not_used" }, countKey: "not_used" },
          { key: "inactive", label: "Inactive", params: { status: "inactive" }, countKey: "inactive" },
          { key: "problem", label: "Problem", params: { status: "problem" }, countKey: "problem" },
        ]}
        tabs
        filters={[
          { key: "type", label: "What it is for", options: Object.entries(TYPES).map(([value, t]) => ({ value, label: t.label })) },
          { key: "price", label: "Price", options: [{ value: "free", label: "Free" }, { value: "paid", label: "Paid" }] },
        ]}
        top={() => (
          <>
            <AiHealthBanner health={routing.health} />
            {problem && <p className="rounded-xl border border-amber-500/40 bg-amber-500/5 px-4 py-2.5 text-sm text-amber-800 dark:text-amber-300">Can’t save yet: {problem}.</p>}
            <Panel padded={false} title="Which model does each job" description="Businesses don’t choose: the Free plan uses free models, every paid plan the paid ones. The main model answers; if it fails or is busy, the backup does."
              action={<Button type="button" size="sm" variant="outline" onClick={() => void testAll()} disabled={testingAll || !inUse.length}>{testingAll ? <Loader2 className="animate-spin" /> : <Play />} {testingAll ? "Testing…" : "Test all in use"}</Button>}>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[24%]">Job</TableHead>
                      <TableHead>Free plan</TableHead>
                      <TableHead>Paid plans</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {AI_JOBS.map((job) => (
                      <TableRow key={job.key}>
                        <TableCell className="align-top whitespace-normal">
                          <span className="font-medium">{job.label}</span>
                          <span className="block text-xs text-muted-foreground">{job.hint}</span>
                        </TableCell>
                        {(["free", "economy"] as const).map((level) => (
                          <TableCell key={level} className="w-[38%] align-top">
                            <JobPicker
                              list={listOf(job.profiles, level)}
                              models={cfg.models.filter((m) => m.free === (level === "free") && m.active && CAN[job.key](m))}
                              onChange={(list) => setJob(job.profiles, level, list)}
                              emptyText={level === "free" ? "Not on Free" : "Off"}
                            />
                          </TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </Panel>
          </>
        )}
        rowClick={edit}
        exportName="ai-models"
        emptyState={<EmptyState icon={Cpu} title="No models yet" description="Add the models AHEAD can use, then pick one for each job." />}
      />

      {editing && <ModelDialog cfg={cfg} editing={editing} tests={tests} onClose={() => setEditing(null)} onDone={(m) => setCfg({ ...cfg, models: editing.index < 0 ? [...cfg.models, m] : cfg.models.map((x, j) => (j === editing.index ? m : x)) })} />}
      {markupOpen && <MarkupDialog current={markups.length === 1 ? markups[0] : 2} onClose={() => setMarkupOpen(false)} onDone={(x) => setCfg({ ...cfg, models: cfg.models.map((m) => (m.free ? m : { ...m, markup: x })) })} />}
      {historyOpen && <HistoryDialog routing={routing} onClose={() => setHistoryOpen(false)} onRestore={async (v) => { push(await api.post(`/ai/routing/${v}/restore`)); await onSaved() }} />}

      <ActionDialog
        open={saveOpen}
        onOpenChange={setSaveOpen}
        title={`Save as version ${routing.version + 1}`}
        description="Every ERP switches to it within seconds. You can go back to any version from History."
        submitLabel="Save and send"
        onSubmit={async () => {
          if (note.trim().length < 3) return { note: "Say what changed" }
          const { usdToInr, providers, models, profiles } = cfg
          push(await api.put<{ version: number; delivered: boolean; error?: string }>("/ai/routing", { config: { usdToInr, providers, models, profiles }, note: note.trim() }))
          setNote("")
          await onSaved()
        }}
      >
        <Field label="What changed" required>
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="e.g. Chat on paid plans now uses DeepSeek first" />
        </Field>
      </ActionDialog>
    </>
  )
}

/** Main model and backup for one job at one level */
function JobPicker({ list, models, onChange, emptyText }: { list: string[]; models: AiModelDef[]; onChange: (list: string[]) => void; emptyText: string }) {
  const [main, backup] = list
  const opts = (skip?: string) => models.filter((m) => m.key !== skip).map((m) => ({ value: m.key, label: m.key, keywords: m.model }))
  if (!models.length) return <span className="text-sm text-muted-foreground">{emptyText}</span>
  return (
    <div className="grid gap-1.5">
      <div className="flex items-center gap-2">
        <span className="w-12 shrink-0 text-xs text-muted-foreground">Main</span>
        <SearchSelect className="min-w-0 flex-1" value={main ?? ""} onChange={(v) => onChange([v, ...(backup && backup !== v ? [backup] : [])])} options={opts()} placeholder={emptyText} searchable />
      </div>
      <div className="flex items-center gap-2">
        <span className="w-12 shrink-0 text-xs text-muted-foreground">Backup</span>
        <SearchSelect className="min-w-0 flex-1" value={backup ?? ""} onChange={(v) => onChange([main, v].filter(Boolean) as string[])} options={opts(main)} placeholder="None" searchable disabled={!main} />
        {backup && <Button type="button" variant="ghost" size="sm" onClick={() => onChange([main])}>Clear</Button>}
      </div>
      {main && <Button type="button" variant="link" size="sm" className="h-auto justify-start px-0 text-xs text-muted-foreground" onClick={() => onChange([])}>Turn off</Button>}
    </div>
  )
}

const blankModel = (cfg: AiRoutingConfig): AiModelDef => ({ key: "", provider: cfg.providers[0]?.key ?? "", model: "", kind: "llm", tools: true, vision: false, contextTokens: 128_000, maxOutput: 8192, costIn: 0, costOut: 0, markup: cfg.models.find((m) => !m.free)?.markup ?? 2, free: false, mayTrain: false, dataRegion: "global", active: true })
/** What a model is for; choosing one sets what it can do */
const TYPES = {
  chat: { label: "Chat", hint: "Answers questions and uses tools", set: { kind: "llm", tools: true, vision: false, audio: false } },
  images: { label: "Chat + reads images", hint: "Can also read a bill photo or PDF", set: { kind: "vision", tools: true, vision: true, audio: false } },
  voice: { label: "Chat + images + voice", hint: "Can also turn speech into text", set: { kind: "vision", tools: true, vision: true, audio: true } },
  search: { label: "Search", hint: "Turns text into numbers for smart search (embedding)", set: { kind: "embedding", tools: false, vision: false, audio: false } },
  stt: { label: "Speech to text", hint: "Only turns speech into text", set: { kind: "stt", tools: false, vision: false, audio: true } },
} as const satisfies Record<string, { label: string; hint: string; set: Partial<AiModelDef> }>
type ModelType = keyof typeof TYPES
const typeOf = (m: AiModelDef): ModelType => (m.kind === "embedding" ? "search" : m.kind === "stt" ? "stt" : m.vision || m.kind === "vision" ? (m.audio ? "voice" : "images") : "chat")

function ModelDialog({ cfg, editing, tests, onClose, onDone }: { cfg: AiRoutingConfig; editing: { index: number; model: AiModelDef }; tests: Tests; onClose: () => void; onDone: (m: AiModelDef) => void }) {
  const [m, setM] = React.useState(editing.model)
  const [errors, setErrors] = React.useState<Record<string, string>>({})
  // A new model, or one that now points at something else, must work before it goes in the list
  const mustTest = editing.index < 0 || testSig(m) !== testSig(editing.model)
  const tested = tests.stateOf(m)
  const check = () => {
    const e: Record<string, string> = {}
    if (!/^[a-z0-9][a-z0-9._:/-]{1,120}$/i.test(m.key)) e.key = "Letters, numbers, . _ : / - (e.g. or/qwen-flash)"
    else if (cfg.models.some((x, j) => x.key === m.key && j !== editing.index)) e.key = "Another model has this key"
    if (!m.model.trim()) e.model = "Enter the provider’s model id"
    if (!(m.contextTokens > 0)) e.contextTokens = "Enter the context size"
    if (!(m.maxOutput > 0)) e.maxOutput = "Enter the longest answer"
    setErrors(e)
    return e
  }
  const num = (v: string) => (v === "" ? 0 : Number(v.replace(/[^\d.]/g, "")))
  const set = (p: Partial<AiModelDef>) => setM((x) => ({ ...x, ...p }))
  // The provider's own list: picking a model fills in its prices, size and what it can do
  const catalog = useApi<{ provider: string | null; data: CatalogModel[] }>(`/ai/catalog?provider=${encodeURIComponent(m.provider)}`)
  const list = catalog.data?.data ?? []
  const listed = list.find((c) => c.id === m.model)
  const pick = (id: string) => {
    const c = list.find((x) => x.id === id)
    if (!c) return
    const slug = (c.id.split("/").pop() ?? c.id).replace(/:free$/, "-free").replace(/[^a-z0-9._-]/gi, "-").toLowerCase()
    set({
      model: c.id,
      ...(editing.index < 0 ? { key: `${m.provider === "openrouter" ? "or" : m.provider}/${slug}`.slice(0, 120) } : {}),
      kind: c.kind, tools: c.tools, vision: c.vision, audio: c.audio,
      contextTokens: c.contextTokens, maxOutput: c.maxOutput,
      costIn: c.costIn, costOut: c.costOut, free: c.free, mayTrain: c.free,
    })
  }
  return (
    <ActionDialog
      open
      wide
      onOpenChange={(o) => !o && onClose()}
      title={editing.index < 0 ? "Add model" : `Edit ${editing.model.key}`}
      description="Changes take effect when you save a new version."
      submitLabel={mustTest && !tested?.result?.ok ? (editing.index < 0 ? "Test and add" : "Test and use") : editing.index < 0 ? "Add model" : "Done"}
      onSubmit={async () => {
        const e = check()
        if (Object.keys(e).length) return e
        if (mustTest && !tested?.result?.ok) {
          const r = await tests.test(m)
          if (!r.ok) return { test: r.message }
        }
        onDone({ ...m, costIn: m.free ? 0 : m.costIn, costOut: m.free ? 0 : m.costOut })
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Model"
          required
          error={errors.model}
          hint={list.length ? (m.model && !listed ? "Not on the provider’s list any more: pick another" : "Prices, size and abilities fill in from the provider") : catalog.data ? "The provider’s list could not be read: type the model id" : undefined}
        >
          {list.length ? (
            <SearchSelect
              value={listed ? m.model : ""}
              onChange={pick}
              searchable
              placeholder={m.model || "Pick a model"}
              options={list.map((c) => ({ value: c.id, label: `${c.name} · ${c.free ? "Free" : `$${c.costIn} / $${c.costOut}`}`, keywords: c.id }))}
            />
          ) : (
            <Input value={m.model} onChange={(e) => set({ model: e.target.value.trim() })} placeholder="e.g. qwen/qwen3.7-flash" />
          )}
        </Field>
        <Field label="Short name" required error={errors.key} hint="Filled in from the model; shown in reports"><Input value={m.key} onChange={(e) => set({ key: e.target.value.trim() })} placeholder="e.g. or/qwen-flash" disabled={editing.index >= 0} /></Field>
        <Field label="What it is for" required hint={TYPES[typeOf(m)].hint}>
          <SearchSelect value={typeOf(m)} onChange={(v) => set({ ...TYPES[v as ModelType].set })} options={Object.entries(TYPES).map(([value, t]) => ({ value, label: t.label }))} />
        </Field>
        {cfg.providers.length > 1 && (
          <Field label="Provider" required>
            <SearchSelect value={m.provider} onChange={(v) => set({ provider: v })} options={cfg.providers.map((p) => ({ value: p.key, label: p.key }))} />
          </Field>
        )}
        <Field label="Cost in" hint="US$ per 1M tokens"><Input inputMode="decimal" value={String(m.costIn)} onChange={(e) => set({ costIn: num(e.target.value) })} disabled={m.free} /></Field>
        <Field label="Cost out" hint={m.free ? undefined : `US$ per 1M tokens · ~${perQuestion(m, cfg.usdToInr)} credit${perQuestion(m, cfg.usdToInr) === 1 ? "" : "s"} a question`}><Input inputMode="decimal" value={String(m.costOut)} onChange={(e) => set({ costOut: num(e.target.value) })} disabled={m.free} /></Field>
        <Field label="Reads up to (tokens)" error={errors.contextTokens} hint="How much text it can take in at once"><Input inputMode="numeric" value={String(m.contextTokens)} onChange={(e) => set({ contextTokens: num(e.target.value) })} /></Field>
        <Field label="Longest answer (tokens)" error={errors.maxOutput} hint="From the provider’s model page"><Input inputMode="numeric" value={String(m.maxOutput)} onChange={(e) => set({ maxOutput: num(e.target.value) })} /></Field>
      </div>
      <div className="grid gap-2 rounded-xl border px-4 py-2">
        {([
          ["free", "Free model", "Used only on the Free plan. AHEAD pays nothing; the business is charged 1 credit."],
          ["mayTrain", "Provider may keep what is sent", "Usual for free models. Paid plans never use it."],
        ] as const).map(([k, label, hint]) => (
          <label key={k} className="flex items-center justify-between gap-3 py-1.5 text-sm">
            <span><span className="font-medium">{label}</span><span className="block text-xs text-muted-foreground">{hint}</span></span>
            <Switch checked={!!m[k]} onCheckedChange={(v) => set({ [k]: v } as Partial<AiModelDef>)} aria-label={label} />
          </label>
        ))}
      </div>
      {(m.model || tested) && <TestReport state={tested} onTest={() => { if (!Object.keys(check()).length) void tests.test(m) }} />}
    </ActionDialog>
  )
}

function MarkupDialog({ current, onClose, onDone }: { current: number; onClose: () => void; onDone: (x: number) => void }) {
  const [v, setV] = React.useState(String(current))
  return (
    <ActionDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Markup on every model"
      description="What a business pays in credits, over what AHEAD pays the provider. 2× means a ₹1 question costs 20 credits (₹2). Applies when you save a new version."
      submitLabel="Done"
      onSubmit={async () => {
        const x = Number(v)
        if (!(x >= 1 && x <= 10)) return { markup: "1 to 10" }
        onDone(Math.round(x * 100) / 100)
      }}
    >
      <Field label="Markup" required hint="1 to 10"><Input inputMode="decimal" value={v} onChange={(e) => setV(e.target.value.replace(/[^\d.]/g, ""))} /></Field>
    </ActionDialog>
  )
}

function HistoryDialog({ routing, onClose, onRestore }: { routing: Routing; onClose: () => void; onRestore: (v: number) => Promise<void> }) {
  const [restoring, setRestoring] = React.useState<number | null>(null)
  return (
    <ActionDialog open wide onOpenChange={(o) => !o && onClose()} title="History" description="Every saved version, newest first. Going back makes the old one live again as a new version." submitLabel="Close" onSubmit={async () => onClose()}>
      <div className="max-h-[60vh] overflow-y-auto rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Version</TableHead>
              <TableHead>What changed</TableHead>
              <TableHead>By</TableHead>
              <TableHead className="w-28" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {routing.history.map((h) => (
              <TableRow key={h.version}>
                <TableCell className="tabular-nums">{h.version} {h.version === routing.version && <Chip tone="green" className="ml-1">Live</Chip>}</TableCell>
                <TableCell className="max-w-sm whitespace-normal">
                  {h.note}
                  <span className="block text-xs text-muted-foreground">{new Date(h.createdAt).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</span>
                </TableCell>
                <TableCell>{h.by}</TableCell>
                <TableCell className="text-right">
                  {h.version !== routing.version && (
                    <Button size="sm" variant="outline" disabled={restoring !== null} onClick={async () => {
                      setRestoring(h.version)
                      try {
                        await onRestore(h.version)
                        onClose()
                      } catch (e) {
                        toast.error(errorMessage(e))
                      } finally {
                        setRestoring(null)
                      }
                    }}>
                      <RotateCcw /> Go back
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </ActionDialog>
  )
}
