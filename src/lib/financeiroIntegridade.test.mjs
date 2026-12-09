import test from 'node:test';
import assert from 'node:assert/strict';
import { caminhoFinanceiro, operacaoManual, baixasManuais, pendenciasFinanceiras } from './financeiroIntegridade.js';
import { lerTodasPaginas } from '../../supabase/functions/_shared/financeiro-paginacao.mjs';
test('período usa a mesma rota no desenvolvimento e no Pages',()=>{
 for (const base of ['', '/minaslab-painel']) assert.equal(caminhoFinanceiro(base+'/financas/contas-a-receber'),'/financas/contas-a-receber');
});
test('empresa usa capacidade cadastrada, sem depender da razão social',()=>{
 assert.equal(operacaoManual({nome:'M LAB SERVICOS LTDA',usa_omie:false}),true);
 assert.equal(operacaoManual({nome:'M Lab',usa_omie:true}),false);
 assert.equal(operacaoManual(undefined),false);
});
test('histórico pago entra uma vez; baixa e estorno não são recriados',()=>{
 const t={id:1,origem:'MANUAL',valor_pago:120,data_pagamento:'2026-09-10'};
 assert.deepEqual(baixasManuais(t,'valor_pago').map(b=>b.valor),[120]);
 assert.equal(baixasManuais({...t,baixas:[{valor:60,data_pagamento:'2026-09-10'}]},'valor_pago')[0].valor,60);
 assert.equal(baixasManuais({...t,baixas:[{valor:120,estornada:true}]},'valor_pago').length,0);
 assert.equal(baixasManuais({...t,origem:'OMIE'},'valor_pago').length,0);
 assert.equal(baixasManuais({...t,status:'CANCELADO'},'valor_pago').length,0);
 assert.equal(baixasManuais({...t,data_pagamento:null},'valor_pago')[0].data_pagamento,null);
});
test('conferência preserva parcelas e separa empresas',()=>{
 const registros=[{id:1,empresa_id:'a',numero_nf:'10',origem:'MANUAL'}, {id:2,empresa_id:'a',numero_nf:'10',origem:'OMIE'}, {id:3,empresa_id:'a',numero_nf:'10',origem:'OMIE'}, {id:4,empresa_id:'b',numero_nf:'10',origem:'MANUAL'}];
 const copia=JSON.stringify(registros);
 assert.equal(pendenciasFinanceiras(registros).filter(x=>x.motivo.startsWith('Documento')).length,3);
 assert.equal(JSON.stringify(registros),copia);
});
for(const total of [0,500,1000,1323,2450,6810]) test(`consulta completa com ${total} registros`,async()=>{
 const dados=Array.from({length:total},(_,id)=>({id}));
 const r=await lerTodasPaginas(async(a,b)=>({data:dados.slice(a,b+1)}));
 assert.deepEqual(r,dados);
});
test('falha na segunda página não entrega total parcial',async()=>{
 await assert.rejects(lerTodasPaginas(async(a)=>a?{error:{message:'Sem conexão'}}:{data:Array(500).fill({})}),/Sem conexão/);
});

test('lerTodasPaginas em paralelo: ordem mantida, para na página incompleta e não pula registros', async () => {
  const { lerTodasPaginas: ler } = await import('../../supabase/functions/_shared/financeiro-paginacao.mjs');
  const dados = Array.from({ length: 2345 }, (_, i) => ({ id: i }));
  const r = await ler(async (a, b) => ({ data: dados.slice(a, b + 1) }));
  assert.equal(r.length, 2345);
  assert.deepEqual(r.map((x) => x.id), dados.map((x) => x.id));
  const exato = Array.from({ length: 2000 }, (_, i) => ({ id: i }));
  assert.equal((await ler(async (a, b) => ({ data: exato.slice(a, b + 1) }))).length, 2000);
});

test('omieLeve: só os campos que as telas usam', async () => {
  const { omieLeve, listaLeve } = await import('../../supabase/functions/_shared/financeiro-omie-leve.mjs');
  assert.deepEqual(omieLeve({ cOrigem: 'MANR', cObservacoes: 'x', nValorTitulo: 10, info: { a: 1 }, cDesCliente: '' }), { cOrigem: 'MANR', cObservacoes: 'x' });
  assert.equal(omieLeve(null), null);
  assert.deepEqual(listaLeve([{ id: 1, dados_omie: { data_emissao: '01/12/2026', grande: 'y' } }, { id: 2 }]), [{ id: 1, dados_omie: { data_emissao: '01/12/2026' } }, { id: 2 }]);
});

test('lerTodasPaginas em paralelo com construtor reaproveitado (como o supabase-js): cada página com seu intervalo', async () => {
  const { lerTodasPaginas: ler } = await import('../../supabase/functions/_shared/financeiro-paginacao.mjs');
  const dados = Array.from({ length: 1700 }, (_, i) => ({ id: i }));
  const q = { de: 0, ate: 0, range(a, b) { this.de = a; this.ate = b; return this; },
    then(ok) { const { de, ate } = this; return new Promise((r) => setTimeout(() => r({ data: dados.slice(de, ate + 1) }), 5)).then(ok); } };
  const r = await ler((a, b) => q.range(a, b));
  assert.deepEqual(r.map((x) => x.id), dados.map((x) => x.id));
});
