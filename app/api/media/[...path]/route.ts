import { readFile, stat } from "node:fs/promises";
import path from "node:path";

/**
 * Serve as fotos/videos gravados pelo painel em data/uploads/.
 * Ex.: GET /api/media/uploads/1a2b3c....jpg
 *
 * O nome do arquivo e validado com estritura (hash hex + extensao
 * conhecida) para nao haver risco de acessar fora da pasta de uploads.
 */

const UPLOADS_DIR = path.join(
  process.env.PORTAL_DATA_DIR || path.join(process.cwd(), "data"),
  "uploads",
);

const EXT_MIME: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
};

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ path?: string[] }> },
) {
  const { path: parts } = await ctx.params;
  if (!parts || parts.length !== 2 || parts[0] !== "uploads") {
    return new Response("Nao encontrado", { status: 404 });
  }
  const name = path.basename(parts[1]);
  if (!/^[a-f0-9]{20}\.(jpg|jpeg|png|webp|gif|mp4|webm|mov)$/i.test(name)) {
    return new Response("Nao encontrado", { status: 404 });
  }
  const file = path.join(UPLOADS_DIR, name);
  try {
    const st = await stat(file);
    if (!st.isFile()) throw new Error("not a file");
    const buf = await readFile(file);
    const ext = name.split(".").pop()!.toLowerCase();
    return new Response(new Uint8Array(buf), {
      headers: {
        "Content-Type": EXT_MIME[ext] ?? "application/octet-stream",
        "Content-Length": String(st.size),
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  } catch {
    return new Response("Nao encontrado", { status: 404 });
  }
}
