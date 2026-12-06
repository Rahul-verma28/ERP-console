"use client"

import * as React from "react"
import { toast } from "sonner"
import { ArrowDown, ArrowUp, Bot, Cpu, History, Plus, RotateCcw, Server, Wallet, X } from "lucide-react"
import { AI_PROFILES, AI_QUALITIES, CREDIT_INR, costOf, creditsFor, routingError, type AiModelDef, type AiProfile, type AiProviderDef, type AiQuality, type AiRoutingConfig } from "@contracts/ai"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ActionDialog } from "@/components/action-dialog"
import { Field } from "@/components/form"
import { SearchSelect } from "@/components/search-select"
import { ActionMenu } from "@/components/page-parts"
import { Chip, Empty, Failed, Loading, Page, PageTabs, Panel, Stat, StatGrid, useTab } from "@/components/kit"
import { api, errorMessage } from "@/lib/api"
import { useAuth } from "@/lib/auth"
import { useApi } from "@/lib/use-api"
import { cn } from "@/lib/utils"

// AI: the routing config every ERP uses — providers, models and which models answer each task at
// each quality level — kept as signed versions (a change or a rollback is a new version), and AI
// use per business with AHEAD's real cost. Admin edits; Staff reads.

interface Routing {
  version: number
  config: AiRoutingConfig
  history: { version: number; note: string; by: string; createdAt: string }[]
}
interface UsageRow {
  id: string
  name: string
  plan: string
  status: string
  allowance: number
  ai: { period: string; credits: number; requests: number; failed: number; costUsd: number } | null
  reportedAt: string | null
}

const TABS = ["models", "profiles", "versions", "usage"] as const
type Tab = (typeof TABS)[number]

const PROFILE_TEXT: Record<AiProfile, string> = {
  "chat.fast": "Fast chat",
  "chat.smart": "Smart chat",
  "extract.document": "Read a bill",
  "embed.default": "Search index",
  "stt.default": "Speech to text",
  "tts.default": "Text to speech",
  "rerank.default": "Search ordering",
}
const LEVEL_TEXT: Record<AiQuality, string> = { free: "Free", economy: "Economy", balanced: "Balanced", best: "Best" }
const KIND_TEXT: Record<AiModelDef["kind"], string> = { llm: "Chat", embedding: "Embedding", stt: "Speech to text", tts: "Text to speech", vision: "Vision", rerank: "Rerank" }

/** Credits a typical question costs on a model (6,000 tokens in, 600 out) */
const perQuestion = (m: AiModelDef, usdToInr: number) => (m.free ? 1 : creditsFor(costOf(m, 6000, 600), usdToInr, m.markup))
const fmt = (n: number, d = 0) => n.toLocaleString("en-IN", { maximumFractionDigits: d, minimumFractionDigits: d })

export default function AiPage() {
  const { is } = useAuth()
  const routing = useApi<Routing>("/ai/routing")
  const usage = useApi<{ data: UsageRow[]; totals: { credits: number; costUsd: number; requests: number } }>("/ai/usage")
  const [tab, setTab] = useTab<Tab>(TABS, "models")
  if (routing.error && !routing.data) return <Failed error={routing.error} onRetry={routing.reload} />
  if (!routing.data) return <Loading rows={6} />
  return <Editor key={routing.data.version} routing={routing.data} usage={usage} admin={is("admin")} tab={tab} setTab={setTab} onSaved={routing.reload} />
}

