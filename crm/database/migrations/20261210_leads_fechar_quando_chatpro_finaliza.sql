-- Atendimento finalizado no ChatPro vai para ENCERRADO (salvo se o cliente tem proposta em aberto);
-- reaberto no ChatPro volta para "Em atendimento".
create or replace function public.lead_status_por_chatpro()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  if new.deleted_at is not null then return new; end if;
  if new.chatpro_situacao = 'FINALIZADO' and coalesce(old.chatpro_situacao, '') is distinct from 'FINALIZADO'
     and upper(coalesce(new.status, '')) in ('EM ATENDIMENTO', 'NOVO CONTATO')
     and not exists (select 1 from public.propostas p
                      where p.deleted_at is null and p.status in ('RASCUNHO', 'ENVIADA')
                        and new.cliente_convertido_id is not null and p.cliente_id = new.cliente_convertido_id) then
    new.status := 'ENCERRADO';
  elsif new.chatpro_situacao = 'ABERTO' and coalesce(old.chatpro_situacao, '') is distinct from 'ABERTO'
     and upper(coalesce(new.status, '')) = 'ENCERRADO' then
    new.status := 'Em atendimento';
  end if;
  return new;
end $$;
drop trigger if exists trg_lead_status_por_chatpro on public.leads;
create trigger trg_lead_status_por_chatpro before update of chatpro_situacao on public.leads
  for each row execute function public.lead_status_por_chatpro();
