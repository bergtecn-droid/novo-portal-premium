import { createHash } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Article, Block, MediaItem } from "./types";
import type { PortalSettings } from "./settings";

/**
 * Armazenamento em ARQUIVOS do proprio servidor — sem servico externo
 * (nao usa mais o Vercel Blob, portanto sem limite mensal de operacoes).
 *
 * - Dados: PORTAL_DATA_DIR (padrao: ./data dentro da pasta do projeto)
 *   - published-articles.json  (materias publicadas)
 *   - portal-settings.json     (marca, banners, bloqueio etc.)
 *   - admin-auth.json          (hash da senha trocada no painel)
 *   - uploads/<hash>.<ext>     (fotos/videos enviados, servidos por
 *                               /api/media/uploads/<hash>.<ext>)
 */

const DATA_DIR =
  process.env.PORTAL_DATA_DIR || path.join(process.cwd(), "data");
const UPLOADS_DIR = path.join(DATA_DIR, "uploads");

export const MEDIA_BASE = "/api/media/uploads";

const MIME_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
};

async function ensureDirs(): Promise<void> {
  await mkdir(UPLOADS_DIR, { recursive: true });
}

/** Le um arquivo JSON da pasta de dados (null se nao existe/invalido). */
export async function readJsonFile<T>(name: string): Promise<T | null> {
  try {
    const raw = await readFile(
      path.join(DATA_DIR, path.basename(name)),
      "utf8",
    );
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/** Grava um arquivo JSON na pasta de dados. */
export async function writeJsonFile(
  name: string,
  data: unknown,
): Promise<void> {
  await ensureDirs();
  await writeFile(
    path.join(DATA_DIR, path.basename(name)),
    JSON.stringify(data, null, 2),
    "utf8",
  );
}

export function storageActive(): boolean {
  // Armazenamento local em disco: sempre ativo.
  return true;
}

/** Teste real de gravacao: o servidor consegue escrever na pasta de dados? */
export async function storageWriteOk(): Promise<boolean> {
  try {
    await ensureDirs();
    const probe = path.join(DATA_DIR, ".probe");
    await writeFile(probe, "ok", "utf8");
    await unlink(probe);
    return true;
  } catch {
    return false;
  }
}

// Cache em memoria (60s) para poupar leitura de disco a cada visita.
// E invalidado a cada gravacao (writePublished/writePortalSettings).
let _pubCache: { at: number; data: Article[] } | null = null;
let _settingsCache: { at: number; data: PortalSettings | null } | null = null;
const CACHE_TTL_MS = 60_000;

export async function readPublished(): Promise<Article[]> {
  if (_pubCache && Date.now() - _pubCache.at < CACHE_TTL_MS) {
    return _pubCache.data;
  }
  const data = await readJsonFile<{ articles?: Article[] }>(
    "published-articles.json",
  );
  const articles = Array.isArray(data?.articles) ? data!.articles : [];
  _pubCache = { at: Date.now(), data: articles };
  return articles;
}

function parseDataUrl(value: string) {
  const match = /^data:([-\w.+/]+);base64,(.+)$/s.exec(value.trim());
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const ext = MIME_EXT[mime];
  if (!ext) return null;
  return { mime, ext, buffer: Buffer.from(match[2], "base64") };
}

/** Salva dataURL como arquivo em uploads/ e devolve a URL publica dele. */
async function toCloudUrl(value: string): Promise<string> {
  if (!value || !value.startsWith("data:")) return value;
  const parsed = parseDataUrl(value);
  if (!parsed || parsed.buffer.byteLength === 0) return value;
  const hash = createHash("sha1")
    .update(parsed.buffer)
    .digest("hex")
    .slice(0, 20);
  const name = `${hash}.${parsed.ext}`;
  await ensureDirs();
  await writeFile(path.join(UPLOADS_DIR, name), parsed.buffer);
  return `${MEDIA_BASE}/${name}`;
}

async function toCloudMedia(media: MediaItem): Promise<MediaItem> {
  if (!media.src) return media;
  return { ...media, src: await toCloudUrl(media.src) };
}

export async function materializeArticleMedia(
  article: Article,
): Promise<Article> {
  const cover = await toCloudUrl(article.cover);
  const blocks: Block[] = [];
  for (const block of article.blocks) {
    if (block.type === "image" || block.type === "video") {
      blocks.push({
        ...block,
        media: await toCloudMedia(block.media),
      });
    } else if (block.type === "gallery") {
      blocks.push({
        ...block,
        items: await Promise.all(block.items.map(toCloudMedia)),
      });
    } else {
      blocks.push(block);
    }
  }
  return { ...article, cover, blocks };
}

export async function readPortalSettings(): Promise<PortalSettings | null> {
  if (_settingsCache && Date.now() - _settingsCache.at < CACHE_TTL_MS) {
    return _settingsCache.data;
  }
  const data = await readJsonFile<{ settings?: PortalSettings }>(
    "portal-settings.json",
  );
  const settings = data?.settings ?? null;
  _settingsCache = { at: Date.now(), data: settings };
  return settings;
}

export async function writePortalSettings(
  settings: PortalSettings,
): Promise<void> {
  await writeJsonFile("portal-settings.json", { settings });
  _settingsCache = { at: Date.now(), data: settings };
}

export async function materializePortalSettings(
  settings: PortalSettings,
): Promise<PortalSettings> {
  const banners = await Promise.all(
    (settings.banners ?? []).map(async (b) => ({
      ...b,
      imageUrl: await toCloudUrl(b.imageUrl),
    })),
  );
  const logoUrl = settings.logoUrl
    ? await toCloudUrl(settings.logoUrl)
    : settings.logoUrl;
  return { ...settings, banners, logoUrl };
}

export async function writePublished(articles: Article[]): Promise<void> {
  await writeJsonFile("published-articles.json", { articles });
  _pubCache = { at: Date.now(), data: articles };
}
