import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { AI_MODEL_KINDS, DEFAULT_ROUTING, routingError, type AiRoutingConfig as RoutingConfig } from '@contracts/ai';
import { signDoc } from '@contracts/licenceSigning';
import { prisma } from '../../kernel/db';
import { AppError } from '../../kernel/errors';
import { audit } from '../../kernel/audit';
import { validate } from '../../middleware/request';
import { allow, requireStaff } from '../../middleware/auth';
import { privateKey } from '../licences/service';
import { erp } from '../erp/client';

// AI page: the routing config every ERP uses (providers, models, which models answer each task
// profile at each quality level), and AI use per business. Admin edits; Admin and Staff read.
// Each save is a new signed version; ERPs get it at once, and pick it up hourly if that failed.

const router = Router();
// AHEAD's own costs and every business's use: never for sellers or partners
router.use(requireStaff, allow('admin', 'staff'));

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

router.get('/routing', async (_req, res) => {
  const current = await currentRouting();
  const history = await prisma.aiRouting.findMany({ orderBy: { version: 'desc' }, take: 50, select: { version: true, note: true, createdById: true, createdAt: true } });
  const people = await prisma.consoleUser.findMany({ where: { id: { in: history.map((h) => h.createdById).filter((x): x is string => !!x) } }, select: { id: true, name: true } });
  res.json({ version: current.version, config: current.config, kinds: AI_MODEL_KINDS, history: history.map((h) => ({ ...h, by: people.find((p) => p.id === h.createdById)?.name ?? 'AHEAD' })) });
});

// The shared routingError() checks the config in full; this only bounds its size
const SaveInput = z.object({
  config: z.object({ usdToInr: z.number(), providers: z.array(z.record(z.unknown())).max(20), models: z.array(z.record(z.unknown())).max(200), profiles: z.record(z.unknown()) }).passthrough(),
  note: z.string().trim().min(3, 'Say what changed').max(200),
});

router.put('/routing', allow('admin'), validate(SaveInput), async (req, res) => {
  const body = req.body as z.infer<typeof SaveInput>;
  const { usdToInr, providers, models, profiles } = body.config;
  const draft = { typ: 'ahead-ai-routing', v: 1, version: 1, usdToInr, providers, models, profiles };
  const bad = routingError(draft);
  if (bad) throw new AppError('VALIDATION_FAILED', bad);
  const row = await saveVersion(draft as unknown as RoutingConfig, body.note, req.staff!.id);
  res.json({ version: row.version, ...(await push(row.token)) });
});

/** Roll back: the chosen version again, as a new version */
router.post('/routing/:version/restore', allow('admin'), validate(z.object({ version: z.coerce.number().int().min(1) }), 'params'), async (req, res) => {
  const old = await prisma.aiRouting.findUnique({ where: { version: Number(req.params.version) } });
  if (!old) throw new AppError('NOT_FOUND', 'That version does not exist.');
  const row = await saveVersion(old.config as unknown as RoutingConfig, `Back to version ${old.version}`, req.staff!.id);
  res.json({ version: row.version, ...(await push(row.token)) });
});

/** AI use per business this period, from the ERP's usage reports */
router.get('/usage', async (_req, res) => {
  const subs = await prisma.subscription.findMany({ where: { status: { not: 'closed' } }, select: { status: true, plan: { select: { key: true, name: true, ai: true } }, business: { select: { id: true, name: true, facts: true, factsAt: true } } } });
  const rows = subs.map((s) => {
    const ai = (s.business.facts as { usage?: { ai?: AiUsage } } | null)?.usage?.ai ?? null;
    return { id: s.business.id, name: s.business.name, plan: s.plan.name, status: s.status, allowance: (s.plan.ai as { creditsPerMonth?: number }).creditsPerMonth ?? 0, ai, reportedAt: s.business.factsAt };
  });
  rows.sort((a, b) => (b.ai?.credits ?? 0) - (a.ai?.credits ?? 0));
  const totals = rows.reduce((t, r) => ({ credits: t.credits + (r.ai?.credits ?? 0), costUsd: t.costUsd + (r.ai?.costUsd ?? 0), requests: t.requests + (r.ai?.requests ?? 0) }), { credits: 0, costUsd: 0, requests: 0 });
  res.json({ data: rows, totals });
});

export interface AiUsage {
  period: string;
  credits: number;
  requests: number;
  failed: number;
  costUsd: number;
  byModel: { model: string; credits: number; requests: number; costUsd: number }[];
}

export default router;
