// Pontos do reteste de 26/12/2026: simulado, fila de cartões, datas em conflito, Biblioteca e selo.
const assert = require('assert');
const { banco, chamar, teste, fim, novoAluno } = require('./_apoio');
const fs = require('fs'), path = require('path');
const Q = (n, d) => ({ enunciado: `${d}: afirmação número ${n} sobre concordância.`, gabarito: true, comentario: 'ok' });
const pacote = d => JSON.stringify({ conferido_em: '2026-12-20T00:00:00Z', gabarito_v: 2, questoes: [1, 2, 3, 4, 5, 6].map(n => Q(n, d)), questoes_me: [] });

(async () => {
  const token = await novoAluno();
  const s = (await chamar('edital', { token, corpo: { etapa: 'salvar', titulo: 'SEDUC', cargo: 'Professor', data_prova: '2027-03-07',
    disciplinas: ['Português', 'Noções de Direito'].map(nome => ({ nome, topicos: [{ nome: 'Tópico de ' + nome, horas: 1 }] })) } })).d;
  await chamar('cronograma', { token, corpo: { gerar: true, horas_dia: 2, dias_semana: 7 } });
  const tops = banco.prepare('SELECT t.id, d.nome FROM topicos t JOIN disciplinas d ON d.id = t.disciplina_id WHERE d.edital_id = ?').all(s.edital_id);
  for (const t of tops) {
    banco.prepare('INSERT INTO conteudos (topico_id, json, criado_em) VALUES (?,?,?)').run(t.id, pacote(t.nome), '2026-12-20');
    await chamar('flashcard', { token, corpo: { topico_id: t.id, lote: [1, 2, 3].map(n => ({ frente: t.nome + n, verso: 'v' })) } });
  }
  const fila = async () => [(await chamar('dashboard', { token })).d.flashcards_devidos, (await chamar('revisao', { token })).d.fc_vencidos,
    (await chamar('aluno', { token })).d.flashcards_devidos, (await chamar('flashcard', { token })).d.devidos.length];

  await teste('nada concluído: simulado fechado e fila de cartões vazia', async () => {
    assert.equal((await chamar('simulado', { token, url: '/api/simulado?info=1' })).d.disponiveis, 0);
    assert.deepEqual(await fila(), [0, 0, 0, 0]);
    const b = (await chamar('flashcard', { token, url: '/api/flashcard?tudo=1' })).d;
    assert.equal(b.todos.length, 6); assert.equal(b.devidos.length, 0);
  });
  await teste('só Português concluído: simulado e cartões só de Português', async () => {
    const pt = tops.find(t => t.nome === 'Português');
    banco.prepare("UPDATE cronograma SET status = 'concluido' WHERE topico_id = ?").run(pt.id);
    const p = (await chamar('simulado', { token, url: '/api/simulado?n=10&formato=misto' })).d;
    assert.equal(p.questoes.length, 6);
    assert.ok(p.questoes.every(q => q.disciplina === 'Português' && q.conferida === true));
    assert.deepEqual(await fila(), [3, 3, 3, 3]);
  });
  await teste('cartão criado pela pessoa ou já revisado continua na fila', async () => {
    await chamar('flashcard', { token, corpo: { frente: 'meu', verso: 'v' } });
    banco.prepare("UPDATE flashcards SET intervalo_dias = 1 WHERE frente = 'Noções de Direito1'").run();
    assert.deepEqual(await fila(), [5, 5, 5, 5]);
  });
  await teste('mesmo concurso com outra data: avisa nos dois e não apaga', async () => {
    await chamar('edital', { token, corpo: { etapa: 'salvar', titulo: 'SEDUC', cargo: 'Professor', data_prova: '2027-01-10',
      disciplinas: ['Português', 'Noções de Direito'].map(nome => ({ nome, topicos: [{ nome: 'Tópico de ' + nome, horas: 1 }] })) } });
    const e = (await chamar('editais', { token })).d.editais;
    assert.equal(e.length, 2);
    assert.deepEqual(e.map(x => x.outras_datas[0]).sort(), ['2027-01-10', '2027-03-07']);
    assert.ok(e.every(x => !x.repetido && x.outras_datas[0] !== x.data_prova));
  });
  await teste('Biblioteca: prazo vencido conta como encerrada e vai para o fim', async () => {
    const por = banco.prepare("INSERT INTO catalogo_editais (id, banca, titulo, url, situacao, inscricoes_ate, visto_em, criado_em, cargos, escolaridade) VALUES (?,?,?,?,?,?,?,?,'[]','[]')");
    const agora = new Date().toISOString();
    por.run('v', 'X', 'Vencido', 'https://a.test/v', 'inscricoes_abertas', '2020-01-01', agora, agora);
    por.run('a', 'X', 'Aberto', 'https://a.test/a', 'inscricoes_abertas', '2099-01-01', agora, agora);
    por.run('p', 'X', 'Previsto', 'https://a.test/p', 'previsto', null, agora, agora);
    const ids = async f => (await chamar('catalogo', { url: '/api/catalogo?x=1' + (f || '') })).d.itens.map(i => i.id).join('');
    assert.equal(await ids(), 'apv');
    assert.equal(await ids('&situacao=inscricoes_abertas'), 'a');
    assert.equal(await ids('&situacao=em_andamento'), 'v');
  });
  await teste('tela: fechar o leitor não marca "Ler" sozinho', () => {
    const h = fs.readFileSync(path.join(__dirname, '../../index.html'), 'utf8');
    assert.ok(/terminou === true \? 'concluido' : 'em_andamento'/.test(h));
    // os scripts da página continuam válidos
    for (const m of h.matchAll(/<script>([\s\S]*?)<\/script>/g)) new (require('vm').Script)(m[1]);
  });
  await teste('tela: a espera da aula termina dizendo que ficou pronto, e aparece com o Leitor aberto', () => {
    const h = fs.readFileSync(path.join(__dirname, '../../index.html'), 'utf8');
    assert.ok(/CONT\.conferido_em \|\| CONFERENCIA_FALHOU\)\) return esperaPronta\(/.test(h));
    assert.ok(h.includes('Assunto pronto · 100%') && h.includes('A conferência das questões não terminou'));
    assert.ok(/id="esperaPil"/.test(h) && /classList\.contains\('vjan-aberta'\) \|\| \$\('leitor'\)/.test(h));
  });
  fim();
})();
