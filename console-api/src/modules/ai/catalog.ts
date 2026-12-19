import type { AiModelDef } from '@contracts/ai';

// The provider's own list of models (OpenRouter publishes it without a key), so Admin picks a model
// and its prices, size and abilities fill in by themselves. Nothing about any business is sent.

export interface CatalogModel {
  id: string;
  name: string;
  kind: AiModelDef['kind'];
  tools: boolean;
  vision: boolean;
  audio: boolean;
  contextTokens: number;
  maxOutput: number;
  /** US$ per 1M tokens */
  costIn: number;
  costOut: number;
  free: boolean;
}

interface Raw {
  id: string;
  name?: string;
  context_length?: number;
  architecture?: { input_modalities?: string[]; output_modalities?: string[] };
  pricing?: { prompt?: string; completion?: string };
  top_provider?: { max_completion_tokens?: number | null };
  supported_parameters?: string[];
}

const HOUR = 3_600_000;
const cache = new Map<string, { at: number; list: CatalogModel[] }>();
const perMillion = (v?: string) => Math.round(Number(v ?? 0) * 1e6 * 10_000) / 10_000;

function toModel(r: Raw): CatalogModel {
  const input = r.architecture?.input_modalities ?? ['text'];
  const embeds = (r.architecture?.output_modalities ?? []).includes('embeddings');
  const vision = input.includes('image');
  const costIn = Math.max(0, perMillion(r.pricing?.prompt));
  const costOut = Math.max(0, perMillion(r.pricing?.completion));
  const context = r.context_length ?? 8192;
  return {
    id: r.id,
    name: r.name ?? r.id,
    kind: embeds ? 'embedding' : vision ? 'vision' : 'llm',
    tools: !embeds && (r.supported_parameters ?? []).includes('tools'),
    vision: !embeds && vision,
    audio: !embeds && input.includes('audio'),
    contextTokens: context,
    maxOutput: embeds ? 1 : (r.top_provider?.max_completion_tokens ?? Math.min(16_384, context)),
    costIn,
    costOut,
    free: r.id.endsWith(':free') || (costIn === 0 && costOut === 0),
  };
}

/** Chat and embedding models of an OpenAI-compatible provider; [] if it has no public list */
export async function providerCatalog(baseUrl: string): Promise<CatalogModel[]> {
  const held = cache.get(baseUrl);
  if (held && Date.now() - held.at < HOUR) return held.list;
  const get = async (path: string) => {
    try {
      const res = await fetch(`${baseUrl.replace(/\/$/, '')}${path}`, { signal: AbortSignal.timeout(15_000) });
      if (!res.ok) return [];
      const body = (await res.json()) as { data?: Raw[] };
      return Array.isArray(body.data) ? body.data.filter((r) => typeof r?.id === 'string') : [];
    } catch {
      return [];
    }
  };
  const [chat, embed] = await Promise.all([get('/models'), get('/embeddings/models')]);
  const seen = new Set<string>();
  const list = [...chat, ...embed].filter((r) => !seen.has(r.id) && seen.add(r.id)).map(toModel).sort((a, b) => a.name.localeCompare(b.name));
  if (list.length) cache.set(baseUrl, { at: Date.now(), list });
  return list;
}
