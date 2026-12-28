// Painel da gestora e baralho: nada aparece repetido e as etapas nunca sobem (27/12/2026).
const assert = require('assert');
const { banco, chamar, teste, fim, novoAluno } = require('./_apoio');
const P = require('../../api/_painel');

(async () => {
  await teste('funil: cada etapa só conta quem passou pela anterior', () => {
    const p = x => Object.assign({ edital: null, sessoes: 0, eventos: 0, concluidas: 0, dias_ativos: 0, revisoes: 0, viu_preco: 0, clicou_pagar: 0, situacao: 'teste' }, x);
    // o caso do reteste: 15 contas, 10 com edital e cronograma, 12 que usaram (4 delas sem edital)
    const base = [...Array(8).fill(p({ edital: 'e', sessoes: 3, eventos: 5, concluidas: 1 })), ...Array(2).fill(p({ edital: 'e', sessoes: 3 })),
      ...Array(4).fill(p({ eventos: 2, concluidas: 4, viu_preco: 1, situacao: 'assinante' })), p({})];
    const f = P.funil(base);
    assert.deepEqual(f.caminho.map(x => x.n), [15, 10, 10, 8, 8, 0]);
    f.caminho.forEach((x, i) => assert.ok(!i || x.n <= f.caminho[i - 1].n, x.rot));
    assert.equal(f.sinais[0].n, 12); assert.equal(f.sinais[5].n, 4);
    assert.equal(P.funil([]).caminho[0].pct, 0);
  });

  const token = await novoAluno(), aluno = banco.prepare('SELECT aluno_id, a.email FROM sessoes s JOIN alunos a ON a.id = s.aluno_id WHERE token = ?').get(token);
  const cadastrar = async (titulo, prova, discs) => (await chamar('edital', { token, corpo: { etapa: 'salvar', titulo, cargo: 'Perito', data_prova: prova, outro_mesmo_assim: true,
    disciplinas: Object.keys(discs).map(nome => ({ nome, topicos: discs[nome].map(t => ({ nome: t, horas: 1 })) })) } })).d.edital_id;
  const topico = (e, nome) => banco.prepare('SELECT t.id FROM topicos t JOIN disciplinas d ON d.id = t.disciplina_id WHERE d.edital_id = ? AND t.nome = ?').get(e, nome).id;
  let k = 0;
  const cartao = (t, frente, verso) => banco.prepare('INSERT INTO flashcards (id, aluno_id, frente, verso, origem, intervalo_dias, proxima_revisao, criado_em) VALUES (?,?,?,?,?,0,?,?)')
    .run('p' + (++k), aluno.aluno_id, frente, verso, t && 'topico:' + t, '2026-01-01', '2026-01-01');
  const PERGUNTA = 'Quem são os povos indígenas?', LEIS = 'Quais são os dispositivos legais sobre os povos indígenas?';
  const a = await cadastrar('Funai', null, { Antropologia: ['Povos indígenas', 'Prazos'] }), b = await cadastrar('Outro órgão', null, { Constitucional: ['Dos índios', 'Recursos'] });
  const c = await cadastrar('Apagado', null, { História: ['Formação do povo brasileiro'] });
  cartao(topico(a, 'Povos indígenas'), PERGUNTA, 'Grupos com identidade própria, anteriores à colonização.');
  cartao(topico(b, 'Dos índios'), PERGUNTA, 'Comunidades que descendem das populações originárias.');
  cartao(topico(c, 'Formação do povo brasileiro'), PERGUNTA, 'Etnias nativas do território nacional.');
  cartao(topico(a, 'Povos indígenas'), LEIS, 'Artigos 231 e 232 da Constituição Federal');
  cartao(topico(b, 'Dos índios'), LEIS, 'Art. 231 da Constituição e art. 67 do ADCT');
  cartao(topico(a, 'Prazos'), 'Qual é o prazo?', '5 dias'); cartao(topico(b, 'Recursos'), 'Qual é o prazo?', '15 dias');
  cartao(null, 'minha dúvida', 'uma coisa'); cartao(null, 'minha dúvida', 'outra anotação bem diferente');

  await teste('baralho: a pergunta idêntica aparece uma vez, mesmo com outra resposta, outro nome de assunto ou edital apagado', async () => {
    await chamar('editais', { token, corpo: { apagar: c } });
    const d = (await chamar('flashcard', { token, url: '/api/flashcard?tudo=1' })).d, vezes = f => d.todos.filter(x => x.frente === f).length;
    assert.deepEqual([vezes(PERGUNTA), vezes(LEIS)], [1, 1]);
    assert.equal(vezes('Qual é o prazo?'), 2);                            // depende do assunto: 5 ou 15 dias
    assert.equal(vezes('minha dúvida'), 2);                               // o que a pessoa escreveu não some
    assert.equal(d.todos.length, 6);
    assert.equal(banco.prepare('SELECT COUNT(*) n FROM flashcards').get().n, 9);   // nada apagado
  });

  await teste('Painel: aula copiada para outro edital é um item só, e o botão vale para as cópias', async () => {
    process.env.ADMIN_EMAILS = aluno.email;
    const al = { trecho: 'O prazo é de dez dias.', motivo: 'a lei diz cinco' }, corr = { antes: 'texto antigo da aula', depois: 'texto novo da aula', motivo: 'm', resultado: 'corrigido' };
    const aula = { topico: 'Povos indígenas', disciplina: 'Antropologia', resumo: 'Começo. texto novo da aula. Fim.', alertas_aula: [al], correcoes_aula: [corr], corrigido_em: 'x',
      flashcards: [{ frente: PERGUNTA, verso: 'um' }, { frente: PERGUNTA, verso: 'outro' }] };
    for (const id of ['copia1', 'copia2']) banco.prepare('INSERT INTO conteudos (topico_id, json, criado_em) VALUES (?,?,?)').run(id, JSON.stringify(aula), 'x');
    const den = banco.prepare('INSERT INTO questoes_denunciadas (chave, enunciado, criado_em) VALUES (?,?,?)');
    const longa = 'Nos termos da Lei 13.848, a agência reguladora tem autonomia decisória e financeira plena';
    den.run('d1', longa + '.', 'x'); den.run('d2', longa, 'x'); den.run('d3', 'Assinale a correta.', 'x'); den.run('d4', 'Assinale a correta', 'x');
    const d = (await chamar('admin', { token })).d;
    assert.equal(d.alertas.length, 1); assert.deepEqual(d.alertas[0].chaves.sort(), ['copia1', 'copia2']); assert.equal(d.alertas[0].alertas.length, 1);
    assert.equal(d.correcoes.length, 1); assert.deepEqual(d.correcoes[0].correcoes[0].em.map(x => x.i), [0, 0]);
    assert.equal(d.denuncias.length, 3); assert.equal(d.funil.sempre.caminho[0].n, 1);
    assert.equal((await chamar('admin', { token, url: '/api/admin?conteudo=copia1' })).d.pacote.flashcards.length, 1);
    await chamar('admin', { token, corpo: { acao: 'manter_aula', chaves: d.alertas[0].chaves } });
    assert.equal((await chamar('admin', { token })).d.alertas.length, 0);
    for (const x of d.correcoes[0].correcoes[0].em) assert.equal((await chamar('admin', { token, corpo: { acao: 'desfazer_correcao', chave: x.chave, i: x.i } })).s, 200);
    await chamar('admin', { token, corpo: { acao: 'restaurar_questao', chaves: d.denuncias.find(q => q.chaves.length === 2).chaves } });
    assert.equal((await chamar('admin', { token })).d.denuncias.length, 2);
    process.env.ADMIN_EMAILS = '';
  });

  await teste('Biblioteca do aluno: concurso cadastrado de novo não repete o assunto', async () => {
    const x = await cadastrar('Repetido', '2027-05-01', { Penal: ['Furto', 'Roubo'] }), y = await cadastrar('Repetido', '2027-06-01', { Penal: ['Furto', 'Roubo'] });
    for (const e of [x, y]) { await chamar('editais', { token, corpo: { ativar: e } }); await chamar('cronograma', { token, corpo: { gerar: true, horas_dia: 6, dias_semana: 7 } }); }
    for (const t of [topico(x, 'Furto'), topico(y, 'Furto'), topico(x, 'Roubo')]) banco.prepare('INSERT INTO conteudos (topico_id, json, criado_em) VALUES (?,?,?)').run(t, '{"questoes":[]}', 'x');
    const l = (await chamar('biblioteca', { token })).d;
    assert.deepEqual(l.assuntos.map(q => q.topico).sort(), ['Furto', 'Roubo']); assert.equal(l.resumo.assuntos, 2);
    assert.equal(l.assuntos.find(q => q.topico === 'Furto').topico_id, topico(y, 'Furto'));   // vale o edital em estudo
  });
  fim();
})();
