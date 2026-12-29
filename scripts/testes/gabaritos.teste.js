// Gabarito conferido antes de aparecer. A IA aqui é de mentira: o teste é da regra
// (o que passa, o que sai, o que acontece quando ela falha), não da qualidade dela.
const assert = require('assert');
const { banco, chamar, teste, fim, novoAluno, cliente } = require('./_apoio');
const L = require('../../api/_lib');
let ia = async () => { throw new Error('sem IA'); };
const pedidos = [];
L.chamarGemini = async (sis, pedido, ...r) => { pedidos.push({ sis, pedido }); return JSON.stringify(await ia(sis, pedido, ...r)); };
const Q = require('../../api/_questoes');
const { anexoDasLeis } = require('../../api/_artigos');

const CERTA = { enunciado: 'A coleta dos vestígios deverá ser realizada preferencialmente por perito oficial.', gabarito: true, comentario: 'Art. 158-C do CPP.' };
const TROCADA = { enunciado: 'A coleta dos vestígios deverá ser realizada exclusivamente por perito oficial.', gabarito: true, comentario: 'Art. 158-C do CPP.' };
const INVENTADA = { enunciado: 'O lacre rompido deverá ser descartado.', gabarito: false, comentario: 'Art. 158-D do CPP.' };
const ME = { enunciado: 'Qual etapa vem logo depois do isolamento na cadeia de custódia?', alternativas: ['coleta', 'fixação', 'transporte', 'descarte', 'recebimento'], correta: 1, comentario: 'Art. 158-B.' };
const CTX = 'Disciplina: Processo Penal\nTópico: Cadeia de custódia\n';
const ehLei = sis => /última checagem de gabaritos/.test(sis);
const itens = l => ({ itens: l.map(([n, veredito, trecho]) => ({ n, veredito, trecho })) });
const LEI = itens([[1, 'confirmado', 'A coleta dos vestígios deverá ser realizada preferencialmente por perito oficial'], [2, 'errado', ''], [3, 'confirmado', 'o lacre rompido deverá ser jogado fora pelo perito'], [4, 'confirmado', 'II - isolamento: ato de evitar que se altere o estado das coisas']]);
const CEGA = { questoes: [{ n: 1, resposta: 'certo' }, { n: 2, resposta: 'certo' }, { n: 3, resposta: 'errado' }, { n: 4, resposta: '1' }], afirmacoes: [], aula: [] };
const responder = (cega, lei) => { ia = async sis => ehLei(sis) ? lei : /AFIRMAÇÕES/.test(sis) ? cega : /revisor de aulas/.test(sis) ? { trechos: [] } : { itens: cega.questoes }; };
const pacote = extra => Object.assign({ resumo: ('Aula de cadeia de custódia com frases completas. '.repeat(8) + '\n').repeat(4).trim(), questoes: [CERTA, TROCADA, INVENTADA], questoes_me: [ME], flashcards: [] }, extra);

async function cenario(p) {
  const token = await novoAluno();
  const s = await chamar('edital', { token, corpo: { etapa: 'salvar', titulo: 'PC ' + Math.random(), cargo: 'Perito', disciplinas: [{ nome: 'Processo Penal', topicos: [{ nome: 'Cadeia de custódia ' + Math.random(), horas: 1.5 }] }] } });
  await chamar('cronograma', { token, corpo: { gerar: true, horas_dia: 2, dias_semana: 7 } });
  const t = banco.prepare('SELECT t.id FROM topicos t JOIN disciplinas d ON d.id = t.disciplina_id WHERE d.edital_id = ?').get(s.d.edital_id).id;
  banco.prepare('INSERT INTO conteudos (topico_id, json, criado_em) VALUES (?,?,?)').run(t, JSON.stringify(p), new Date().toISOString());
  return { token, t, abrir: x => chamar('conteudo', { token, url: `/api/conteudo?topico_id=${t}${x || ''}` }), guardado: () => JSON.parse(banco.prepare('SELECT json FROM conteudos WHERE topico_id = ?').get(t).json) };
}

