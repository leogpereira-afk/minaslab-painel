import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { PUBLISHABLE_KEY, SECRET_KEY, SUPABASE_URL } from "./keys.ts";

// Usuários do CRM (Configurações > Acessos). verify_jwt=false porque o projeto usa as
// chaves novas (publishable/secret); a sessão do usuário é conferida aqui.
// Permissões: o papel dá o padrão; cada pessoa pode ganhar ou perder permissões
// (tabela profile_permissoes) e ter telas escondidas do menu (profiles.telas_ocultas).
const ALLOWED_ORIGINS = ["https://www.minaslab.online", "https://minaslab.online", "https://leogpereira-afk.github.io", "http://localhost:5173", "http://localhost:4173"];
const KNOWN_PERMISSIONS = ["admin.manage", "audit.read", "crm.deactivate", "crm.read", "crm.write", "imports.manage", "operational.import", "operational.read"];

function corsFor(req: Request) {
  const origin = req.headers.get("Origin") ?? "";
  return {
    "Access-Control-Allow-Origin": ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

// Um usuário pode estar em mais de um papel: mostra o de maior acesso.
function rankRole(r: any) {
  const c = String(r?.codigo ?? r?.nome ?? "").toLowerCase();
  if (c.includes("admin")) return 4;
  if (c.includes("dire")) return 3;
  if (c.includes("equipe")) return 2;
  return 1;
}

Deno.serve(async (req: Request) => {
  const corsHeaders = corsFor(req);
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);
  if (!SUPABASE_URL || !SECRET_KEY || !PUBLISHABLE_KEY) return json({ error: "Configuração incompleta." }, 500);

  const authorization = req.headers.get("Authorization") ?? "";
  const token = authorization.replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Sessão ausente." }, 401);

  const admin = createClient(SUPABASE_URL, SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: authData, error: authError } = await admin.auth.getUser(token);
  if (authError || !authData.user) return json({ error: "Sessão inválida." }, 401);

  const userClient = createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false },
  });
  const { data: allowed, error: permissionError } = await userClient.rpc("has_permission", { p_permission: "admin.manage" });
  if (permissionError || !allowed) return json({ error: "Acesso restrito à Direção/Administrador." }, 403);

  const body = await req.json().catch(() => ({}));
  const action = String(body?.action ?? "list");

  async function rolePermissionCodes(roleId: string): Promise<Set<string>> {
    const { data } = await admin.from("role_permissions").select("permissions(codigo)").eq("role_id", roleId);
    return new Set((data ?? []).map((r: any) => String(r.permissions?.codigo ?? "").toLowerCase()).filter(Boolean));
  }

  // Grava permissões e telas da pessoa. `permissoes` é a lista final desejada; guarda só o que difere do papel.
  async function saveAccess(userId: string, roleId: string | null): Promise<string | null> {
    const hasPerms = Array.isArray(body?.permissoes);
    const hasTelas = Array.isArray(body?.telas_ocultas);
    if (hasTelas) {
      const telas = [...new Set((body.telas_ocultas as unknown[]).map(String).filter((t) => t.startsWith("/")))].slice(0, 200);
      const { error } = await admin.from("profiles").update({ telas_ocultas: telas, updated_at: new Date().toISOString() }).eq("id", userId);
      if (error) return error.message;
    }
    if (!hasPerms) return null;
    let currentRole = roleId;
    if (!currentRole) {
      const { data: links } = await admin.from("profile_roles").select("role_id,roles(codigo,nome)").eq("profile_id", userId);
      const best = (links ?? []).sort((a: any, b: any) => rankRole(b.roles) - rankRole(a.roles))[0] as any;
      currentRole = best?.role_id ?? null;
    }
    const base = currentRole ? await rolePermissionCodes(currentRole) : new Set<string>();
    const desired = new Set((body.permissoes as unknown[]).map((p) => String(p).toLowerCase()).filter((p) => KNOWN_PERMISSIONS.includes(p)));
    // Ninguém tira de si mesmo o acesso a esta tela.
    if (userId === authData.user!.id) desired.add("admin.manage");
    const rows = KNOWN_PERMISSIONS
      .filter((p) => desired.has(p) !== base.has(p))
      .map((p) => ({ profile_id: userId, permission_codigo: p, permitido: desired.has(p), updated_at: new Date().toISOString(), updated_by: authData.user!.id }));
    const { error: delError } = await admin.from("profile_permissoes").delete().eq("profile_id", userId);
    if (delError) return delError.message;
    if (rows.length) {
      const { error: insError } = await admin.from("profile_permissoes").insert(rows);
      if (insError) return insError.message;
    }
    return null;
  }

  if (action === "list") {
    const { data: usersData, error: usersError } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    if (usersError) return json({ error: usersError.message }, 400);
    const [{ data: profiles, error: profilesError }, { data: roles, error: rolesError }, { data: links, error: linksError }, { data: ajustes, error: ajustesError }] = await Promise.all([
      admin.from("profiles").select("id,nome,ativo,created_at,updated_at,telas_ocultas"),
      admin.from("roles").select("id,codigo,nome,descricao,ativo").eq("ativo", true).order("nome"),
      admin.from("profile_roles").select("profile_id,role_id"),
      admin.from("profile_permissoes").select("profile_id,permission_codigo,permitido"),
    ]);
    const error = profilesError || rolesError || linksError || ajustesError;
    if (error) return json({ error: error.message }, 400);
    // Só lista quem tem perfil no CRM: o projeto é compartilhado com outros sistemas.
    const profileById = Object.fromEntries((profiles ?? []).map((p: any) => [p.id, p]));
    const roleById = Object.fromEntries((roles ?? []).map((r: any) => [r.id, r]));
    const roleByProfile: Record<string, any> = {};
    for (const l of links ?? []) {
      const r = roleById[(l as any).role_id];
      if (!r) continue;
      const cur = roleByProfile[(l as any).profile_id];
      if (!cur || rankRole(r) > rankRole(cur)) roleByProfile[(l as any).profile_id] = r;
    }
    const ajustesByProfile: Record<string, Record<string, boolean>> = {};
    for (const a of ajustes ?? []) (ajustesByProfile[(a as any).profile_id] ??= {})[(a as any).permission_codigo] = (a as any).permitido;
    const users = usersData.users.filter((u: any) => profileById[u.id] && !u.app_metadata?.conta_sistema).map((u: any) => ({
      id: u.id,
      email: u.email ?? "",
      created_at: u.created_at,
      last_sign_in_at: u.last_sign_in_at ?? null,
      nome: profileById[u.id]?.nome ?? "",
      ativo: profileById[u.id]?.ativo ?? true,
      role: roleByProfile[u.id] ?? null,
      ajustes: ajustesByProfile[u.id] ?? {},
      telas_ocultas: profileById[u.id]?.telas_ocultas ?? [],
    }));
    return json({ users, roles: roles ?? [], current_user_id: authData.user.id });
  }

  if (action === "create") {
    const email = String(body?.email ?? "").trim().toLowerCase();
    const password = String(body?.password ?? "");
    const nome = String(body?.nome ?? "").trim();
    const roleId = String(body?.role_id ?? "").trim();
    if (!email || !email.includes("@")) return json({ error: "Informe um e-mail/login válido." }, 400);
    if (password.length < 8) return json({ error: "A senha inicial deve ter pelo menos 8 caracteres." }, 400);
    if (!nome) return json({ error: "Informe o nome do usuário." }, 400);
    if (!roleId) return json({ error: "Selecione um perfil de acesso." }, 400);
    const { data: role, error: roleError } = await admin.from("roles").select("id").eq("id", roleId).eq("ativo", true).maybeSingle();
    if (roleError || !role) return json({ error: "Perfil de acesso inválido." }, 400);
    const { data: created, error: createError } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { name: nome } });
    if (createError || !created.user) return json({ error: createError?.message ?? "Não foi possível criar o usuário." }, 400);
    const userId = created.user.id;
    const { error: profileError } = await admin.from("profiles").upsert({ id: userId, nome, ativo: true, updated_at: new Date().toISOString() }, { onConflict: "id" });
    if (profileError) {
      await admin.auth.admin.deleteUser(userId).catch(() => undefined);
      return json({ error: profileError.message }, 400);
    }
    const { error: linkError } = await admin.from("profile_roles").insert({ profile_id: userId, role_id: roleId });
    if (linkError) {
      await admin.auth.admin.deleteUser(userId).catch(() => undefined);
      return json({ error: linkError.message }, 400);
    }
    const accessError = await saveAccess(userId, roleId);
    if (accessError) return json({ error: `Conta criada, mas as permissões não foram salvas: ${accessError}` }, 400);
    return json({ success: true, id: userId });
  }

  if (action === "update") {
    const userId = String(body?.id ?? "");
    if (!userId) return json({ error: "Usuário inválido." }, 400);
    const { data: crmProfile } = await admin.from("profiles").select("id").eq("id", userId).maybeSingle();
    if (!crmProfile) return json({ error: "Usuário não pertence ao CRM." }, 404);
    const nome = String(body?.nome ?? "").trim();
    const email = String(body?.email ?? "").trim().toLowerCase();
    const password = String(body?.password ?? "");
    const ativo = Boolean(body?.ativo);
    const roleId = String(body?.role_id ?? "").trim();
    if (!nome) return json({ error: "Informe o nome do usuário." }, 400);
    if (!email || !email.includes("@")) return json({ error: "Informe um e-mail/login válido." }, 400);
    if (password && password.length < 8) return json({ error: "A nova senha deve ter pelo menos 8 caracteres." }, 400);
    if (userId === authData.user.id && !ativo) return json({ error: "Você não pode inativar o próprio acesso." }, 400);
    const authPatch: Record<string, unknown> = { email, user_metadata: { name: nome } };
    if (password) authPatch.password = password;
    const { error: authUpdateError } = await admin.auth.admin.updateUserById(userId, authPatch);
    if (authUpdateError) return json({ error: authUpdateError.message }, 400);
    const { error: profileError } = await admin.from("profiles").upsert({ id: userId, nome, ativo, updated_at: new Date().toISOString() }, { onConflict: "id" });
    if (profileError) return json({ error: profileError.message }, 400);
    let effectiveRole: string | null = null;
    if (roleId && userId !== authData.user.id) {
      const { data: role, error: roleError } = await admin.from("roles").select("id").eq("id", roleId).eq("ativo", true).maybeSingle();
      if (roleError || !role) return json({ error: "Perfil de acesso inválido." }, 400);
      const { error: deleteError } = await admin.from("profile_roles").delete().eq("profile_id", userId);
      if (deleteError) return json({ error: deleteError.message }, 400);
      const { error: linkError } = await admin.from("profile_roles").insert({ profile_id: userId, role_id: roleId });
      if (linkError) return json({ error: linkError.message }, 400);
      effectiveRole = roleId;
    }
    const accessError = await saveAccess(userId, effectiveRole);
    if (accessError) return json({ error: accessError }, 400);
    return json({ success: true });
  }

  return json({ error: "Ação desconhecida." }, 400);
});