function Editor({ routing, usage, admin, tab, setTab, onSaved }: {
  routing: Routing
  usage: ReturnType<typeof useApi<{ data: UsageRow[]; totals: { credits: number; costUsd: number; requests: number } }>>
  admin: boolean
  tab: Tab
  setTab: (t: Tab) => void
  onSaved: () => Promise<void> | void
}) {
  const [cfg, setCfg] = React.useState<AiRoutingConfig>(routing.config)
  const [saveOpen, setSaveOpen] = React.useState(false)
  const [note, setNote] = React.useState("")
  const dirty = JSON.stringify(cfg) !== JSON.stringify(routing.config)
  const problem = dirty ? routingError({ ...cfg, version: routing.version + 1 }) : null

  const push = (out: { version: number; delivered: boolean; error?: string }) =>
    out.delivered ? toast.success(`Version ${out.version} is live on the ERP`) : toast.warning(`Version ${out.version} saved. The ERP will pick it up within the hour (${out.error ?? "not reachable now"}).`)

  return (
    <Page
      title="AI"
      subtitle="Which AI models every business uses, at what cost, and how much they use. Keys stay on the ERP server; this page only names them."
      actions={
        <>
          <Chip tone="green">Version {routing.version} live</Chip>
          {admin && dirty && (
            <>
              <Button variant="ghost" onClick={() => setCfg(routing.config)}>Discard</Button>
              <Button onClick={() => setSaveOpen(true)} disabled={!!problem} title={problem ?? undefined}>Save as version {routing.version + 1}</Button>
            </>
          )}
        </>
      }
    >
      {problem && <p className="rounded-xl border border-amber-500/40 bg-amber-500/5 px-4 py-2.5 text-sm text-amber-800 dark:text-amber-300">Can’t save yet: {problem}.</p>}
      <PageTabs
        tabs={[
          { key: "models", label: "Models", count: cfg.models.length },
          { key: "profiles", label: "Profiles" },
          { key: "versions", label: "Versions", count: routing.history.length },
          { key: "usage", label: "Usage" },
        ]}
        active={tab}
        onChange={setTab}
      />
      {tab === "models" && <Models cfg={cfg} setCfg={setCfg} admin={admin} />}
      {tab === "profiles" && <Profiles cfg={cfg} setCfg={setCfg} admin={admin} />}
      {tab === "versions" && (
        <Versions
          routing={routing}
          admin={admin}
          onRestore={async (v) => {
            push(await api.post<{ version: number; delivered: boolean; error?: string }>(`/ai/routing/${v}/restore`))
            await onSaved()
          }}
        />
      )}
      {tab === "usage" && <Usage usage={usage} usdToInr={cfg.usdToInr} />}

      <ActionDialog
        open={saveOpen}
        onOpenChange={setSaveOpen}
        title={`Save as version ${routing.version + 1}`}
        description="Every ERP switches to it within seconds. You can go back to any version later."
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
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="e.g. Economy now tries DeepSeek first" />
        </Field>
      </ActionDialog>
    </Page>
  )
}

// ── Models and providers ──

const BLANK_MODEL = (provider: string): AiModelDef => ({ key: "", provider, model: "", kind: "llm", tools: true, vision: false, contextTokens: 128_000, maxOutput: 8192, costIn: 0, costOut: 0, markup: 2, free: false, mayTrain: false, dataRegion: "global", active: true })

