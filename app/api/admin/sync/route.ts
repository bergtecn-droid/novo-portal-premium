import {
  materializeArticleMedia,
  readPortalSettings,
  readPublished,
  storageActive,
  storageWriteOk,
  writePublished,
} from "@/lib/server-articles";
import { readLockState } from "@/lib/server-lock";
import { adminAuthorized } from "@/lib/server-admin-auth";
import type { Article } from "@/lib/types";

export async function GET() {
  if (!(await adminAuthorized())) {
    return Response.json({ error: "Não autorizado" }, { status: 401 });
  }
  const state = await readLockState();
  return Response.json({
    storage: storageActive(),
    write: await storageWriteOk(),
    lock: {
      locked: state.locked,
      source: state.source,
    },
  });
}

export async function POST(req: Request) {
  if (!(await adminAuthorized())) {
    return Response.json({ error: "Não autorizado" }, { status: 401 });
  }
  const body = (await req.json()) as { article?: Article };
  const article = body.article;
  if (!article || typeof article.slug !== "string") {
    return Response.json({ error: "Matéria inválida" }, { status: 400 });
  }
  if (!storageActive()) {
    return Response.json(
      { error: "Nuvem não configurada: conecte o Storage Blob na Vercel e faça Redeploy." },
      { status: 503 },
    );
  }
  const materialized = await materializeArticleMedia(article);
  const list = await readPublished();
  const idx = list.findIndex((a) => a.id === materialized.id);
  if (idx >= 0) list[idx] = materialized;
  else list.push(materialized);
  try {
    await writePublished(list);
  } catch {
    return Response.json(
      { error: "Falha ao gravar no armazenamento do servidor. Verifique a pasta data/ no servidor (permissao de escrita) e tente de novo." },
      { status: 500 },
    );
  }
  return Response.json({ ok: true, total: list.length });
}

export async function DELETE(req: Request) {
  if (!(await adminAuthorized())) {
    return Response.json({ error: "Não autorizado" }, { status: 401 });
  }
  const body = (await req.json()) as { slug?: string };
  if (!body.slug) {
    return Response.json({ error: "Slug ausente" }, { status: 400 });
  }
  const list = (await readPublished()).filter((a) => a.slug !== body.slug);
  try {
    await writePublished(list);
  } catch {
    return Response.json(
      { error: "Falha ao gravar no armazenamento do servidor. Verifique a pasta data/ no servidor (permissao de escrita) e tente de novo." },
      { status: 500 },
    );
  }
  return Response.json({ ok: true, total: list.length });
}
