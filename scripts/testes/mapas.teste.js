// node scripts/testes/mapas.teste.js: o mapa mental de cada parágrafo da aula, no Ler
const assert = require('assert'), fs = require('fs'), path = require('path');
const { banco, chamar, teste, fim, novoAluno } = require('./_apoio');
const { conferir } = require('../../api/_mapas');
process.env.GEMINI_API_KEY = 'x';
const P1 = 'A legalidade exige que a Administração só faça o que a lei autoriza, e o servidor não pode agir por vontade própria. O prazo para anular o ato é de 5 anos, salvo comprovada má-fé, contados da data em que foi praticado.';
const P2 = 'A impessoalidade proíbe a promoção pessoal de autoridades. O concurso público e a licitação concretizam esse princípio, porque tratam todos os candidatos e todas as empresas do mesmo modo, sem preferência por amigos ou parentes.';
const bom = { centro: 'Legalidade e prazo', ramos: [{ icone: '📜', rotulo: 'Lei', texto: 'só faz o que a lei autoriza' }, { icone: '⏱️', rotulo: 'Anular o ato', texto: '5 anos, salvo comprovada má-fé' }] };
let pedidos = [], responder = null;
globalThis.fetch = async (u, o) => {
  const corpo = JSON.parse(o.body), texto = corpo.contents[0].parts[0].text; pedidos.push(texto);
  return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ mapas: responder(texto) }) }] }, finishReason: 'STOP' }] }));
};
(async () => {
  await teste('conferência: número ou palavra fora da aula derruba o ramo; menos de dois ramos, sem mapa', () => {
    assert.equal(conferir(bom, P1).ramos.length, 2);
    const com = r => conferir({ centro: bom.centro, ramos: bom.ramos.concat([r]) }, P1).ramos.length;
    assert.equal(com({ icone: 'x', rotulo: 'Prazo', texto: 'anular em 10 anos' }), 2);
    assert.equal(com({ icone: 'x', rotulo: 'Rição luso-espanhola', texto: 'a lei autoriza' }), 2); assert.equal(com({ icone: 'x', rotulo: 'Lei', texto: 'dissipação do princípio fundamental' }), 2);
    assert.equal(com({ icone: 'texto', rotulo: 'Servidor', texto: 'não pode agir por vontade própria' }), 3);
    const E = 'Os erros comuns da banca neste ponto: afirmar que o sigilo é absoluto e que o prazo é de 10 anos, quando a lei traz exceções.';
    const er = conferir({ centro: 'Erros da banca', ramos: [{ icone: '🔒', rotulo: 'Sigilo', texto: 'sigilo é absoluto' }, { icone: '❌', rotulo: 'Sigilo', texto: 'Errado: dizer que o sigilo é absoluto' }, { icone: '⏳', rotulo: 'Prazo', texto: 'Errado: prazo de 10 anos' }] }, E);
    assert.deepEqual(er.ramos.map(r => r.texto.slice(0, 7)), ['Errado:', 'Errado:']);
    assert.equal(conferir({ centro: 'Legalidade', ramos: bom.ramos.slice(0, 1) }, P1), null);
  });
  const a = await novoAluno(), id = banco.prepare('SELECT aluno_id FROM sessoes WHERE token = ?').get(a).aluno_id;
  await chamar('conteudo', { token: a, url: '/api/conteudo?topico_id=nada' });
  banco.prepare("INSERT INTO editais (id, aluno_id, titulo, banca, criado_em) VALUES ('e',?,'E','Cebraspe','x')").run(id);
  banco.prepare("INSERT INTO disciplinas (id, edital_id, nome, ordem) VALUES ('d','e','Direito Administrativo',1)").run();
  banco.prepare("INSERT INTO topicos (id, disciplina_id, nome, ordem) VALUES ('t','d','Princípios',1)").run();
  const ver = () => chamar('conteudo', { token: a, url: '/api/conteudo?topico_id=t&mapas=1' });
  const m2 = { centro: 'Impessoalidade', ramos: [{ icone: '🚫', rotulo: 'Proíbe', texto: 'promoção pessoal de autoridades' }, { icone: '⚖️', rotulo: 'Concurso público', texto: 'trata todos os candidatos do mesmo modo' }] };
  await teste('aula ainda não escrita: 202, sem chamar a IA', async () => { const r = await ver(); assert.equal(r.s, 202); assert.equal(pedidos.length, 0); });
  await teste('um mapa por parágrafo, guardado; só o parágrafo que mudou é refeito', async () => {
    const gravar = l => banco.prepare('INSERT OR REPLACE INTO conteudos (topico_id, json, criado_em) VALUES (?,?,?)').run('t', JSON.stringify({ resumo: l.join('\n\n'), questoes: [], questoes_me: [] }), 'x');
    gravar([P1, P2]); responder = () => [Object.assign({ n: 1 }, bom), Object.assign({ n: 2 }, m2)];
    let r = await ver(); assert.equal(r.s, 200); assert.equal(r.d.mapas.length, 2); assert.equal(r.d.mapas[0].t, P1.slice(0, 80)); assert.equal(r.d.mapas[1].m.centro, 'Impessoalidade');
    assert.equal(pedidos.length, 1); await ver(); assert.equal(pedidos.length, 1);
    gravar([P1, P2 + ' Vale também para a publicidade oficial.']); r = await ver();
    assert.equal(pedidos.length, 2); assert(!pedidos[1].includes('[1]') && pedidos[1].includes('[2]')); assert(r.d.mapas[1].m);
  });
  await teste('mapa que não se sustenta: tenta duas vezes, fica sem ele e não pede de novo', async () => {
    banco.prepare('UPDATE conteudos SET json = ? WHERE topico_id = ?').run(JSON.stringify({ resumo: [P1, P2, P2 + ' Outra frase.'].join('\n\n'), questoes: [], questoes_me: [] }), 't');
    responder = () => [{ n: 3, centro: 'Xadrez medieval', ramos: [] }]; const n = pedidos.length;
    const r = await ver(); assert.equal(r.d.mapas[2].m, null); assert(r.d.mapas[0].m); assert.equal(pedidos.length, n + 2); await ver(); assert.equal(pedidos.length, n + 2);
  });
  await teste('tela: o respiro não corta abreviação, negrito nem palavras', () => {
    const h = fs.readFileSync(path.join(__dirname, '../../index.html'), 'utf8'), i = h.indexOf('  function comFolego('), f = h.slice(i, h.indexOf('\n  }\n', i) + 4);
    const comFolego = new Function('md', f + '; return comFolego;')(x => x), longo = [P1, 'Conforme o art. 5º da CF e a Súmula n. 473 do STF, a Administração anula os próprios atos.', P2, P1].join(' ');
    const r = comFolego(longo); assert(r.split('folego').length >= 3); assert.equal(r.replace(/ <i class="folego"><\/i>/g, ' '), longo); assert.equal(comFolego(P1), P1);
    assert(!/(art|n)\. <i/.test(r));
  });
  fim();
})();
