import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { AI_JOBS, AI_MODEL_KINDS, CREDIT_INR, DEFAULT_ROUTING, planQuality, routingError, typicalAt, type AiModelTest, type AiRoutingConfig as RoutingConfig } from '@contracts/ai';
import { signDoc } from '@contracts/licenceSigning';
import { prisma } from '../../kernel/db';
import { AppError } from '../../kernel/errors';
import { audit } from '../../kernel/audit';
import { validate } from '../../middleware/request';
import { allow, requireStaff } from '../../middleware/auth';
import { privateKey } from '../licences/service';
import { ErpError, erp } from '../erp/client';
import { getSetting } from '../system/settings';
import { scopeOf } from '../businesses/service';
import { aiFor } from '../licences/service';
import { providerCatalog } from './catalog';
import { CreditsInput, addCredits, creditsPreview, extraByBusiness } from './credits';

// AI page. Usage: credits used per business this month, and + Credits; sellers and partners see
// only their own businesses and never AHEAD's cost. Models (Admin only): which models do each job
// on the Free plan and on paid plans. Each save is a new signed version; ERPs get it at once, and
// pick it up hourly if that failed.

const router = Router();
router.use(requireStaff);
const makers = allow('admin', 'staff', 'sales', 'vendor', 'partner_owner', 'partner_staff');
const admin = allow('admin');
/** An ERP that has not reported for a day is shown as late */
const STALE_MS = 24 * 3_600_000;

/** The newest version; version 1 is the built-in OpenRouter set */
export async function currentRouting() {
  const row = await prisma.aiRouting.findFirst({ orderBy: { version: 'desc' } });
  if (row) return row;
  return saveVersion(DEFAULT_ROUTING, 'Built-in OpenRouter set (free models for Free, paid above)', null);
}

export async function saveVersion(body: Omit<RoutingConfig, 'version'> & { version?: number }, note: string, actorId: string | null) {
  return prisma.$transaction(async (tx) => {
    const last = await tx.aiRouting.findFirst({ orderBy: { version: 'desc' }, select: { version: true } });
    const config: RoutingConfig = { ...body, typ: 'ahead-ai-routing', v: 1, version: (last?.version ?? 0) + 1 };
    const row = await tx.aiRouting.create({ data: { version: config.version, config: config as unknown as Prisma.InputJsonValue, token: signDoc(config, privateKey()), note, createdById: actorId } });
    await audit({ actorId, action: 'ai.routing.saved', entity: 'ai_routing', entityId: String(config.version), after: { note } }, tx);
    return row;
  });
}