function Models({ cfg, setCfg, admin }: { cfg: AiRoutingConfig; setCfg: (c: AiRoutingConfig) => void; admin: boolean }) {
  const [editing, setEditing] = React.useState<{ index: number; model: AiModelDef } | null>(null)
  const [provider, setProvider] = React.useState<{ index: number; p: AiProviderDef } | null>(null)
  const inUse = (key: string) => Object.values(cfg.profiles).some((levels) => levels && Object.values(levels).some((list) => list.includes(key)))
  return (
    <div className="grid gap-5">
      <Panel
        padded={false}
        title="Models"
        description="Cost is what the provider charges in US$ per million tokens. Credits are worked out from it with the markup."
        action={admin ? <Button size="sm" onClick={() => setEditing({ index: -1, model: BLANK_MODEL(cfg.providers[0]?.key ?? "") })}><Plus /> Add model</Button> : undefined}
      >
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Model</TableHead>
                <TableHead>Provider id</TableHead>
                <TableHead>Kind</TableHead>
                <TableHead className="text-right">US$ in / out per 1M</TableHead>
                <TableHead className="text-right">Markup</TableHead>
                <TableHead className="text-right">Credits a question</TableHead>
                <TableHead>Data</TableHead>
                <TableHead>Status</TableHead>
                {admin && <TableHead className="w-10" />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {cfg.models.map((m, i) => (
                <TableRow key={m.key || i}>
                  <TableCell className="font-mono text-xs font-medium">{m.key}</TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">{m.model}</TableCell>
                  <TableCell>{KIND_TEXT[m.kind]}</TableCell>
                  <TableCell className="text-right font-mono text-xs tabular-nums">{m.free ? "Free" : `${m.costIn} / ${m.costOut}`}</TableCell>
                  <TableCell className="text-right tabular-nums">{m.free ? "—" : `${m.markup}×`}</TableCell>
                  <TableCell className="text-right tabular-nums">{m.kind === "llm" || m.kind === "vision" ? `~${perQuestion(m, cfg.usdToInr)}` : "—"}</TableCell>
                  <TableCell>{m.mayTrain ? <Chip tone="amber">May keep prompts</Chip> : m.dataRegion === "in" ? <Chip tone="blue">India</Chip> : <Chip tone="grey">Not kept</Chip>}</TableCell>
                  <TableCell>{m.active ? <Chip tone="green">Active</Chip> : <Chip tone="grey">Inactive</Chip>}</TableCell>
                  {admin && (
                    <TableCell>
                      <ActionMenu
                        items={[
                          { label: "Edit", onClick: () => setEditing({ index: i, model: m }) },
                          { label: m.active ? "Make inactive" : "Make active", onClick: () => setCfg({ ...cfg, models: cfg.models.map((x, j) => (j === i ? { ...x, active: !x.active } : x)) }) },
                          ...(!inUse(m.key) ? [{ label: "Remove", onClick: () => setCfg({ ...cfg, models: cfg.models.filter((_, j) => j !== i) }) }] : []),
                        ]}
                      />
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Panel>

      <Panel
        padded={false}
        title="Providers"
        description="The ERP reads each provider’s key from the server setting named here. Keys are never typed into the Console."
        action={admin ? <Button size="sm" variant="outline" onClick={() => setProvider({ index: -1, p: { key: "", adapter: "openai_compatible", baseUrl: "https://", keyRef: "" } })}><Plus /> Add provider</Button> : undefined}
      >
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Provider</TableHead>
                <TableHead>Address</TableHead>
                <TableHead>Key setting</TableHead>
                <TableHead className="text-right">Models</TableHead>
                {admin && <TableHead className="w-10" />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {cfg.providers.map((p, i) => (
                <TableRow key={p.key || i}>
                  <TableCell className="font-medium">{p.key}</TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">{p.baseUrl}</TableCell>
                  <TableCell className="font-mono text-xs">{p.keyRef}</TableCell>
                  <TableCell className="text-right tabular-nums">{cfg.models.filter((m) => m.provider === p.key).length}</TableCell>
                  {admin && (
                    <TableCell>
                      <ActionMenu items={[{ label: "Edit", onClick: () => setProvider({ index: i, p }) }]} />
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Panel>

      {editing && <ModelDialog cfg={cfg} editing={editing} onClose={() => setEditing(null)} onDone={(m) => setCfg({ ...cfg, models: editing.index < 0 ? [...cfg.models, m] : cfg.models.map((x, j) => (j === editing.index ? m : x)) })} />}
      {provider && <ProviderDialog cfg={cfg} editing={provider} onClose={() => setProvider(null)} onDone={(p) => setCfg({ ...cfg, providers: provider.index < 0 ? [...cfg.providers, p] : cfg.providers.map((x, j) => (j === provider.index ? p : x)), models: provider.index < 0 ? cfg.models : cfg.models.map((m) => (m.provider === cfg.providers[provider.index].key ? { ...m, provider: p.key } : m)) })} />}
    </div>
  )
}

function ModelDialog({ cfg, editing, onClose, onDone }: { cfg: AiRoutingConfig; editing: { index: number; model: AiModelDef }; onClose: () => void; onDone: (m: AiModelDef) => void }) {
  const [m, setM] = React.useState(editing.model)
  const [errors, setErrors] = React.useState<Record<string, string>>({})
  const num = (v: string) => (v === "" ? 0 : Number(v.replace(/[^\d.]/g, "")))
  const set = (p: Partial<AiModelDef>) => setM((x) => ({ ...x, ...p }))
  return (
    <ActionDialog
      open
      wide
      onOpenChange={(o) => !o && onClose()}
      title={editing.index < 0 ? "Add model" : `Edit ${editing.model.key}`}
      description="Changes take effect when you save a new version."
      submitLabel={editing.index < 0 ? "Add model" : "Done"}
      onSubmit={async () => {
        const e: Record<string, string> = {}
        if (!/^[a-z0-9][a-z0-9._:/-]{1,120}$/i.test(m.key)) e.key = "Letters, numbers, . _ : / - (e.g. or/qwen-flash)"
        else if (cfg.models.some((x, j) => x.key === m.key && j !== editing.index)) e.key = "Another model has this key"
        if (!m.model.trim()) e.model = "Enter the provider’s model id"
        if (!(m.markup >= 1 && m.markup <= 10)) e.markup = "1 to 10"
        if (!(m.contextTokens > 0)) e.contextTokens = "Enter the context size"
        if (!(m.maxOutput > 0)) e.maxOutput = "Enter the longest answer"
        setErrors(e)
        if (Object.keys(e).length) return e
        onDone({ ...m, costIn: m.free ? 0 : m.costIn, costOut: m.free ? 0 : m.costOut })
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Our key" required error={errors.key} hint="Used in profiles and reports"><Input value={m.key} onChange={(e) => set({ key: e.target.value.trim() })} placeholder="e.g. or/qwen-flash" disabled={editing.index >= 0} /></Field>
        <Field label="Provider" required>
          <SearchSelect value={m.provider} onChange={(v) => set({ provider: v })} options={cfg.providers.map((p) => ({ value: p.key, label: p.key }))} />
        </Field>
        <Field label="Provider’s model id" required error={errors.model}><Input value={m.model} onChange={(e) => set({ model: e.target.value.trim() })} placeholder="e.g. qwen/qwen3.7-flash" /></Field>
        <Field label="Kind" required>
          <SearchSelect value={m.kind} onChange={(v) => set({ kind: v as AiModelDef["kind"] })} options={Object.entries(KIND_TEXT).map(([value, label]) => ({ value, label }))} />
        </Field>
        <Field label="Cost in" hint="US$ per 1M tokens"><Input inputMode="decimal" value={String(m.costIn)} onChange={(e) => set({ costIn: num(e.target.value) })} disabled={m.free} /></Field>
        <Field label="Cost out" hint="US$ per 1M tokens"><Input inputMode="decimal" value={String(m.costOut)} onChange={(e) => set({ costOut: num(e.target.value) })} disabled={m.free} /></Field>
        <Field label="Markup" hint={`~${perQuestion(m, cfg.usdToInr)} credits a question`} error={errors.markup}><Input inputMode="decimal" value={String(m.markup)} onChange={(e) => set({ markup: num(e.target.value) })} disabled={m.free} /></Field>
        <Field label="Context tokens" error={errors.contextTokens}><Input inputMode="numeric" value={String(m.contextTokens)} onChange={(e) => set({ contextTokens: num(e.target.value) })} /></Field>
        <Field label="Longest answer (tokens)" error={errors.maxOutput}><Input inputMode="numeric" value={String(m.maxOutput)} onChange={(e) => set({ maxOutput: num(e.target.value) })} /></Field>
        <Field label="Data stays in">
          <SearchSelect value={m.dataRegion} onChange={(v) => set({ dataRegion: v as "global" | "in" })} options={[{ value: "global", label: "Anywhere" }, { value: "in", label: "India" }]} />
        </Field>
      </div>
      <div className="grid gap-2 rounded-xl border px-4 py-2">
        {([
          ["free", "Free model", "Only for the Free level. Costs AHEAD nothing; charged 1 credit."],
          ["mayTrain", "May keep prompts", "The provider may keep or learn from what is sent. Paid levels skip it unless the business allows."],
          ["tools", "Can use tools", "Needed by Ask AHEAD"],
          ["vision", "Reads images", "Needed for bill capture"],
          ["audio", "Hears speech", "Needed for voice questions"],
        ] as const).map(([k, label, hint]) => (
          <label key={k} className="flex items-center justify-between gap-3 py-1.5 text-sm">
            <span><span className="font-medium">{label}</span><span className="block text-xs text-muted-foreground">{hint}</span></span>
            <Switch checked={!!m[k]} onCheckedChange={(v) => set({ [k]: v } as Partial<AiModelDef>)} aria-label={label} />
          </label>
        ))}
      </div>
    </ActionDialog>
  )
}

function ProviderDialog({ cfg, editing, onClose, onDone }: { cfg: AiRoutingConfig; editing: { index: number; p: AiProviderDef }; onClose: () => void; onDone: (p: AiProviderDef) => void }) {
  const [p, setP] = React.useState(editing.p)
  const [errors, setErrors] = React.useState<Record<string, string>>({})
  return (
    <ActionDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={editing.index < 0 ? "Add provider" : `Edit ${editing.p.key}`}
      description="Any service with an OpenAI-style API: OpenRouter, OpenAI, Groq, DeepSeek, or your own vLLM or Ollama server."
      submitLabel={editing.index < 0 ? "Add provider" : "Done"}
      onSubmit={async () => {
        const e: Record<string, string> = {}
        if (!/^[a-z0-9][a-z0-9._-]{1,40}$/i.test(p.key)) e.key = "Letters, numbers, . _ -"
        else if (cfg.providers.some((x, j) => x.key === p.key && j !== editing.index)) e.key = "Another provider has this name"
        if (!/^https?:\/\/\S+$/.test(p.baseUrl)) e.baseUrl = "Enter the API address, e.g. https://api.groq.com/openai/v1"
        if (!/^[A-Z][A-Z0-9_]{2,60}_(API_KEY|KEY)$/.test(p.keyRef)) e.keyRef = "A server setting name ending in _API_KEY, e.g. GROQ_API_KEY"
        setErrors(e)
        if (Object.keys(e).length) return e
        onDone(p)
      }}
    >
      <Field label="Name" required error={errors.key}><Input value={p.key} onChange={(e) => setP({ ...p, key: e.target.value.trim() })} placeholder="e.g. groq" /></Field>
      <Field label="API address" required error={errors.baseUrl}><Input value={p.baseUrl} onChange={(e) => setP({ ...p, baseUrl: e.target.value.trim() })} /></Field>
      <Field label="Key setting on the ERP server" required error={errors.keyRef} hint="Add the key itself to the ERP’s environment under this name"><Input value={p.keyRef} onChange={(e) => setP({ ...p, keyRef: e.target.value.trim().toUpperCase() })} placeholder="GROQ_API_KEY" /></Field>
    </ActionDialog>
  )
}

// ── Profiles: which models answer each task, in order ──

function Profiles({ cfg, setCfg, admin }: { cfg: AiRoutingConfig; setCfg: (c: AiRoutingConfig) => void; admin: boolean }) {
  const setList = (profile: AiProfile, level: AiQuality, list: string[]) => {
    const current = cfg.profiles[profile] ?? { free: [], economy: [], balanced: [], best: [] }
    setCfg({ ...cfg, profiles: { ...cfg.profiles, [profile]: { ...current, [level]: list } } })
  }
  const shown = AI_PROFILES.filter((p) => cfg.profiles[p] || p === "chat.fast" || p === "chat.smart" || p === "extract.document")
  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted-foreground">The first model answers; if it fails or is busy, the next one does. Free lists hold free models only; the other levels hold paid models only.</p>
      {shown.map((profile) => {
        const levels = cfg.profiles[profile]
        return (
          <Panel key={profile} title={PROFILE_TEXT[profile]} description={<span className="font-mono">{profile}</span>}>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              {AI_QUALITIES.map((level) => {
                const list = levels?.[level] ?? []
                const options = cfg.models.filter((m) => m.free === (level === "free") && !list.includes(m.key)).map((m) => ({ value: m.key, label: m.key, keywords: m.model }))
                return (
                  <div key={level} className="grid content-start gap-2 rounded-xl border p-3">
                    <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{LEVEL_TEXT[level]}</span>
                    {list.length === 0 && <span className="text-xs text-muted-foreground">No model: this level can’t answer this task.</span>}
                    {list.map((key, i) => {
                      const m = cfg.models.find((x) => x.key === key)
                      return (
                        <div key={key} className={cn("flex items-center gap-1 rounded-lg bg-muted/60 px-2 py-1.5", m && !m.active && "opacity-50")}>
                          <span className="w-4 text-[11px] tabular-nums text-muted-foreground">{i + 1}</span>
                          <span className="min-w-0 flex-1 truncate font-mono text-xs" title={m?.model}>{key}</span>
                          {admin && (
                            <>
                              <Button type="button" variant="ghost" size="icon-xs" aria-label="Move up" disabled={i === 0} onClick={() => setList(profile, level, swap(list, i, i - 1))}><ArrowUp /></Button>
                              <Button type="button" variant="ghost" size="icon-xs" aria-label="Move down" disabled={i === list.length - 1} onClick={() => setList(profile, level, swap(list, i, i + 1))}><ArrowDown /></Button>
                              <Button type="button" variant="ghost" size="icon-xs" aria-label="Remove" onClick={() => setList(profile, level, list.filter((k) => k !== key))}><X /></Button>
                            </>
                          )}
                        </div>
                      )
                    })}
                    {admin && options.length > 0 && list.length < 8 && (
                      <SearchSelect value="" onChange={(v) => setList(profile, level, [...list, v])} options={options} placeholder="Add a model" searchable />
                    )}
                  </div>
                )
              })}
            </div>
          </Panel>
        )
      })}
    </div>
  )
}

const swap = (list: string[], a: number, b: number) => {
  const out = [...list]
  ;[out[a], out[b]] = [out[b], out[a]]
  return out
}

// ── Versions ──

function Versions({ routing, admin, onRestore }: { routing: Routing; admin: boolean; onRestore: (v: number) => Promise<void> }) {
  const [restoring, setRestoring] = React.useState<number | null>(null)
  return (
    <Panel padded={false} title="Versions" description="Every saved version, newest first. Going back makes the old one live again as a new version.">
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Version</TableHead>
              <TableHead>What changed</TableHead>
              <TableHead>By</TableHead>
              <TableHead>When</TableHead>
              {admin && <TableHead className="w-32" />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {routing.history.map((h) => (
              <TableRow key={h.version}>
                <TableCell className="tabular-nums">
                  {h.version} {h.version === routing.version && <Chip tone="green" className="ml-1">Live</Chip>}
                </TableCell>
                <TableCell className="max-w-md whitespace-normal">{h.note}</TableCell>
                <TableCell>{h.by}</TableCell>
                <TableCell>{new Date(h.createdAt).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</TableCell>
                {admin && (
                  <TableCell className="text-right">
                    {h.version !== routing.version && (
                      <Button size="sm" variant="outline" disabled={restoring !== null} onClick={async () => {
                        setRestoring(h.version)
                        try {
                          await onRestore(h.version)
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
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </Panel>
  )
}

// ── Usage per business ──

function Usage({ usage, usdToInr }: { usage: ReturnType<typeof useApi<{ data: UsageRow[]; totals: { credits: number; costUsd: number; requests: number } }>>; usdToInr: number }) {
  if (usage.error && !usage.data) return <Failed error={usage.error} onRetry={usage.reload} />
  if (!usage.data) return <Loading rows={4} />
  const { data, totals } = usage.data
  const costInr = totals.costUsd * usdToInr
  const soldInr = totals.credits * CREDIT_INR
  const margin = soldInr > 0 ? Math.round(((soldInr - costInr) / soldInr) * 100) : null
  const used = data.filter((r) => r.ai)
  return (
    <div className="grid gap-5">
      <StatGrid cols={4}>
        <Stat label="Credits used this period" value={fmt(totals.credits)} icon={Bot} />
        <Stat label="Requests" value={fmt(totals.requests)} icon={Cpu} />
        <Stat label="AHEAD’s model cost" value={`₹${fmt(costInr, 2)}`} hint={`US$${fmt(totals.costUsd, 4)} at ₹${usdToInr}`} icon={Wallet} />
        <Stat label="Margin on credits used" value={margin === null ? "—" : `${margin}%`} hint={`₹${fmt(soldInr, 2)} of credits at ₹${CREDIT_INR} each`} icon={Server} tone={margin !== null && margin < 30 ? "warn" : "good"} />
      </StatGrid>
      <Panel padded={false} title="By business" description="From each ERP’s report, sent every hour. Counts only; no questions or answers reach the Console.">
        {used.length === 0 ? (
          <div className="p-5"><Empty icon={History} title="No AI use reported yet" text="Businesses show here after their first AI request and the next hourly report." /></div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Business</TableHead>
                  <TableHead>Plan</TableHead>
                  <TableHead className="text-right">Credits used / month</TableHead>
                  <TableHead className="text-right">Requests</TableHead>
                  <TableHead className="text-right">Failed</TableHead>
                  <TableHead className="text-right">Cost ₹</TableHead>
                  <TableHead>Reported</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {used.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="font-medium">{r.name}</TableCell>
                    <TableCell>{r.plan}</TableCell>
                    <TableCell className={cn("text-right tabular-nums", r.ai!.credits > r.allowance * 0.8 && "text-amber-700 dark:text-amber-400")}>{fmt(r.ai!.credits)} / {fmt(r.allowance)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt(r.ai!.requests)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt(r.ai!.failed)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt(r.ai!.costUsd * usdToInr, 3)}</TableCell>
                    <TableCell>{r.reportedAt ? new Date(r.reportedAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Panel>
    </div>
  )
}
