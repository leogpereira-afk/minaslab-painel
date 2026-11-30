import test from 'node:test';
import assert from 'node:assert/strict';
import { limparNomeCliente } from '../../supabase/functions/_shared/nome-cliente.mjs';

test('tira o nome da empresa repetido entre parênteses depois do contato (Novo Nordisk - Edson)', () => {
  assert.equal(limparNomeCliente('Novo Nordisk Produção Farmacêutica do Brasil Ltda - Edson (Novo Nordisk Produção Farmacêutica do Brasil Ltda)'), 'Novo Nordisk Produção Farmacêutica do Brasil Ltda - Edson');
  assert.equal(limparNomeCliente('  Novo Nordisk Produção Farmacêutica do Brasil Ltda - Edson  '), 'Novo Nordisk Produção Farmacêutica do Brasil Ltda - Edson');
});
test('compara sem acento, caixa e pontuação; também "Empresa (Empresa)"', () => {
  assert.equal(limparNomeCliente('Novo Nordisk Produção Farmacêutica do Brasil Ltda - Edson (NOVO NORDISK PRODUCAO FARMACEUTICA DO BRASIL LTDA.)'), 'Novo Nordisk Produção Farmacêutica do Brasil Ltda - Edson');
  assert.equal(limparNomeCliente('Condomínio Ipê (Condominio Ipe)'), 'Condomínio Ipê');
});
test('parênteses com outra informação ficam', () => {
  assert.equal(limparNomeCliente('Novo Nordisk - Edson (Qualidade)'), 'Novo Nordisk - Edson (Qualidade)');
  assert.equal(limparNomeCliente('Prefeitura (Secretaria de Saúde)'), 'Prefeitura (Secretaria de Saúde)');
  assert.equal(limparNomeCliente(''), '');
  assert.equal(limparNomeCliente(null), '');
});
