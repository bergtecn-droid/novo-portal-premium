import { cookies } from "next/headers";
import { readJsonFile, writeJsonFile } from "./server-articles";
import {
  ADMIN_COOKIE,
  adminPassword,
  adminToken,
  hashAdminPassword,
} from "./auth";

/**
 * Senha do administrador definida pelo proprio painel.
 *
 * - Padrao: env ADMIN_PASSWORD ou "nova-admin-2025" (lib/auth.ts).
 * - Custom: hash salvo em arquivo no servidor (data/admin-auth.json)
 *   quando o admin troca a senha pela secao 🔑 do painel.
 */

const FILE_NAME = "admin-auth.json";

export async function readCustomAdminHash(): Promise<string | null> {
  const data = await readJsonFile<{ passwordHash?: string }>(FILE_NAME);
  return typeof data?.passwordHash === "string" ? data.passwordHash : null;
}

export async function writeCustomAdminHash(hash: string): Promise<void> {
  await writeJsonFile(FILE_NAME, { passwordHash: hash });
}

/** A senha confere com a padrao (env) OU com a trocada no painel? */
export async function verifyAdminPassword(password: string): Promise<boolean> {
  if (password) {
    const custom = await readCustomAdminHash();
    if (custom && (await hashAdminPassword(password)) === custom) return true;
  }
  return password === adminPassword();
}

/** Cookie de admin valido (senha padrao ou trocada no painel)? */
export async function adminAuthorized(): Promise<boolean> {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!token) return false;
  if (token === (await adminToken())) return true;
  const custom = await readCustomAdminHash();
  return Boolean(custom && token === custom);
}
