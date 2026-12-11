import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Check, ExternalLink, RefreshCw, SearchCheck, X } from 'lucide-react'
import { Badge, Button, Card, CardBody, Select } from '../../components/ui/DesignSystem'
import { supabase } from '../../services/supabase'
import { useAuth } from '../../hooks/useAuth'

type Opportunity={id:string;numero_controle_pncp:string;numero_compra:string|null;processo:string|null;orgao:string;municipio:string|null;uf:string|null;modalidade:string|null;objeto:string;data_publicacao:string|null;data_abertura_proposta:string|null;data_encerramento_proposta:string|null;valor_estimado:number|null;portal_url:string|null;pncp_url:string;palavras_encontradas:string[];prioridade:'ALTA'|'MEDIA';status:'NOVA'|'APROVADA'|'DESCARTADA';encontrada_em:string}
type Status={ciclo_inicio?:string;ciclo_fim?:string|null;ciclo_novas?:number;ciclo_paginas?:number;ciclo_falhas?:number;ultimo_ok?:string;ultimo_tick?:string;pendentes?:number;forcar?:boolean;responsavel_id?:string;responsavel_nome?:string|null}
type Option={value:string;label:string}

const brl=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'})
const dt=(v?:string|null)=>v?new Date(v).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'}):'—'
const norm=(v:string|null)=>(v||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().trim()
// Região onde a MinasLab já atua com mais força (só para destacar; a busca cobre MG inteira)
const norte=new Set(['montes claros','janauba','januaria','pirapora','bocaiuva','salinas','brasilia de minas','sao francisco','grao mogol','taiobeiras','porteirinha','espinosa','manga','jaiba','coracao de jesus','francisco sa','capitao eneas','pedras de maria da cruz','varzelandia','buritizeiro','juramento','mirabela','engenheiro navarro','sao joao da ponte','luislandia','arinos','unai','paracatu','joao pinheiro','sao romao','urucuia','ubai','icarai de minas','lontra','japonvar','patis','claro dos pocoes','sao joao da lagoa','olhos-d agua','olhos-dagua','itacambira','botumirim','cristalia','riacho dos machados','serranopolis de minas','mato verde','monte azul','mamonas','gameleiras','catuti','nova porteirinha','verdelandia','matias cardoso','itacarambi','montalvania','juvenil','sao joao das missoes','conego marinho','bonito de minas','chapada gaucha','januaria','ibiai','lagoa dos patos','sao joao do pacui','campo azul','ponto chique','santa fe de minas','lassance','varzea da palma','jequitai','claro dos pocoes'])
const modality=(value:string|null)=>{const v=(value||'').toLowerCase();if(v.includes('pregão')&&v.includes('eletr'))return'Pregão eletrônico';if(v.includes('pregão'))return'Pregão presencial';if(v.includes('concorrência')&&v.includes('eletr'))return'Concorrência eletrônica';if(v.includes('concorrência'))return'Concorrência presencial';if(v.includes('dispensa')&&v.includes('eletr'))return'Dispensa eletrônica';if(v.includes('dispensa'))return'Dispensa de licitação';if(v.includes('inexigibilidade'))return'Inexigibilidade';if(v.includes('credenciamento'))return'Credenciamento';if(v.includes('concurso'))return'Concurso';if(v.includes('leilão'))return'Leilão';if(v.includes('diálogo'))return'Diálogo competitivo';return'Outra'}

export function PncpOpportunities({onConverted,profiles}:{onConverted:()=>Promise<void>;profiles:Option[]}){
 const{hasPermission,session}=useAuth(),canWrite=hasPermission('crm.write')
 const[rows,setRows]=useState<Opportunity[]>([]),[loading,setLoading]=useState(true),[message,setMessage]=useState(''),[status,setStatus]=useState<Status>({}),[filtro,setFiltro]=useState<'abertas'|'norte'|'alta'>('abertas'),[expiradas,setExpiradas]=useState(0)
 const load=useCallback(async()=>{
  setLoading(true)
  const agora=new Date().toISOString()
  const[o,e,s]=await Promise.all([
   supabase.from('licitacao_oportunidades').select('*').eq('status','NOVA').or(`data_encerramento_proposta.is.null,data_encerramento_proposta.gt.${agora}`).order('data_encerramento_proposta',{ascending:true,nullsFirst:false}).limit(1000),
   supabase.from('licitacao_oportunidades').select('id',{count:'exact',head:true}).eq('status','NOVA').lt('data_encerramento_proposta',agora).gt('data_encerramento_proposta',new Date(Date.now()-30*864e5).toISOString()),
   supabase.rpc('pncp_captura_status')])
  if(o.error)setMessage(o.error.message);else setRows((o.data??[]) as Opportunity[])
  setExpiradas(e.count??0)
  if(!s.error&&s.data)setStatus(s.data as Status)
  setLoading(false)
 },[])
 useEffect(()=>{void load()},[load])
 useEffect(()=>{if(!(status.pendentes||status.forcar))return;const t=setInterval(()=>{void supabase.rpc('pncp_captura_status').then(({data})=>{if(data)setStatus(data as Status)})},20000);return()=>clearInterval(t)},[status.pendentes,status.forcar])

 const lista=useMemo(()=>rows.filter(o=>filtro==='abertas'||(filtro==='norte'?norte.has(norm(o.municipio)):o.prioridade==='ALTA')),[rows,filtro])
 const capturaParada=!status.ultimo_ok||Date.now()-new Date(status.ultimo_ok).getTime()>12*3600e3
 const emAndamento=Boolean(status.pendentes)||Boolean(status.forcar)

 async function buscarAgora(){setMessage('');const{data,error}=await supabase.rpc('pncp_captura_iniciar');if(error){setMessage(error.message);return}setStatus(data as Status);setMessage('Nova varredura agendada. Ela começa no próximo minuto e percorre todas as contratações abertas de MG (cerca de 40 minutos). As compatíveis aparecem aqui conforme chegam.')}
 async function definirResponsavel(id:string){if(!id)return;const{data,error}=await supabase.rpc('pncp_definir_responsavel',{p_profile_id:id});if(error)setMessage(error.message);else setStatus(data as Status)}
 async function discard(id:string){const{error}=await supabase.from('licitacao_oportunidades').update({status:'DESCARTADA',revisada_em:new Date().toISOString(),revisada_por:session?.user.id??null}).eq('id',id);if(error)setMessage(error.message);else setRows(r=>r.filter(x=>x.id!==id))}
 async function convert(o:Opportunity){const{data,error}=await supabase.from('licitacoes').insert({empresa:'MINASLAB',numero:o.numero_compra||o.processo||o.numero_controle_pncp,orgao:o.orgao,modalidade:modality(o.modalidade),objeto:o.objeto,portal_url:o.portal_url||o.pncp_url,municipio:o.municipio,uf:o.uf,status:'ANALISE',data_publicacao:o.data_publicacao?.slice(0,10)||null,data_sessao:o.data_encerramento_proposta,valor_estimado:o.valor_estimado,responsavel_id:status.responsavel_id||session?.user.id||null,created_by:session?.user.id??null,updated_by:session?.user.id??null}).select('id').single();if(error){setMessage(error.code==='23505'?'Essa oportunidade já foi cadastrada como licitação.':error.message);return}const review=await supabase.from('licitacao_oportunidades').update({status:'APROVADA',licitacao_id:data.id,revisada_em:new Date().toISOString(),revisada_por:session?.user.id??null}).eq('id',o.id);if(review.error){await supabase.from('licitacoes').delete().eq('id',data.id);setMessage(review.error.message);return}setRows(r=>r.filter(x=>x.id!==o.id));await onConverted()}

 const dias=(v:string|null)=>v?Math.ceil((new Date(v).getTime()-Date.now())/864e5):null
 return <Card><CardBody>
  <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
   <div><div className="flex items-center gap-2 font-bold text-slate-900"><SearchCheck className="h-5 w-5 text-teal-700"/>Oportunidades encontradas no PNCP</div>
    <p className="mt-1 max-w-2xl text-sm text-slate-500">Varredura automática de <b>todas</b> as contratações de Minas Gerais com propostas abertas (dispensa, pregão, concorrência, credenciamento…), a cada 3 horas, filtrando o escopo da MinasLab: água, efluentes, coletas, análises e monitoramento ambiental. Toda oportunidade nova precisa ser triada: criar licitação ou descartar.</p></div>
   {canWrite?<Button variant="secondary" disabled={emAndamento} onClick={()=>void buscarAgora()}><RefreshCw className={`h-4 w-4 ${emAndamento?'animate-spin':''}`}/>{emAndamento?'Varredura em andamento':'Buscar agora'}</Button>:null}
  </div>

  <div className="mt-4 grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
   <div><div className="text-xs text-slate-500">Última varredura completa</div><b>{status.ciclo_fim?dt(status.ciclo_fim):emAndamento?'em andamento':'—'}</b>{status.ciclo_paginas!=null&&<div className="text-xs text-slate-500">{status.ciclo_paginas} páginas lidas{status.ciclo_falhas?` · ${status.ciclo_falhas} com falha`:''}</div>}</div>
   <div><div className="text-xs text-slate-500">Última resposta do PNCP</div><b className={capturaParada?'text-red-700':''}>{dt(status.ultimo_ok)}</b>{emAndamento&&<div className="text-xs text-slate-500">{status.pendentes??0} página(s) na fila</div>}</div>
   <div><div className="text-xs text-slate-500">Aguardando triagem</div><b>{rows.length}</b>{expiradas>0&&<div className="text-xs text-red-700">{expiradas} encerraram sem triagem (30 dias)</div>}</div>
   <label><span className="text-xs text-slate-500">Responsável pela triagem (recebe as tarefas)</span><Select aria-label="Responsável pela triagem" disabled={!canWrite} value={status.responsavel_id??''} onChange={e=>void definirResponsavel(e.target.value)}><option value="">{status.responsavel_nome||'Definir responsável'}</option>{profiles.map(p=><option key={p.value} value={p.value}>{p.label}</option>)}</Select></label>
  </div>
  {capturaParada&&!emAndamento&&<div role="alert" className="mt-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0"/>O PNCP não responde há mais de 12 horas. Enquanto isso, consulte manualmente o pncp.gov.br e as fontes da aba Consultas. Uma tarefa de alerta é criada automaticamente.</div>}
  {!status.responsavel_id&&canWrite&&<div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">Defina quem faz a triagem: essa pessoa recebe, todo dia às 7h40, a tarefa com as oportunidades pendentes, os avisos de sessões próximas e de resultado não registrado.</div>}
  {message?<div role="status" className="mt-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">{message}</div>:null}

  <div className="mt-4 flex flex-wrap gap-2 text-sm">{([['abertas',`Todas (${rows.length})`],['alta',`Escopo principal (${rows.filter(o=>o.prioridade==='ALTA').length})`],['norte',`Norte/Noroeste de MG (${rows.filter(o=>norte.has(norm(o.municipio))).length})`]] as const).map(([k,l])=><button key={k} type="button" onClick={()=>setFiltro(k)} className={`rounded-full px-3 py-1 font-semibold ${filtro===k?'bg-teal-700 text-white':'border border-slate-200 bg-white text-slate-600'}`}>{l}</button>)}</div>

  <div className="mt-4 space-y-3">{loading?<div className="p-5 text-center text-sm text-slate-500">Carregando oportunidades...</div>:lista.length===0?<div className="rounded-xl border border-dashed border-slate-300 p-5 text-center text-sm text-slate-500">Nenhuma oportunidade aguardando triagem.</div>:lista.map(o=>{const d=dias(o.data_encerramento_proposta);return <article key={o.id} className={`rounded-xl border p-4 ${d!=null&&d<=3?'border-red-200 bg-red-50/40':'border-slate-200'}`}>
   <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0 flex-1">
    <div className="flex flex-wrap items-center gap-2"><Badge variant={o.prioridade==='ALTA'?'danger':'warning'}>{o.prioridade==='ALTA'?'Escopo principal':'Laboratório'}</Badge>{norte.has(norm(o.municipio))&&<Badge variant="info">Norte de MG</Badge>}{d!=null&&d<=3&&<Badge variant="danger">{d<=0?'Encerra hoje':`Encerra em ${d} dia${d>1?'s':''}`}</Badge>}<b>{o.orgao}</b><span className="text-xs text-slate-500">{o.municipio}/{o.uf}</span></div>
    <p className="mt-2 text-sm leading-relaxed text-slate-700">{o.objeto}</p>
    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500"><span>{o.modalidade||'Modalidade não informada'}</span><span>Propostas até: <b>{o.data_encerramento_proposta?dt(o.data_encerramento_proposta):'não informado'}</b></span><span>{o.valor_estimado==null?'Valor não informado':brl.format(o.valor_estimado)}</span><span>Encontrada em {dt(o.encontrada_em)}</span></div>
    {o.palavras_encontradas?.length?<div className="mt-2 text-xs text-teal-700">Correspondências: {o.palavras_encontradas.join(', ')}</div>:null}
   </div><div className="flex flex-col items-end gap-1 text-sm"><a href={o.pncp_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-teal-700"><ExternalLink className="h-4 w-4"/>Edital no PNCP</a>{o.portal_url&&<a href={o.portal_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-teal-700"><ExternalLink className="h-3 w-3"/>Portal de disputa</a>}</div></div>
   {canWrite?<div className="mt-4 flex justify-end gap-2"><Button variant="secondary" onClick={()=>void discard(o.id)}><X className="h-4 w-4"/>Descartar</Button><Button onClick={()=>void convert(o)}><Check className="h-4 w-4"/>Criar licitação</Button></div>:null}
  </article>})}</div>
 </CardBody></Card>
}
