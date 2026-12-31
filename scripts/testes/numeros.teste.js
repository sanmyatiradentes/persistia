// Os números são os mesmos em todas as rotas, e o que se repete conta uma vez (27/12/2026).
// Um banco de exemplo com todos os casos: pergunta reescrita, mesmo assunto em dois editais,
// concurso com outra data, questão repetida, assunto dobrado no edital, norma suspensa e contestada.
const assert = require('assert');
const { banco, chamar, teste, fim, novoAluno, enviadas } = require('./_apoio');
const { hojeLocal } = require('../../api/_lib');
const S = require('../../api/_semelhanca'), N = require('../../api/_numeros');
const mais = n => { const d = new Date(hojeLocal() + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const ha = dias => new Date(Date.now() - dias * 86400000).toISOString();
const total = sql => banco.prepare('SELECT COUNT(*) n FROM ' + sql).get().n;

(async () => {
  await teste('semelhança: junta a pergunta reescrita e separa a que só parece', () => {
    const J = (a, b) => { const g = S.gruposDeCartoes([a, b].map(([frente, verso, topico = 'T']) => ({ frente, verso, topico, disciplina: 'D', origem: 'topico:' + topico }))); return g[0] === g[1]; };
    assert.ok(J(['O que é dolo eventual?', 'Quando o agente assume o risco de produzir o resultado.'], ['Qual o conceito de dolo eventual?', 'O agente assume o risco do resultado']));
    assert.ok(J(['Qual o prazo do inquérito com o réu preso?', '10 dias'], ['Qual é o prazo do inquérito, com réu preso', 'Dez dias.']));
    assert.ok(J(['Defina peculato', 'Apropriação de bem público pelo funcionário', 'T'], ['Defina peculato', 'É a apropriação, pelo funcionário, de bem público', 'Outro']));
    for (const [a, b] of [
      [['Qual o prazo do inquérito com o réu preso?', '10 dias'], ['Qual o prazo do inquérito com o réu solto?', '30 dias']],
      [['Prazo da apelação criminal?', '5 dias'], ['Prazo da apelação criminal no júri?', '5 dias']],
      [['Quem julga crime comum de juiz federal?', 'O Tribunal Regional Federal da região dele'], ['Quem julga crime comum de juiz estadual?', 'O Tribunal Regional Federal da região dele']],
      [['O que é responsabilidade objetiva?', 'Dispensa culpa do agente público'], ['O que é responsabilidade subjetiva?', 'Exige culpa do agente público']],
      [['A lei posterior revoga a anterior?', 'Sim'], ['A lei anterior revoga a posterior?', 'Não']],
      [['O que o §1º veda?', 'Promoção pessoal'], ['O que o §2º veda?', 'Promoção pessoal']],
      [['Qual é o prazo?', '5 dias', 'T'], ['Qual é o prazo?', '15 dias', 'Outro']]
    ]) assert.ok(!J(a, b), a[0] + ' × ' + b[0]);
    const Q = (a, b) => { const g = S.gruposDeQuestoes([a, b]); return g[0] === g[1]; }, ce = (enunciado, gabarito) => ({ enunciado, gabarito });
    const me = (enunciado, certa) => ({ enunciado, alternativas: ['x', certa, 'y'], correta: 1 });
    assert.ok(Q(ce('A prisão em flagrante pode ser feita por qualquer pessoa do povo.', true), ce('A prisão em flagrante pode ser feita por qualquer do povo, pessoa', true)));
    assert.ok(!Q(ce('O prazo é de 5 dias para o recurso ordinário.', true), ce('O prazo é de 10 dias para o recurso ordinário.', false)));
    assert.ok(!Q(ce('A autoridade deve lavrar auto circunstanciado da busca.', true), ce('A autoridade não deve lavrar auto circunstanciado da busca.', false)));
    assert.ok(!Q(me('Assinale a alternativa correta.', 'Crase é fusão'), me('Assinale a alternativa correta.', 'Verbo haver é impessoal')));
    assert.ok(Q(me('Assinale a alternativa correta.', 'Crase é fusão'), me('Assinale a alternativa correta', 'Crase é fusão.')));
  });

  // ---------- o banco de exemplo ----------
  const token = await novoAluno(), aluno = banco.prepare('SELECT aluno_id FROM sessoes WHERE token = ?').get(token).aluno_id;
  const cadastrar = async (titulo, prova, discs) => (await chamar('edital', { token, corpo: { etapa: 'salvar', titulo, cargo: 'Perito', data_prova: prova, outro_mesmo_assim: true,
    disciplinas: Object.keys(discs).map(nome => ({ nome, topicos: discs[nome].map(t => ({ nome: t, horas: 1 })) })) } })).d.edital_id;
  const PROGRAMA = { Penal: ['Dolo e culpa', 'Peculato', 'Furto', 'Roubo', 'Concussão', 'Prevaricação'], Municipal: ['Lei Orgânica do Município'] };
  const outraData = await cadastrar('Polícia', mais(40), PROGRAMA), outro = await cadastrar('Banco Central', mais(50), { Economia: ['Inflação'] });
  const copia = await cadastrar('Polícia', mais(90), PROGRAMA), ed = await cadastrar('Polícia', mais(90), PROGRAMA);
  const topico = (e, nome) => banco.prepare('SELECT t.id FROM topicos t JOIN disciplinas d ON d.id = t.disciplina_id WHERE d.edital_id = ? AND t.nome = ?').get(e, nome).id;
  // edital gravado antes desta correção, com o mesmo assunto duas vezes na disciplina
  const discPenal = banco.prepare("SELECT id FROM disciplinas WHERE edital_id = ? AND nome = 'Penal'").get(ed).id;
  banco.prepare("INSERT INTO topicos (id, disciplina_id, nome, ordem, peso) VALUES ('dobrado', ?, 'FURTO.', 9, 1)").run(discPenal);
  for (const e of [outraData, outro, copia, ed]) { await chamar('editais', { token, corpo: { ativar: e } }); await chamar('cronograma', { token, corpo: { gerar: true, horas_dia: 6, dias_semana: 7 } }); }
  banco.prepare("INSERT INTO cronograma (id, aluno_id, edital_id, topico_id, data, ordem, status, parte, partes, horas) VALUES ('sess-dobrada', ?, ?, 'dobrado', ?, 99, 'pendente', 1, 1, 1)").run(aluno, ed, mais(1));
  banco.prepare("UPDATE cronograma SET status = 'concluido', data = ? WHERE aluno_id = ? AND topico_id <> 'dobrado'").run(mais(-1), aluno);

  let k = 0;
  const cartao = (t, frente, verso, dias = 1) => banco.prepare('INSERT INTO flashcards (id, aluno_id, frente, verso, origem, intervalo_dias, proxima_revisao, criado_em) VALUES (?,?,?,?,?,0,?,?)').run('n' + (++k), aluno, frente, verso, t && 'topico:' + t, ha(dias), ha(9));
  const dolo = topico(ed, 'Dolo e culpa');
  cartao(dolo, 'O que é dolo eventual?', 'O agente assume o risco de produzir o resultado.', 2);
  cartao(dolo, 'Qual o conceito de **dolo eventual**?', 'Quando o agente assume o risco do resultado', 2);              // reescrita
  cartao(topico(copia, 'Dolo e culpa'), 'O que é dolo eventual?', 'Assumir o risco de produzir o resultado, pelo agente', 2);   // cópia do edital
  cartao(topico(outraData, 'Dolo e culpa'), 'Defina dolo eventual', 'O agente assume o risco de produzir o resultado', 2);       // outra data
  cartao(topico(outro, 'Inflação'), 'O que é inflação?', 'Alta geral de preços');                                            // outro concurso: fora
  cartao(topico(ed, 'Lei Orgânica do Município'), 'Quantos dias de férias?', '30 dias');                                                    // norma local suspensa
  for (let i = 1; i <= 24; i++) cartao(dolo, 'Pergunta ' + i, 'resposta ' + i);
  cartao(null, 'minha dúvida', 'r'); cartao(null, 'amanhã', 'r', -1);
  const CARTOES = 26;                                                      // 1 + 24 + 1

  const af = (n, assunto) => ({ enunciado: `Sobre ${assunto}, a afirmação de número ${n} descreve corretamente a conduta típica.`, gabarito: true, comentario: 'ok' });
  const MESMA = { enunciado: 'O funcionário público que exige vantagem indevida comete concussão.', gabarito: true, comentario: 'ok' };
  for (const e of [ed, copia, outraData]) for (const t of PROGRAMA.Penal)
    banco.prepare('INSERT INTO conteudos (topico_id, json, criado_em) VALUES (?,?,?)').run(topico(e, t), JSON.stringify({ conferido_em: 'x', gabarito_v: 99, resumo: 'r', questoes: [af(1, t), af(2, t), af(2, t), MESMA], questoes_me: [] }), 'x');
  const erro = (e, t, q, vence = 0) => banco.prepare('INSERT INTO erros (id, aluno_id, edital_id, topico_id, parte, partes, chave, questao, proxima, criado_em, atualizado_em) VALUES (?,?,?,?,1,1,?,?,?,?,?)').run('e' + (++k), aluno, e, t, 'k' + k, JSON.stringify(q), mais(vence), ha(3), ha(3 - k / 1000));
  for (let i = 11; i <= 17; i++) erro(ed, dolo, af(i, 'dolo'));
  erro(ed, dolo, { ...af(11, 'dolo'), enunciado: 'Sobre dolo, a afirmação número 11 descreve corretamente conduta típica' });        // reescrita
  erro(copia, topico(copia, 'Dolo e culpa'), { ...af(12, 'dolo'), enunciado: af(12, 'dolo').enunciado + ' ' });                       // a mesma, pela cópia
  erro(ed, topico(ed, 'Lei Orgânica do Município'), af(50, 'férias')); erro(outro, topico(outro, 'Inflação'), af(51, 'inflação')); erro(ed, dolo, af(18, 'dolo'), 3);
  const contestada = af(19, 'dolo'); erro(ed, dolo, contestada);
  await chamar('revisao', { token, corpo: { denunciar: { questao: contestada } } });
  const linhasAntes = ['flashcards', 'erros', 'topicos', 'cronograma', 'editais'].map(total);
  process.env.VAPID_PUBLIC_KEY = 'x'; process.env.VAPID_PRIVATE_KEY = 'y';
  const inscricao = { endpoint: 'https://push.test/n', keys: { p256dh: 'a', auth: 'b' } };
  const avisar = async (tipo, fuso = 'America/Manaus') => { await chamar('push', { token, corpo: { acao: 'salvar', inscricao, fuso } }); await chamar('push', { token, corpo: { acao: 'teste', tipo, inscricao } }); return enviadas[enviadas.length - 1]; };

  async function conferir(esperado) {
    const g = (rota, q = '') => chamar(rota, { token, url: '/api/' + rota + q }).then(r => { assert.equal(r.s, 200, rota + JSON.stringify(r.d)); return r.d; });
    const [conta, evo, evoTodos, rev, cad, dose, baralho] = [await g('aluno'), await g('dashboard'), await g('dashboard', '?edital=todos'), await g('revisao'), await g('revisao', '?caderno=1'), await g('flashcard'), await g('flashcard', '?tudo=1')];
    const n = rev.numeros;
    for (const [nome, x] of Object.entries({ conta, evo, evoTodos, cad })) assert.deepEqual(x.numeros, n, nome);
    // os números são o tamanho das listas que cada tela mostra
    assert.deepEqual([conta.flashcards_devidos, evo.flashcards_devidos, rev.fc_vencidos, dose.total, baralho.total, baralho.todos.filter(c => c.devido).length], Array(6).fill(n.cartoes.total));
    assert.equal(dose.devidos.length, n.cartoes.dose); assert.equal(baralho.todos.length, n.cartoes.baralho);
    assert.equal(rev.questoes.length, n.questoes); assert.equal(rev.assuntos.length, n.assuntos.hoje);
    assert.equal(rev.questoes.filter(q => q.origem === 'erro').length, n.erros.hoje);
    assert.deepEqual([cad.erros.length, cad.erros.filter(e => !e.dominado).length, cad.erros.filter(e => e.devido).length], [n.caderno.total, n.caderno.ativos, n.erros.total]);
    assert.equal(evo.constancia_geral, n.sequencia);
    for (const fuso of ['America/Manaus', 'America/Sao_Paulo', 'Asia/Tokyo']) {
      const corpo = (await avisar('revisao', fuso)).body;
      for (const t of ['cartoes', 'assuntos', 'erros']) if (n[t].total) assert.ok(corpo.includes(n.textos[t]), fuso + ' ' + t + ': ' + corpo);
    }
    assert.equal(new Set(rev.questoes.map(q => q.enunciado.trim())).size, rev.questoes.length);
    if (esperado) assert.deepEqual([n.cartoes, n.assuntos, n.erros, n.caderno], esperado);
    return { n, rev, dose, cad, evo, evoTodos };
  }

  await teste('todas as rotas e a notificação dizem os mesmos números, sem contar repetido', async () => {
    const { n } = await conferir([{ total: CARTOES, dose: 20, baralho: CARTOES + 2 }, { total: 6, hoje: 4 }, { total: 7, hoje: 5 }, { total: 8, ativos: 8 }]);
    assert.deepEqual(n.textos, { cartoes: '20 de 26 cartões', assuntos: '4 de 6 assuntos', erros: '5 de 7 erros do caderno' });
  });
  await teste('depois de revisar um cartão, um assunto e um erro, as cópias acompanham', async () => {
    const { dose, cad, rev } = await conferir();
    await chamar('flashcard', { token, corpo: { revisar: dose.devidos.find(c => /dolo eventual/i.test(c.frente)).id, nota: 2 } });
    assert.equal(total("flashcards WHERE intervalo_dias > 0"), 4);
    const e = cad.erros.find(x => /11/.test(x.questao.enunciado)), a = rev.assuntos[0];
    await chamar('revisao', { token, corpo: { resultado: { erros: [{ id: e.id, acertou: true }], topicos: [{ topico_id: a.topico_id, parte: 1, acertos: 3, total: 3 }] } } });
    await conferir([{ total: CARTOES - 1, dose: 20, baralho: CARTOES + 2 }, { total: 5, hoje: 4 }, { total: 6, hoje: 5 }, { total: 8, ativos: 8 }]);
  });
  await teste('assunto dobrado no edital e concurso com outra data: Plano, Evolução e Meus editais iguais', async () => {
    const plano = (await chamar('cronograma', { token })).d, { evo, evoTodos } = await conferir();
    const lista = (await chamar('editais', { token })).d, meu = lista.editais.find(e => e.id === ed), conta = (await chamar('aluno', { token })).d;
    assert.equal(plano.itens.length, 7);
    assert.deepEqual([evo.cobertura.total, meu.sessoes, meu.n_topicos, conta.n_topicos], [7, 7, 7, 7]);
    assert.equal(evoTodos.cobertura.total, 8);                             // os 7 da Polícia uma vez, mais 1 do Banco Central
    assert.equal(lista.editais.length, 4);                                 // nada some de Meus editais
    // edital novo não grava mais o assunto em dobro
    const novo = await cadastrar('Outro', null, { Química: ['Átomo', 'átomo.', 'Ligações'] });
    assert.equal(total(`topicos t JOIN disciplinas d ON d.id = t.disciplina_id WHERE d.edital_id = '${novo}'`), 2);
    await chamar('editais', { token, corpo: { ativar: ed } });
  });
  await teste('aula e simulado sem questão repetida', async () => {
    const p = S.semRepetidosNaAula({ questoes: [af(1, 'x'), af(1, 'x'), af(2, 'x')], flashcards: [{ frente: 'O que é A1?', verso: 'v' }, { frente: '**O que é A1**', verso: 'v' }] });
    assert.deepEqual([p.questoes.length, p.flashcards.length], [2, 1]);
    assert.equal(S.soIneditos([af(1, 'x'), af(3, 'x'), af(3, 'x')], [af(1, 'x')], 'questoes').length, 1);
    const info = (await chamar('simulado', { token, url: '/api/simulado?info=1' })).d, prova = (await chamar('simulado', { token, url: '/api/simulado?n=80' })).d.questoes;
    assert.equal(info.disponiveis, 13); assert.equal(prova.length, 13);    // 6 assuntos × 2, mais a que se repetia em todos
  });
  await teste('acerto geral é a soma das disciplinas, com aula, revisão e simulado', async () => {
    for (const [tipo, certo] of [['questao', true], ['questao_revisao', false]])
      await chamar('evento', { token, corpo: { tipo, assunto: 'Furto — Penal', detalhe: { respondeu_certo: certo, disciplina: 'Penal', topico: 'Furto' } } });
    await chamar('simulado', { token, corpo: { resultado: { itens: [{ disciplina: 'Penal', topico: 'Furto', topico_id: null, resposta: true, certa: true }], segundos: 9 } } });
    const { evo } = await conferir(), soma = c => evo.acerto_disciplinas.reduce((n, d) => n + d[c], 0);
    assert.deepEqual([evo.questoes.total, evo.questoes.certas], [3, 2]); assert.deepEqual([soma('total'), soma('certas')], [3, 2]);
    assert.equal(evo.por_dia[29].questoes, 3); assert.equal(evo.semanas[7].total, 3);
  });
  await teste('sequência: a da notificação é a da tela, mesmo com centenas de atividades por dia', async () => {
    banco.prepare('DELETE FROM eventos WHERE aluno_id = ?').run(aluno);
    const por = banco.prepare("INSERT INTO eventos (id, aluno_id, tipo, criado_em) VALUES (?,?,'x',?)");
    for (let d = 1; d <= 15; d++) for (let i = 0; i < 60; i++) por.run('v' + d + '-' + i, aluno, mais(-d) + 'T15:00:00.000Z');
    const { n } = await conferir(); assert.equal(n.sequencia, 15);
    assert.match((await avisar('sequencia')).title, /15 dias seguidos/);
    assert.equal(N.seguidos([mais(0), mais(-1), mais(-3)], mais(0)), 2); assert.equal(N.seguidos([mais(-2)], mais(0)), 0);
  });
  await teste('nada gravado foi apagado', () => {
    ['flashcards', 'erros', 'cronograma'].forEach((t, i) => assert.ok(total(t) >= linhasAntes[[0, 1, 3][i]], t));
    assert.ok(total('topicos') >= linhasAntes[2] && total('editais') >= linhasAntes[4]);
  });
  fim();
})();
