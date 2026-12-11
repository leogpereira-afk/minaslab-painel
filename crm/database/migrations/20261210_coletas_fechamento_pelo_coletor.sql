-- Fechamento da coleta pelo coletor (celular): quando, quem, fotos e motivo se não realizada.
alter table public.coletas
  add column if not exists concluida_em timestamptz,
  add column if not exists concluida_por uuid references public.profiles(id) on delete set null,
  add column if not exists fotos text[] not null default '{}',
  add column if not exists motivo_nao_realizada text;

-- Fotos da coleta (privadas; vê quem lê o CRM, envia quem edita)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('coletas-fotos', 'coletas-fotos', false, 10485760, array['image/jpeg','image/png','image/webp','image/heic'])
on conflict (id) do nothing;
drop policy if exists coletas_fotos_ler on storage.objects;
drop policy if exists coletas_fotos_enviar on storage.objects;
create policy coletas_fotos_ler on storage.objects for select to authenticated
  using (bucket_id = 'coletas-fotos' and public.has_permission('crm.read'));
create policy coletas_fotos_enviar on storage.objects for insert to authenticated
  with check (bucket_id = 'coletas-fotos' and public.has_permission('crm.write'));

-- Ao fechar a coleta: agendamento acompanha e a recorrência anda sem esperar a OS do GerenciaLab
create or replace function public.coleta_fechamento()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_data date; v_rec record;
begin
  if new.deleted_at is not null or new.status is not distinct from old.status then return new; end if;

  if new.status = 'COLETADA' then
    update public.agendamentos set status = 'REALIZADO', updated_at = now()
     where id = new.agendamento_id and status = 'AGENDADO';
    if new.recorrencia_id is not null then
      v_data := timezone('America/Sao_Paulo', coalesce(new.concluida_em, new.ocorrida_em, now()))::date;
      select * into v_rec from public.recorrencias_clientes where id = new.recorrencia_id;
      if found and v_data >= coalesce(v_rec.ultima_execucao, date '1900-01-01') then
        update public.recorrencias_clientes r
           set ultima_execucao = v_data,
               proxima_previsao = coalesce(public.recorrencia_proxima_data(v_data, upper(r.periodicidade)), r.proxima_previsao),
               proximo_contato_em = coalesce(public.recorrencia_proxima_data(v_data, upper(r.periodicidade)) - r.antecedencia_dias, r.proximo_contato_em),
               previsao_manual = false,
               status = case when r.status = 'PAUSADO' then r.status else 'A CONTATAR' end,
               agendamento_id = case when r.agendamento_id = new.agendamento_id then null else r.agendamento_id end,
               updated_at = now()
         where r.id = new.recorrencia_id;
        insert into public.recorrencias_historico (recorrencia_id, tipo, descricao, usuario_id)
        values (new.recorrencia_id, 'COLETA', 'Coleta realizada em ' || to_char(v_data, 'DD/MM/YYYY') || '.', new.concluida_por);
      end if;
    end if;
  elsif new.status = 'CANCELADA' then
    update public.agendamentos set status = 'CANCELADO', updated_at = now()
     where id = new.agendamento_id and status = 'AGENDADO';
    if new.recorrencia_id is not null then
      update public.recorrencias_clientes r
         set status = case when r.status = 'PAUSADO' then r.status else 'A CONTATAR' end, agendamento_id = null, updated_at = now()
       where r.id = new.recorrencia_id and r.agendamento_id = new.agendamento_id;
      insert into public.recorrencias_historico (recorrencia_id, tipo, descricao, usuario_id)
      values (new.recorrencia_id, 'COLETA', 'Coleta não realizada' || coalesce(': ' || nullif(new.motivo_nao_realizada, ''), '') || '. Precisa reagendar.', new.concluida_por);
    end if;
  end if;
  return new;
end $$;

drop trigger if exists trg_coleta_fechamento on public.coletas;
create trigger trg_coleta_fechamento after update of status on public.coletas
  for each row execute function public.coleta_fechamento();