/** Send to the ERP now; if it fails the ERP's hourly sync picks it up */
async function push(token: string) {
  try {
    const out = await erp<{ applied: boolean; version: number }>('PUT', '/ai-routing', { token });
    return { delivered: true, erpVersion: out.version };
  } catch (e) {
    return { delivered: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** What the ERP last said is failing (no balance, a wrong key, unreachable, a model gone) */
async function aiHealthNow() {
  const h = await getSetting<{ at: string; problems: { kind: string; key: string; problem: string; detail: string; firstAt: string; lastAt: string; count: number }[] }>('ai.health');
  return h ?? { at: null, problems: [] };
}

/** This month's use of each model, over every business's latest report */
async function modelUse(usdToInr: number) {
  const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
  const rows = await prisma.business.findMany({ where: { subscription: { status: { not: 'closed' } } }, select: { facts: true } });
  const out = new Map<string, { requests: number; credits: number; tokensIn: number; tokensOut: number; costInr: number; businesses: number }>();
  for (const r of rows) {
    const ai = (r.facts as { usage?: { ai?: AiUsage } } | null)?.usage?.ai;
    if (!ai || (ai.resetsOn && ai.resetsOn <= today)) continue;
    for (const m of ai.byModel ?? []) {
      const u = out.get(m.model) ?? { requests: 0, credits: 0, tokensIn: 0, tokensOut: 0, costInr: 0, businesses: 0 };
      u.requests += m.requests;
      u.credits += m.credits;
      u.tokensIn += m.tokensIn ?? 0;
      u.tokensOut += m.tokensOut ?? 0;
      u.costInr += m.costUsd * usdToInr;
      u.businesses += 1;
      out.set(m.model, u);
    }
  }
  return Object.fromEntries([...out].map(([k, u]) => [k, { ...u, costInr: Math.round(u.costInr * 100) / 100 }]));
}

/** The provider's public model list, to fill in a new model (Admin) */
router.get('/catalog', admin, async (req, res) => {
  const cfg = (await currentRouting()).config as unknown as RoutingConfig;
  const provider = cfg.providers.find((p) => p.key === String(req.query.provider ?? '')) ?? cfg.providers[0];
  res.json({ provider: provider?.key ?? null, data: provider ? await providerCatalog(provider.baseUrl) : [] });
});

router.get('/routing', admin, async (_req, res) => {
  const current = await currentRouting();
  const history = await prisma.aiRouting.findMany({ orderBy: { version: 'desc' }, take: 50, select: { version: true, note: true, createdById: true, createdAt: true } });
  const people = await prisma.consoleUser.findMany({ where: { id: { in: history.map((h) => h.createdById).filter((x): x is string => !!x) } }, select: { id: true, name: true } });
  const usdToInr = (current.config as { usdToInr?: number }).usdToInr ?? 85;
  res.json({ version: current.version, config: current.config, kinds: AI_MODEL_KINDS, jobs: AI_JOBS, use: await modelUse(usdToInr), health: await aiHealthNow(), history: history.map((h) => ({ ...h, by: people.find((p) => p.id === h.createdById)?.name ?? 'AHEAD' })) });
});

// The shared routingError() checks the config in full; this only bounds its size
const SaveInput = z.object({
  config: z.object({ usdToInr: z.number(), providers: z.array(z.record(z.unknown())).max(20), models: z.array(z.record(z.unknown())).max(200), profiles: z.record(z.unknown()) }).passthrough(),
  note: z.string().trim().min(3, 'Say what changed').max(200),
});

router.put('/routing', admin, validate(SaveInput), async (req, res) => {
  const body = req.body as z.infer<typeof SaveInput>;
  const { usdToInr, providers, models, profiles } = body.config;
  const draft = { typ: 'ahead-ai-routing', v: 1, version: 1, usdToInr, providers, models, profiles };
  const bad = routingError(draft);
  if (bad) throw new AppError('VALIDATION_FAILED', bad);
  const row = await saveVersion(draft as unknown as RoutingConfig, body.note, req.staff!.id);
  res.json({ version: row.version, ...(await push(row.token)) });
});

/** Roll back: the chosen version again, as a new version */
router.post('/routing/:version/restore', admin, validate(z.object({ version: z.coerce.number().int().min(1) }), 'params'), async (req, res) => {
  const old = await prisma.aiRouting.findUnique({ where: { version: Number(req.params.version) } });
  if (!old) throw new AppError('NOT_FOUND', 'That version does not exist.');
  const row = await saveVersion(old.config as unknown as RoutingConfig, `Back to version ${old.version}`, req.staff!.id);
  res.json({ version: row.version, ...(await push(row.token)) });
});

/**
 * Try one model through the ERP, where the provider keys are. It may be a model not saved yet, so
 * a new one can be tried before it is added. AHEAD pays the provider a few paise.
 */
router.post('/test', admin, validate(z.object({ model: z.record(z.unknown()) })), async (req, res) => {
  const cfg = (await currentRouting()).config as unknown as RoutingConfig;
  // The same check a saved version gets, on this model alone
  const bad = routingError({ typ: 'ahead-ai-routing', v: 1, version: 1, usdToInr: cfg.usdToInr, providers: cfg.providers, models: [req.body.model], profiles: {} });
  if (bad) throw new AppError('VALIDATION_FAILED', bad);
  try {
    res.json(await erp<AiModelTest>('POST', '/ai-test', { model: req.body.model }, 45_000));
  } catch (e) {
    if (e instanceof ErpError && e.httpStatus === 404) throw new AppError('PROVIDER_UNAVAILABLE', 'This ERP version can’t test models yet. Update the ERP first.');
    throw e;
  }
});

/** What one typical question and one bill cost at a plan's level, for the plan's calculator (Admin: plans are edited only there) */
router.get('/typical', admin, validate(z.object({ free: z.enum(['0', '1']).default('0') }), 'query'), async (req, res) => {
  const cfg = (await currentRouting()).config as unknown as RoutingConfig;
  const quality = planQuality(req.query.free === '1');
  res.json({ question: typicalAt(cfg, quality, 'question'), bill: typicalAt(cfg, quality, 'bill') });
});

/** AI use per business this month, from the ERP's usage reports, most used first */
router.get('/usage', makers, validate(z.object({ businessId: z.string().uuid().optional() }), 'query'), async (req, res) => {
  const team = req.staff!.role === 'admin';
  const one = req.query.businessId as string | undefined;
  const subs = await prisma.subscription.findMany({
    where: { status: { not: 'closed' }, business: { ...scopeOf(req.staff!), ...(one ? { id: one } : {}) } },
    select: { status: true, plan: { select: { key: true, name: true, ai: true, isFree: true } }, business: { select: { id: true, name: true, facts: true, factsAt: true, provisionedAt: true, aiCreditAsk: { select: { credits: true, askedBy: true, askedAt: true } } } } },
  });
  const extra = await extraByBusiness(subs.map((s) => s.business.id));
  const usdToInr = team ? (((await currentRouting()).config as { usdToInr?: number }).usdToInr ?? 85) : 0;
  const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
  const monthly = new Map<string, number>();
  const rows = [];
  for (const s of subs) {
    const ai = (s.business.facts as { usage?: { ai?: AiUsage } } | null)?.usage?.ai ?? null;
    // The plan's monthly credits as the licence gives them (trial and Free use their own plan's)
    const k = `${s.status}:${s.plan.key}`;
    if (!monthly.has(k)) monthly.set(k, (await aiFor(s.status, s.plan)).creditsPerMonth);
    // A report from a month that has since reset says nothing about this month
    const current = !!ai && (!ai.resetsOn || ai.resetsOn > today);
    const given = extra.get(s.business.id) ?? 0;
    rows.push({
      id: s.business.id,
      name: s.business.name,
      plan: s.plan.name,
      status: s.status,
      allowance: current && ai?.allowance != null ? ai.allowance : monthly.get(k)!,
      used: current ? ai!.credits : 0,
      requests: current ? ai!.requests : 0,
      resetsOn: current ? ai!.resetsOn ?? null : null,
      extra: { given, left: Math.max(0, given - (ai?.extraUsed ?? 0)) },
      ask: s.business.aiCreditAsk,
      reportedAt: s.business.factsAt,
      late: !!s.business.provisionedAt && (!s.business.factsAt || Date.now() - s.business.factsAt.getTime() > STALE_MS),
      ...(team ? { costUsd: current ? ai!.costUsd : 0, costInr: current ? Math.round(ai!.costUsd * usdToInr * 100) / 100 : 0 } : {}),
    });
  }
  rows.sort((a, b) => b.used - a.used || a.name.localeCompare(b.name));
  const credits = rows.reduce((t, r) => t + r.used, 0);
  const totals: Record<string, number | null> = { credits, requests: rows.reduce((t, r) => t + r.requests, 0) };
  if (team) {
    const costUsd = rows.reduce((t, r) => t + (r.costUsd ?? 0), 0);
    const worth = credits * CREDIT_INR;
    totals.costUsd = Math.round(costUsd * 1e6) / 1e6;
    totals.costInr = Math.round(costUsd * usdToInr * 100) / 100;
    totals.margin = worth > 0 ? Math.round((1 - (costUsd * usdToInr) / worth) * 100) : null;
  }
  res.json({ data: rows, totals, showCost: team, canGiveFree: team, ...(team ? { health: await aiHealthNow() } : {}) });
});

const BizId = z.object({ id: z.string().uuid() });
/** What extra credits would cost (shown in the + Credits dialog) */
router.post('/businesses/:id/credits/quote', makers, validate(BizId, 'params'), validate(CreditsInput.pick({ credits: true })), async (req, res) => {
  res.json(await creditsPreview(req.staff!, String(req.params.id), req.body.credits));
});
/** + Credits: a credits order (paid like any order), or free (Admin) */
router.post('/businesses/:id/credits', makers, validate(BizId, 'params'), validate(CreditsInput), async (req, res) => {
  res.status(201).json(await addCredits(req.staff!, String(req.params.id), req.body));
});

export interface AiUsage {
  period: string;
  resetsOn?: string;
  allowance?: number;
  extraUsed?: number;
  credits: number;
  requests: number;
  failed: number;
  costUsd: number;
  byModel: { model: string; credits: number; requests: number; costUsd: number; tokensIn?: number; tokensOut?: number }[];
}

export default router;
