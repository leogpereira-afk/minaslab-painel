import { limparNomeCliente } from "../_shared/nome-cliente.mjs";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import * as XLSX from "npm:xlsx@0.18.5";

const U=Deno.env.get("SUPABASE_URL")!,K=Deno.env.get("SB_SECRET_KEY")??Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,T=Deno.env.get("ML_TOKEN")??"",J=Deno.env.get("ML_JWT_SECRET")??"";
const sb=createClient(U,K,{auth:{persistSession:false,autoRefreshToken:false}}),enc=new TextEncoder(),dec=new TextDecoder();
const C={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type, x-token","Access-Control-Allow-Methods":"POST, OPTIONS"};
const out=(d:any,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{...C,"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"}}),txt=(v:any)=>String(v??"").trim(),now=()=>new Date().toISOString();
const key=(v:any)=>txt(v).normalize("NFD").replace(/\p{M}/gu,"").toUpperCase().replace(/[^A-Z0-9]/g,""),doc=(v:any)=>txt(v).replace(/\D/g,"");
const EXC_DOC=new Set(["52657257000114","20044692000187"]),EXC_FAT=new Set(["FA00002/2025","FA00003/2025","FA00006/2025","FA00004/2025"]);
const CABECALHOS=["Id","Status Fatura","Status de Faturamento","Fatura","Forma pagamento","Cliente","CNPJ/CPF","Solicitante","Contrato","Amostra Referência","Ordem de Serviço","Status Ordem serviço","Data do Agendamento","Data de Recepção","Data de Emissão da Nota","Data de Vencimento","Data de Pagamento","Total","Empresa","Obs"];