(async () => {
  await teste('o texto dos arts. 158-A a 158-F vai inteiro para a conferência, sem ninguém citar', () => {
    const { anexo } = anexoDasLeis({}, CTX);
    for (const x of ['158 a considera se cadeia de custodia', 'x descarte', 'quando pertinente mediante autorizacao judicial', '158 c a coleta', '158 d o recipiente', '158 e todos os institutos', '158 f apos a realizacao'])
      assert.ok(anexo.includes(x), x);
  });
  await teste('gabarito errado, sem trecho da lei ou em dúvida não passa', async () => {
    responder(CEGA, LEI);
    const c = await cenario(pacote());
    const antes = await c.abrir();
    assert.equal(antes.s, 200); assert.equal(antes.d.questoes.length + antes.d.questoes_me.length, 0); assert.ok(antes.d.questoes_em_conferencia);
    const r = await c.abrir('&conferir=1');
    assert.deepEqual(r.d.questoes.map(q => q.enunciado), [CERTA.enunciado]); assert.equal(r.d.questoes_me.length, 1);
    assert.ok(/<leis_oficiais>/.test(pedidos.filter(p => ehLei(p.sis)).pop().pedido));
    assert.equal((await c.abrir()).d.questoes.length, 1);
  });
  await teste('às cegas não bateu: sai, mesmo confirmada pela outra', async () => {
    responder(Object.assign({}, CEGA, { questoes: [{ n: 1, resposta: 'errado' }] }), LEI);
    const r = await (await cenario(pacote())).abrir('&conferir=1');
    assert.equal(r.d.questoes.length + r.d.questoes_me.length, 0);
  });
  await teste('IA fora do ar: nenhuma questão aparece e nada é marcado como conferido', async () => {
    ia = async () => { throw new Error('503 overloaded'); };
    const c = await cenario(pacote());
    assert.notEqual((await c.abrir('&conferir=1')).s, 200);
    assert.equal((await c.abrir()).d.questoes.length, 0); assert.ok(!c.guardado().conferido_em); assert.equal(c.guardado().questoes.length, 3);
    const l = await Q.conferirQuestoes({ ce: [CERTA], me: [] }); assert.equal(l.ce.length, 0);
  });
  await teste('assunto antigo que envolve lei: refaz a checagem uma vez; a reprovada sai de todo lugar', async () => {
    responder(CEGA, LEI);
    const c = await cenario(pacote({ conferido_em: '2026-12-01T00:00:00Z' }));
    assert.equal((await c.abrir()).d.questoes.length, 0);
    await chamar('revisao', { token: c.token, corpo: { erro: { topico_id: c.t, parte: 1, partes: 1, questao: TROCADA } } });
    const r = await c.abrir('&conferir=1');
    assert.deepEqual(r.d.questoes.map(q => q.enunciado), [CERTA.enunciado]); assert.ok(r.d.conferido_em);
    assert.equal((await chamar('revisao', { token: c.token, url: '/api/revisao?caderno=1' })).d.erros.length, 0);
    const n = pedidos.length; await c.abrir('&conferir=1'); assert.equal(pedidos.length, n, 'gastou IA de novo');
    // a gestora pode restaurar
    banco.prepare('UPDATE questoes_denunciadas SET restaurada = 1').run();
    assert.equal((await c.abrir()).d.questoes.length, 3);
    banco.prepare('DELETE FROM questoes_denunciadas').run();
  });
  await teste('simulado e revisão só usam questão conferida; a fila do agendamento libera', async () => {
    responder(CEGA, LEI);
    const c = await cenario(pacote({ conferido_em: '2026-12-01T00:00:00Z' }));
    assert.equal((await chamar('simulado', { token: c.token, url: '/api/simulado?info=1' })).d.disponiveis, 0);
    const cr = (await chamar('cronograma', { token: c.token })).d.itens[0];
    await chamar('cronograma', { token: c.token, corpo: { concluir: cr.id || cr.cron_id, nota: 1 } });
    banco.prepare("UPDATE revisoes SET proxima = '2026-01-01'").run();
    assert.equal((await chamar('revisao', { token: c.token })).d.questoes.length, 0);
    assert.equal((await chamar('conteudo', { url: '/api/conteudo?reconferir=1' })).s, 403);
    const f = await Q.reconferirFila(cliente, 6); assert.equal(f.falhas, 0); assert.ok(f.vistos >= 1);
    assert.equal((await chamar('simulado', { token: c.token, url: '/api/simulado?info=1' })).d.disponiveis, 2);
    assert.ok((await chamar('revisao', { token: c.token })).d.questoes.length > 0);
    assert.equal((await Q.reconferirFila(cliente, 6)).vistos, 0);
  });
  await teste('questão que não envolve lei não gasta a segunda checagem', async () => {
    responder({ questoes: [{ n: 1, resposta: 'certo' }], afirmacoes: [], aula: [] }, LEI);
    const n = pedidos.filter(p => ehLei(p.sis)).length;
    const r = await Q.conferirLote({ ce: [{ enunciado: 'Todo número par é divisível por dois.', gabarito: true, comentario: 'Definição.' }], me: [], contexto: 'Disciplina: Matemática\nTópico: Divisibilidade\n' });
    assert.equal(r.ce.length, 1); assert.equal(pedidos.filter(p => ehLei(p.sis)).length, n);
  });
  await teste('"gerar mais": lote passa pelas duas checagens; cartão reprovado sai', async () => {
    responder(CEGA, LEI);
    const c = await cenario(pacote({ conferido_em: 'x', gabarito_v: 2, questoes: [], questoes_me: [] }));
    const base = ia; ia = async (sis, p) => /Você produz material/.test(sis)
      ? { itens: /flashcards/.test(sis) ? [{ frente: 'Quem coleta?', verso: 'Só o delegado' }, { frente: 'O que é vestígio?', verso: 'Objeto ou material bruto' }] : [CERTA, TROCADA, INVENTADA] }
      : /AFIRMAÇÕES/.test(sis) ? { questoes: [], afirmacoes: [{ id: 'F0', veredito: 'errado' }], aula: [] } : base(sis, p);
    const r = await chamar('mais', { token: c.token, corpo: { topico_id: c.t, tipo: 'questoes' } });
    assert.equal(r.s, 200, JSON.stringify(r.d)); assert.ok(r.d.novos.every(q => q.enunciado === CERTA.enunciado));
    const f = await chamar('mais', { token: c.token, corpo: { topico_id: c.t, tipo: 'flashcards' } });
    assert.deepEqual(f.d.novos.map(x => x.frente), ['O que é vestígio?']);
  });

  // ---------- cadastro ----------
  const cad = x => chamar('auth', { corpo: Object.assign({ acao: 'cadastro', nome: 'Ana', senha: 'segredo1' }, x) });
  await teste('WhatsApp opcional; se vier, é conferido', async () => {
    assert.equal((await cad({ email: 'a1@exemplo.test' })).s, 200);
    assert.equal(banco.prepare("SELECT telefone FROM alunos WHERE email = 'a1@exemplo.test'").get().telefone, null);
    assert.equal((await cad({ email: 'a2@exemplo.test', telefone: '' })).s, 200);
    assert.equal((await cad({ email: 'a3@exemplo.test', telefone: '9999' })).s, 400);
    assert.equal((await cad({ email: 'a4@exemplo.test', telefone: '(92) 90000-0000' })).s, 200);
    assert.equal(banco.prepare("SELECT telefone FROM alunos WHERE email = 'a4@exemplo.test'").get().telefone, '5592900000000');
  });
  await teste('conta que já existe: mensagem clara; duplo clique entra na mesma conta', async () => {
    const d = await cad({ email: 'a1@exemplo.test' }); assert.equal(d.s, 200); assert.equal(d.d.novo, false);
    const outra = await cad({ email: 'a1@exemplo.test', senha: 'diferente9' });
    assert.equal(outra.s, 409); assert.ok(outra.d.ja_tem_conta);
    banco.prepare("UPDATE alunos SET criado_em = '2026-01-01T00:00:00Z' WHERE email = 'a1@exemplo.test'").run();
    assert.equal((await cad({ email: 'a1@exemplo.test' })).s, 409);
  });
  await teste('assunto em 2 partes: a parte 2 e o "gerar mais" dela não repetem a questão da parte 1', async () => {
    responder(CEGA, LEI);
    const c = await cenario(pacote()), OUTRA = { enunciado: 'Todo vestígio recebe um número de identificação.', gabarito: true, comentario: 'c' };
    const por = (k, json) => banco.prepare('INSERT INTO conteudos (topico_id, json, criado_em) VALUES (?,?,?)').run(k, json, '2026-12-20');
    const p = q => JSON.stringify(pacote({ conferido_em: 'x', gabarito_v: 2, questoes: q, questoes_me: [] }));
    por(c.t + ':1/2', p([CERTA])); por(c.t + ':1/2::pratica', '{estragado'); por(c.t + ':2/2', p([CERTA, OUTRA]));
    // o número de partes vem do cronograma
    const linha = banco.prepare('SELECT * FROM cronograma WHERE topico_id = ?').get(c.t), campos = Object.keys(linha);
    banco.prepare('UPDATE cronograma SET parte = 1, partes = 2 WHERE topico_id = ?').run(c.t);
    banco.prepare(`INSERT INTO cronograma (${campos}) VALUES (${campos.map(() => '?')})`).run(...campos.map(k => ({ id: linha.id + 'b', parte: 2, partes: 2 })[k] || linha[k]));
    const r = await c.abrir('&parte=2');
    assert.equal(r.s, 200, JSON.stringify(r.d)); assert.deepEqual(r.d.questoes.map(q => q.enunciado), [OUTRA.enunciado]);
    assert.equal((await c.abrir('&parte=1')).d.questoes.length, 1);
    assert.equal(JSON.parse(banco.prepare('SELECT json FROM conteudos WHERE topico_id = ?').get(c.t + ':2/2').json).questoes.length, 2);
    const base = ia; ia = async (sis, x) => /Você produz material/.test(sis) ? { itens: [CERTA] } : base(sis, x);
    banco.prepare('UPDATE conteudos SET json = ? WHERE topico_id = ?').run(p([OUTRA]), c.t + ':2/2');
    assert.equal((await chamar('mais', { token: c.token, corpo: { topico_id: c.t, tipo: 'questoes', parte: 2, partes: 2 } })).s, 422);
  });
  fim();
})();
