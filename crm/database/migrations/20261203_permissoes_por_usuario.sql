-- Permissões por pessoa no CRM: o papel dá o padrão e cada usuário pode ganhar ou perder permissões.
create table if not exists public.profile_permissoes (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  permission_codigo text not null,
  permitido boolean not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null,
  primary key (profile_id, permission_codigo)
);
alter table public.profile_permissoes enable row level security;
create policy profile_permissoes_admin on public.profile_permissoes for all to authenticated
  using (public.has_permission('admin.manage')) with check (public.has_permission('admin.manage'));
create policy profile_permissoes_proprio on public.profile_permissoes for select to authenticated
  using (profile_id = (select auth.uid()));

-- Telas escondidas do menu para a pessoa (caminhos do CRM, ex.: '/licitacoes').
alter table public.profiles add column if not exists telas_ocultas text[] not null default '{}';

create or replace function public.get_my_permissions()
returns text[] language sql stable security definer set search_path to 'pg_catalog', 'public' as $$
  with papel as (
    select distinct lower(p.codigo) c
      from public.profile_roles pr
      join public.roles r on r.id = pr.role_id and r.ativo
      join public.role_permissions rp on rp.role_id = r.id
      join public.permissions p on p.id = rp.permission_id
     where pr.profile_id = auth.uid()),
  ajuste as (select lower(permission_codigo) c, permitido from public.profile_permissoes where profile_id = auth.uid())
  select coalesce(array_agg(c order by c), '{}'::text[]) from (
    select c from papel where c not in (select c from ajuste where not permitido)
    union
    select c from ajuste where permitido) x
  where exists (select 1 from public.profiles pf where pf.id = auth.uid() and pf.ativo);
$$;

create or replace function public.has_permission(p_permission text)
returns boolean language sql stable security definer set search_path to 'pg_catalog', 'public' as $$
  select exists (select 1 from public.profiles pf where pf.id = auth.uid() and pf.ativo)
     and coalesce(
       (select pp.permitido from public.profile_permissoes pp
         where pp.profile_id = auth.uid() and lower(pp.permission_codigo) = lower(p_permission)),
       exists (
         select 1
           from public.profile_roles pr
           join public.roles r on r.id = pr.role_id and r.ativo
           join public.role_permissions rp on rp.role_id = r.id
           join public.permissions p on p.id = rp.permission_id
          where pr.profile_id = auth.uid() and lower(p.codigo) = lower(p_permission)));
$$;