function modelo(){
 const wb=XLSX.utils.book_new();
 const instrucoes=[["MODELO DE IMPORTAÇÃO — SERVIÇOS GERADOS"],["MinasLab / M Lab — Módulo Financeiro"],[],["COMO USAR"],["1. Preencha os dados na aba Serviços, a partir da linha 2."],["2. Na coluna Empresa informe exatamente MinasLab ou M Lab. Essa informação define a empresa de emissão da OS."],["3. As duas linhas EXEMPLO são ignoradas automaticamente; apague-as antes de importar se desejar."],["4. Não renomeie, não reordene e não exclua colunas. O cabeçalho deve permanecer na linha 1."],["5. Salve em .xlsx e importe em Financeiro > Serviços Gerados."],["6. Em Status de Faturamento use: Aguardando, Pronto para faturar, Faturado, Não faturar ou Cancelado."],["7. Informe Data de Emissão da Nota quando a nota já tiver sido emitida."],["8. Datas inválidas ou 30/11/-0001 são tratadas como sem data."],["9. Em OS já faturadas, a importação só preenche a emissão quando ela estiver vazia."]];
 const exemplos=[CABECALHOS,[1,"Em Aberto","Aguardando","EXEMPLO-001","Boleto bancário, 10 dias","Cliente Exemplo Ltda","00.000.000/0001-00","Sem solicitante","00000001/2026","AM00000001/2026","OS00001/2026","Concluída","01/09/2026","01/09/2026","","11/09/2026","30/11/-0001",150,"MinasLab","Linha de exemplo"],[2,"Pago","Faturado","EXEMPLO-002","Pix ou a vista - 1 dia","Pessoa Exemplo","000.000.000-00","Sem solicitante","00000002/2026","AM00000002/2026","OS00002/2026","Concluída","02/09/2026","02/09/2026","02/09/2026","02/09/2026","02/09/2026",200,"M Lab","Linha de exemplo"]];
 const listas=[["Status Fatura","Status de Faturamento","Status Ordem serviço","Forma pagamento","Empresa"],["Em Aberto","Aguardando","Faturamento","Boleto bancário, 10 dias","MinasLab"],["Pago","Pronto para faturar","Parcelado","Boleto bancário, 30 dias","M Lab"],["Faturamento","Faturado","Concluída","Pix ou a vista - 1 dia",""],["Aguardando fechamento","Não faturar","Laboratorio","Cartão de Credito",""],["Cancelada","Cancelado","Cancelada","Boleto bancário, 2 parcelas",""]];
 const wi=XLSX.utils.aoa_to_sheet(instrucoes),ws=XLSX.utils.aoa_to_sheet(exemplos),wl=XLSX.utils.aoa_to_sheet(listas);
 ws["!cols"]=CABECALHOS.map((x:string)=>({wch:Math.max(12,Math.min(28,x.length+3))}));
 XLSX.utils.book_append_sheet(wb,wi,"Instruções");XLSX.utils.book_append_sheet(wb,ws,"Serviços");XLSX.utils.book_append_sheet(wb,wl,"Listas");
 const bytes=XLSX.write(wb,{type:"array",bookType:"xlsx"});let bin="";const u=new Uint8Array(bytes);for(let i=0;i<u.length;i+=8192)bin+=String.fromCharCode(...u.subarray(i,i+8192));
 return {arquivoNome:"MODELO_Importacao_ServicosGerados.xlsx",mime:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",base64:btoa(bin)};
}
function b64u(s:string){s=s.replace(/-/g,"+").replace(/_/g,"/");while(s.length%4)s+="=";const b=atob(s),o=new Uint8Array(b.length);for(let i=0;i<b.length;i++)o[i]=b.charCodeAt(i);return o}
async function jwt(t:string){if(!J||!t)return null;const p=t.split(".");if(p.length!==3)return null;try{const k=await crypto.subtle.importKey("raw",enc.encode(J),{name:"HMAC",hash:"SHA-256"},false,["verify"]);if(!await crypto.subtle.verify("HMAC",k,b64u(p[2]),enc.encode(`${p[0]}.${p[1]}`)))return null;const x=JSON.parse(dec.decode(b64u(p[1])));if(x.sis!=="minaslab"||(typeof x.exp==="number"&&x.exp<Math.floor(Date.now()/1000)))return null;return x}catch{return null}}
const cab=(v:any)=>txt(v).normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
const get=(r:any,...ks:string[])=>{for(const k of ks){const v=r[cab(k)];if(v!==undefined&&txt(v)!=="")return v}return""};
function dt(v:any){if(v===null||v===undefined||v==="")return null;if(typeof v==="number"){const ms=Math.round((v-25569)*86400000),d=new Date(ms);return Number.isFinite(d.getTime())?`${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,"0")}-${String(d.getUTCDate()).padStart(2,"0")}`:null}const s=txt(v);if(!s||s==="-"||s.includes("30/11/-0001"))return null;let m=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);if(m)return`${m[3]}-${m[2].padStart(2,"0")}-${m[1].padStart(2,"0")}`;m=s.match(/^(\d{4})-(\d{2})-(\d{2})/);return m?s.slice(0,10):null}
function num(v:any){if(typeof v==="number")return Number.isFinite(v)?v:0;let s=txt(v).replace(/R\$/gi,"").replace(/\s/g,"");if(s.includes(","))s=s.replace(/\./g,"").replace(",",".");const n=Number(s);return Number.isFinite(n)?n:0}
function statusGL(v:any){const s=cab(v).toUpperCase();if(s.includes("CANCEL"))return"CANCELADO";if(s==="PAGO")return"PAGO";if(s.includes("FATURAMENTO"))return"FATURAMENTO";return"EM_ABERTO"}
function statusFaturamento(v:any){const s=key(v);if(!s)return null;if(s==="AGUARDANDO")return"AGUARDANDO";if(s==="PRONTOPARAFATURAR"||s==="PRONTOFATURAR")return"PRONTO PARA FATURAR";if(s==="FATURADO"||s==="FRATURADO")return"FATURADO";if(s==="NAOFATURAR")return"NAO FATURAR";if(s==="CANCELADO"||s==="CANCELADA")return"CANCELADO";throw new Error(`Status de Faturamento inválido: ${txt(v)}. Use Aguardando, Pronto para faturar, Faturado, Não faturar ou Cancelado.`)}
function prefKey(cnpj:string,nome:string){return cnpj?`DOC:${cnpj}`:`NOME:${key(nome)}`}
async function emLotes<T>(itens:T[],fn:(item:T)=>Promise<void>,tamanho=40){for(let i=0;i<itens.length;i+=tamanho)await Promise.all(itens.slice(i,i+tamanho).map(fn))}
// Lê em páginas de 500 (abaixo do teto de 1000 linhas do PostgREST), sempre com ordem estável.
async function lerTudo(consultar:(a:number,b:number)=>any,tamanho=500){const todos:any[]=[];for(let pagina=0;pagina<400;pagina++){const a=pagina*tamanho,{data,error}=await consultar(a,a+tamanho-1);if(error)throw error;const lote=data||[];todos.push(...lote);if(lote.length<tamanho)return todos}throw new Error("Consulta muito extensa; importação interrompida.")}
async function listarTodosServicos(){return lerTudo((a,b)=>sb.from("servicos_gerados").select("id,os_numero,empresa_id,faturamento_manual,pagamento_manual,apagado,status_faturamento,status_pagamento,numero_nf,data_emissao,data_vencimento,forma_pagamento").order("id").range(a,b))}
function aplicarAutomaticos(base:any,ex:any,fat:string,pag:string,ref:any){if(!ex?.faturamento_manual){base.status_faturamento=fat;if(ref?.data_emissao)base.data_emissao=ref.data_emissao}if(!ex?.pagamento_manual){base.status_pagamento=pag;if(ref?.paga){base.pagamento_origem="HISTORICO PLANILHA";base.pagamento_referencia=ref.referencia||null;base.pagamento_identificado_em=ref.data_pagamento?`${ref.data_pagamento}T12:00:00-03:00`:null;base.referencia_pagamento=ref.referencia||null}}return base}
// Reimportação não desfaz o trabalho feito no painel: vencimento e forma de pagamento
// já preenchidos ficam; OS em agrupamento mantêm empresa, datas, forma e status do grupo.
function preservarPainel(base:any,ex:any,agrupada:boolean){if(agrupada){for(const c of ["empresa_id","data_vencimento","data_emissao","forma_pagamento"])delete base[c];return {...ex,faturamento_manual:true}}if(ex?.data_vencimento)delete base.data_vencimento;if(txt(ex?.forma_pagamento))delete base.forma_pagamento;return ex}
const estaFaturado=(x:any)=>txt(x?.status_faturamento).toUpperCase()==="FATURADO";
const temNotaFiscal=(x:any)=>txt(x?.numero_nf)!=="";

Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:C});
 if(req.method!=="POST")return out({erro:"Use POST."},405);
 const m=txt(req.headers.get("authorization")).match(/^Bearer\s+(.+)$/i),cr=m?await jwt(m[1]):null,maq=!!T&&req.headers.get("x-token")===T;
 if(!cr&&!maq)return out({erro:"Entre no sistema.",semSessao:true},401);
 if(!maq&&txt(cr?.papel)!=="direcao")return out({erro:"O financeiro é somente da direção.",semPermissao:true},403);
 const usuario=maq?"maquina":txt(cr?.sub)||"direcao";
 try{
  const body=await req.json();
  if(txt(body.action)==="modelo")return out({ok:true,...modelo()});
  const b64=txt(body.base64);if(!b64)throw new Error("Arquivo não informado.");
  const bin=atob(b64),arr=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)arr[i]=bin.charCodeAt(i);
  const wb=XLSX.read(arr,{type:"array",cellDates:false});
  if(wb.SheetNames.some((n:string)=>key(n)==="DADOS"))throw new Error("A planilha histórica não deve ser importada em Serviços Gerados. Use somente o GerenciaLab Dashboard.");
  const nomeServicos=wb.SheetNames.find((n:string)=>key(n)==="SERVICOS");
  if(!nomeServicos)throw new Error("A aba Serviços não foi encontrada. Baixe e use o modelo disponível nesta tela.");
  const ws=wb.Sheets[nomeServicos],raw=XLSX.utils.sheet_to_json(ws,{defval:"",raw:true}) as any[];
  if(!raw.length)throw new Error("Arquivo GerenciaLab sem registros.");
  const rows=raw.map(r=>{const x:any={};for(const[k,v]of Object.entries(r))x[cab(k)]=v;return x});
  if(!Object.keys(rows[0]).some(x=>x.includes("ordem de servico"))||!("fatura" in rows[0])||!("cnpj cpf" in rows[0]))throw new Error("Arquivo não corresponde ao modelo GerenciaLab Dashboard aprovado.");

  const [exist,prefs,refs,{data:empresas,error:e4},itensGrupo]=await Promise.all([
   listarTodosServicos(),
   lerTudo((a,b)=>sb.from("servicos_gerados_empresa_preferencia").select("chave,empresa_id").order("chave").range(a,b)),
   lerTudo((a,b)=>sb.from("servicos_gerados_referencia_historica").select("os_key,emitida,paga,data_emissao,data_pagamento,forma_pagamento,referencia").order("os_key").range(a,b)),
   sb.from("empresas").select("id,nome").limit(100),
   lerTudo((a,b)=>sb.from("servicos_gerados_grupos_itens").select("servico_id").order("servico_id").range(a,b))
  ]);
  const agrupadas=new Set((itensGrupo??[]).map((x:any)=>x.servico_id));
  if(e4)throw e4;
  const porOS=new Map((exist??[]).map((x:any)=>[key(x.os_numero),x])),pm=new Map((prefs??[]).map((x:any)=>[x.chave,x.empresa_id])),rm=new Map((refs??[]).map((x:any)=>[x.os_key,x])),em=new Map((empresas??[]).map((x:any)=>[key(x.nome),x.id]));
  const aliasEmpresa=new Map<string,string>();for(const e of empresas??[]){const k=key(e.nome);if(k.includes("MINASLAB"))aliasEmpresa.set("MINASLAB",e.id);else if(k.includes("MLAB"))aliasEmpresa.set("MLAB",e.id)}
  const unicos=new Map<string,any>();let excluidos=0,semOS=0;
  for(const r of rows){const f=txt(get(r,"fatura")),d=doc(get(r,"cnpj cpf")),os=txt(get(r,"ordem de servico")),ok=key(os);if(key(f).startsWith("EXEMPLO")||EXC_DOC.has(d)||EXC_FAT.has(f)){excluidos++;continue}if(!ok||os==="-"){semOS++;continue}unicos.set(ok,r)}

  let inseridos=0,atualizados=0,semEmpresa=0,reativados=0,conflitosRecuperados=0,preservadosFaturados=0,notasCorrigidas=0,datasEmissaoImportadas=0;
  await emLotes([...unicos.entries()],async([ok,r])=>{
   const f=txt(get(r,"fatura")),d=doc(get(r,"cnpj cpf")),nome=limparNomeCliente(get(r,"cliente"))||"Cliente não informado",ex=porOS.get(ok),ref=rm.get(ok),emissaoPlanilha=dt(get(r,"data de emissao da nota","data de emissao","emissao"));
   if(ex&&estaFaturado(ex)){if(emissaoPlanilha&&!ex.data_emissao){const patchEmissao={data_emissao:emissaoPlanilha,updated_at:now(),updated_by:usuario};const{error}=await sb.from("servicos_gerados").update(patchEmissao).eq("id",ex.id);if(error)throw error;datasEmissaoImportadas++;atualizados++;porOS.set(ok,{...ex,...patchEmissao})}else preservadosFaturados++;return}
   if(ex&&temNotaFiscal(ex)){const patchNota:any={status_faturamento:"FATURADO",updated_at:now(),updated_by:usuario};if(emissaoPlanilha&&!ex.data_emissao){patchNota.data_emissao=emissaoPlanilha;datasEmissaoImportadas++}const{error}=await sb.from("servicos_gerados").update(patchNota).eq("id",ex.id);if(error)throw error;notasCorrigidas++;atualizados++;porOS.set(ok,{...ex,...patchNota});return}
   const empresaTexto=txt(get(r,"empresa")),empresaChave=key(empresaTexto);let empresaPlanilha:string|null=null;
   if(empresaTexto){empresaPlanilha=em.get(empresaChave)||aliasEmpresa.get(empresaChave)||null;if(!empresaPlanilha)throw new Error(`Empresa inválida na OS ${txt(get(r,"ordem de servico"))}: ${empresaTexto}. Use MinasLab ou M Lab.`)}
   const empresa=empresaPlanilha||ex?.empresa_id||pm.get(prefKey(d,nome))||null;if(!empresa)semEmpresa++;
   const sg=statusGL(get(r,"status fatura")),fatPlanilha=statusFaturamento(get(r,"status de faturamento")),venc=dt(get(r,"data de vencimento")),valor=num(get(r,"total excel","total"));let fat="AGUARDANDO",pag="AGUARDANDO";
   if(ref?.paga){fat="FATURADO";pag="PAGO"}else if(ref?.emitida){fat="FATURADO";pag="A RECEBER"}else if(fatPlanilha){fat=fatPlanilha;if(fat==="FATURADO")pag=sg==="PAGO"?"PAGO":"A RECEBER";else if(fat==="CANCELADO")pag="CANCELADO"}else if(sg==="PAGO"){fat="FATURADO";pag="PAGO"}else if(sg==="CANCELADO"){fat="CANCELADO";pag="CANCELADO"}else if(sg==="FATURAMENTO")fat="PRONTO PARA FATURAR";
   const base:any={empresa_id:empresa,os_numero:txt(get(r,"ordem de servico")),codigo_gerencialab:f||null,contrato_proposta:txt(get(r,"contrato"))||null,cliente:nome,cnpj_cpf:d||null,servico:txt(get(r,"amostra referencia"))||null,data_os:dt(get(r,"data de recepcao"))||dt(get(r,"data do agendamento")),valor_original:valor,data_emissao:ex?.data_emissao||ref?.data_emissao||emissaoPlanilha||null,data_vencimento:venc,forma_pagamento:ref?.forma_pagamento||txt(get(r,"forma pagamento"))||null,dados_origem:r,apagado:false,updated_at:now(),updated_by:usuario};
   if(ex){aplicarAutomaticos(base,preservarPainel(base,ex,agrupadas.has(ex.id)),fat,pag,ref);const{error}=await sb.from("servicos_gerados").update(base).eq("id",ex.id);if(error)throw error;if(ex.apagado)reativados++;atualizados++;porOS.set(ok,{...ex,...base})}
   else{const novo:any={...base,valor_faturar:valor,status_faturamento:fat,status_pagamento:pag,pagamento_origem:ref?.paga?"HISTORICO PLANILHA":null,pagamento_referencia:ref?.referencia||null,pagamento_identificado_em:ref?.data_pagamento?`${ref.data_pagamento}T12:00:00-03:00`:null,referencia_pagamento:ref?.referencia||null,created_by:usuario};const{data,error}=await sb.from("servicos_gerados").insert(novo).select("id,os_numero,empresa_id,faturamento_manual,pagamento_manual,apagado,status_faturamento,status_pagamento,numero_nf,data_emissao,data_vencimento,forma_pagamento").single();if(error){if(error.code!=="23505")throw error;const{data:ja,error:buscaErro}=await sb.from("servicos_gerados").select("id,os_numero,empresa_id,faturamento_manual,pagamento_manual,apagado,status_faturamento,status_pagamento,numero_nf,data_emissao,data_vencimento,forma_pagamento").eq("os_numero",base.os_numero).maybeSingle();if(buscaErro||!ja)throw error;conflitosRecuperados++;if(estaFaturado(ja)){preservadosFaturados++;porOS.set(ok,ja);return}if(temNotaFiscal(ja)){const patchNota={status_faturamento:"FATURADO",updated_at:now(),updated_by:usuario};const{error:updateErro}=await sb.from("servicos_gerados").update(patchNota).eq("id",ja.id);if(updateErro)throw updateErro;notasCorrigidas++;atualizados++;porOS.set(ok,{...ja,...patchNota});return}const patch:any={...base};aplicarAutomaticos(patch,preservarPainel(patch,ja,agrupadas.has(ja.id)),fat,pag,ref);const{error:updateErro}=await sb.from("servicos_gerados").update(patch).eq("id",ja.id);if(updateErro)throw updateErro;if(ja.apagado)reativados++;atualizados++;porOS.set(ok,{...ja,...patch})}else{porOS.set(ok,data);inseridos++}}
  },40);
  await sb.from("servicos_gerados_importacoes").insert({arquivo_nome:txt(body.arquivoNome)||"GerenciaLab Dashboard",lidos:rows.length,inseridos,atualizados,excluidos_regra:excluidos,pendentes_empresa:semEmpresa,detalhes:{sem_os:semOS,unicas:unicos.size,lote:40,reativados,conflitos_recuperados:conflitosRecuperados,preservados_faturados:preservadosFaturados,notas_corrigidas:notasCorrigidas,datas_emissao_importadas:datasEmissaoImportadas,modelo_colunas:20,status_faturamento_planilha:true,empresa_planilha:true,regras:{cnpjs:[...EXC_DOC],faturas:[...EXC_FAT],preservar_faturados:true,nota_fiscal_forca_faturado:true}},criado_por:usuario});
  return out({ok:true,lidos:rows.length,unicas:unicos.size,inseridos,atualizados,excluidosRegra:excluidos,semOS,semEmpresa,reativados,conflitosRecuperados,preservadosFaturados,notasCorrigidas,datasEmissaoImportadas});
 }catch(e){console.error(e);return out({erro:e instanceof Error?e.message:JSON.stringify(e)},500)}
});
