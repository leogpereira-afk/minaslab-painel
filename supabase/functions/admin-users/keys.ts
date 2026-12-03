// Chaves do projeto: aceita as novas (sb_publishable/sb_secret) e cai para as legadas.
function fromJson(name: string): string {
  try { return JSON.parse(Deno.env.get(name) ?? "{}")["default"] ?? ""; } catch { return ""; }
}
export const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
export const SECRET_KEY = Deno.env.get("SB_SECRET_KEY") || fromJson("SUPABASE_SECRET_KEYS") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
export const PUBLISHABLE_KEY = fromJson("SUPABASE_PUBLISHABLE_KEYS") || Deno.env.get("SUPABASE_ANON_KEY") || "";
