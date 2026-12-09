import test from 'node:test';
import assert from 'node:assert/strict';
import { docNormal, indices, localizar } from '../../supabase/functions/_shared/c6-casamento.mjs';

const pago80 = { id: 'a', numero_nf: '80', cnpj_cpf: '3032238000197', valor_previsto: 289.98, data_vencimento: '2026-08-26', status: 'PAGO' };
const nf64 = { id: 'b', numero_nf: '64', cnpj_cpf: '23160221000122', valor_previsto: 300, data_vencimento: '2026-08-14' };
const nf169 = { id: 'c', numero_nf: '169', cnpj_cpf: '19661409000187', valor_previsto: 175, data_vencimento: '2026-11-25' };
const idx = indices([pago80, nf64, nf169]);

test('documento sem o zero da frente casa (CNPJ e CPF)', () => {
  assert.equal(docNormal('3032238000197'), '03032238000197');
  assert.equal(docNormal('2493625706'), '02493625706');
  assert.equal(localizar({ numero_nf: '80', cnpj_cpf: '03032238000197', valor_emissao: 289.98, data_vencimento: '2026-09-04' }, idx).item, pago80);
});

test('número do documento do C6 diferente da NF: casa por CNPJ + valor + vencimento', () => {
  const r = localizar({ numero_nf: '01M7WYDT3G', cnpj_cpf: '19661409000187', valor_emissao: 175, data_vencimento: '2026-11-25' }, idx);
  assert.equal(r.item, nf169);
});

test('NF que já é de outro cliente: revisar, não criar', () => {
  const r = localizar({ numero_nf: '64', cnpj_cpf: '29897074000154', valor_emissao: 300, data_vencimento: '2026-08-14' }, idx);
  assert.equal(r.conflito, true);
});

test('boleto realmente novo continua sendo criado', () => {
  assert.equal(localizar({ numero_nf: '999', cnpj_cpf: '11111111000111', valor_emissao: 10, data_vencimento: '2026-12-20' }, idx).tipo, 'NOVO');
});
