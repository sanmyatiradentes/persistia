// Reteste das 23h de 27/12/2026: teoria e macete de crase errados, selo, fonte, duplicatas, plano único, mapa, toast, filtro e verbos.
const assert = require('assert'), vm = require('vm'), fs = require('fs'), path = require('path');
const { banco, chamar, teste, fim, novoAluno } = require('./_apoio');
const E = require('../../api/_escrita'), Q = require('../../api/_questoes'), S = require('../../api/_semelhanca');
const H = fs.readFileSync(path.join(__dirname, '../../index.html'), 'utf8');
const erros = t => E.errosDoTexto(t).length;
const pedaco = (de, ate) => { const i = H.indexOf(de), j = H.indexOf(ate, i); assert.ok(i >= 0 && j > i, de); return H.slice(i, j); };

(async () => {
  await teste('crase: o errado é apontado', () => {
    for (const t of ['A cidade à que me refiro é linda.', 'Esta é a proposta à que ele se referiu.', 'À que horas começa a prova?', 'Começou à chover.', 'Entreguei à ele.', 'Fui à pé.', 'Chegou às às 8 horas.', 'Daqui à duas horas saio.',
      'Usa-se crase antes do pronome relativo “que”.', 'A crase é obrigatória antes de palavras masculinas.', 'Usa-se crase antes de verbo.', 'Vou a, volto de: crase há.']) assert.ok(erros(t), t);
    assert.equal(E.errosDoTexto('A cidade à que me refiro é linda.')[0].certo, 'A cidade a que me refiro');
  });
  await teste('crase: o certo não é apontado, inclusive “à que” = “àquela que”', () => {
    for (const t of ['Minha blusa é igual à que comprei.', 'Refiro-me à que chegou ontem.', 'Fez referência à que foi aprovada.', 'Entreguei a carta à que chegou primeiro.', 'A resposta à que chegamos foi boa.', 'Esta decisão é anterior à que me referi.',
      'A pessoa a que me refiro.', 'Às vezes, à noite, à uma hora, às duas horas e à moda de Machado.', 'Não se usa crase em “à pé”.', 'Nunca há crase antes de verbo.', 'Só há crase antes de “que” quando equivale a “àquela que”.',
      'É errado usar crase antes de verbo.', 'Vou a, volto da: crase há; vou a, volto de: crase pra quê?', 'Usa-se crase com a indicação de horas exatas.']) assert.equal(erros(t), 0, t);
  });
  await teste('macete que contradiz a regra ou a aula é marcado; o certo, não', () => {
    const p = { topico: 'Crase', resumo: 'Não há crase antes de verbo. Não há crase antes de pronome possessivo.', acronimo: { sigla: 'VPS', itens: ['V — Verbo: use crase sempre', 'P — Pronome pessoal: nunca há crase', 'S — Seu, sua (possessivo): use crase'] } };
    const r = E.revisarAula(p); assert.deepEqual(r.map(e => e.trecho[0] + e.campo), ['Vmacete', 'Smacete']);
    assert.ok(/contrário da aula/.test(r[1].motivo));
  });

  const boa = { enunciado: 'Não ocorre crase antes de verbo no infinitivo.', gabarito: true, comentario: 'Verbo não aceita artigo.' };
  const ruim = { enunciado: 'Em “a cidade a que me refiro” há crase.', gabarito: false, comentario: 'O certo é: a cidade à que me refiro.' };
  const deProposito = { enunciado: 'Está correta a frase: ele começou à chover.', gabarito: false, comentario: 'Antes de verbo não há crase.' };
  const p = { topico: 'Crase', conferido_em: 'x', gabarito_v: 2, resumo: 'Texto da aula sem problema nenhum sobre crase.', questoes: [boa, ruim, deProposito], questoes_me: [] };
  await teste('selo: só na questão aprovada e sem erro; o gravado não muda', () => {
    const antes = JSON.stringify(p), m = Q.comoMostrar(p, 'Português\nCrase');
    assert.deepEqual(m.questoes.map(q => q.conferida), [true, false, true]); assert.ok(m.questoes[1].sem_selo);
    assert.equal(JSON.stringify(p), antes);
    assert.ok(Q.comoMostrar(Object.assign({}, p, { conferido_em: null }), '').questoes.every(q => !q.conferida));
    // regra errada na aula: a questão do mesmo tema fica sem selo
    const t = Q.comoMostrar(Object.assign({}, p, { resumo: 'Usa-se crase antes de verbo.' }), '');
    assert.equal(t.revisar[0].tipo, 'regra'); assert.equal(t.questoes[0].conferida, false);
    // revisão e simulado também não cobram a questão com erro
    assert.equal(Q.soConferidas(p, 'Português\nCrase').questoes.length, 2);
  });
  await teste('questão quase igual diz que é parecida', () => {
    const a = { enunciado: 'A redação oficial deve ser impessoal, clara e objetiva em todos os documentos.', gabarito: true }, b = { enunciado: 'A redação oficial deve ser impessoal, clara e concisa em documentos.', gabarito: true };
    const l = S.marcarParecidas([a, b, boa]); assert.deepEqual(l.map(q => q.parecida), [undefined, 1, undefined]);
    const me = (certa, outra) => ({ enunciado: 'Assinale a alternativa correta sobre a crase.', alternativas: [certa, outra], correta: 0 });
    assert.equal(S.marcarParecidas([me('Ocorre antes de horas exatas', 'x'), me('Jamais aparece diante de verbo', 'y')])[1].parecida, undefined);
  });
  await teste('fonte: artigo que existe na base, código da BNCC não conferido ou nada', () => {
    const f = q => E.fontesDaQuestao(q, 'Direito Constitucional\nAdministração');
    const cf = f({ enunciado: 'Item.', comentario: 'Ver art. 37 da Constituição Federal.' })[0]; assert.equal(cf.texto, 'Constituição Federal, art. 37'); assert.ok(/planalto/.test(cf.url));
    assert.ok(/não conferido/.test(f({ enunciado: 'A habilidade EF69LP56 trata da norma-padrão.' })[0].texto));
    assert.deepEqual(f({ enunciado: 'A água ferve.' }), []);
    assert.deepEqual(f({ enunciado: 'Ver art. 9999 da Constituição Federal.' }), []);
  });

  const token = await novoAluno(), aluno = banco.prepare('SELECT aluno_id AS id FROM sessoes WHERE token = ?').get(token).id;
  const cadastrar = async (titulo, prova, discs) => (await chamar('edital', { token, corpo: { etapa: 'salvar', titulo, cargo: 'Perito', data_prova: prova, outro_mesmo_assim: true,
    disciplinas: Object.keys(discs).map(nome => ({ nome, topicos: discs[nome].map(t => ({ nome: t, horas: 1 })) })) } })).d.edital_id;
  const plano = () => chamar('cronograma', { token, corpo: { gerar: true, horas_dia: 6, dias_semana: 7 } });
  const programa = { 'Língua Portuguesa': ['1.2 Redação oficial', 'Crase'], 'Redação Oficial': ['Redação oficial'], 'Direito Civil': ['Responsabilidade civil'], 'Direito Administrativo': ['Responsabilidade civil'] };
  const a = await cadastrar('SEDUC', '2027-05-01', programa); await plano();
  const b = await cadastrar('SEDUC', '2027-06-01', programa); await chamar('editais', { token, corpo: { ativar: b } }); await plano();

  await teste('plano: “Redação oficial” em duas disciplinas de português é uma sessão; assunto homônimo de outra matéria fica', async () => {
    const d = (await chamar('cronograma', { token })).d;
    assert.equal(d.itens.filter(x => /reda/i.test(x.topico)).length, 1); assert.equal(d.itens.filter(x => /Respons/.test(x.topico)).length, 2);
  });
  await teste('mesmo concurso duas vezes: um plano em uso, o outro marcado como cópia, nada apagado', async () => {
    const l = (await chamar('editais', { token })).d.editais, x = id => l.find(e => e.id === id);
    assert.equal(x(b).copia_de, null); assert.equal(x(a).copia_de, b); assert.equal(l.length, 2);
    const e = (await chamar('dashboard', { token })).d; assert.equal(e.cumprimento.por_edital.length, 1); assert.equal(e.editais.find(k => k.id === a).copia, true);
    assert.ok(H.includes("e.copia_de && !e.ativo") && H.includes('Cópia guardada do mesmo concurso'));
  });
  await teste('Biblioteca: título e gravação uma vez, com data e aviso do que foi gerado sozinho', async () => {
    const tops = banco.prepare("SELECT t.id, t.nome, d.edital_id, d.nome AS disc FROM topicos t JOIN disciplinas d ON d.id = t.disciplina_id WHERE t.nome LIKE '%Reda%' OR t.nome = 'Crase'").all();
    for (const t of tops) banco.prepare('INSERT INTO conteudos (topico_id, json, criado_em) VALUES (?,?,?)').run(t.id, JSON.stringify({ questoes: [] }), '2026-12-27T20:00:00.000Z');
    const grava = (t, q) => banco.prepare("INSERT INTO eventos (id, aluno_id, tipo, assunto, detalhe, criado_em) VALUES (?,?,'voz_alta',?,?,?)").run('v' + q, aluno, t, '{"segundos":40,"transcricao":"igual"}', q);
    grava('1.2 Redação oficial — Língua Portuguesa', '2026-12-26T10:00:00.000Z'); grava('Redação oficial — Redação Oficial', '2026-12-26T10:00:20.000Z'); grava('Redação oficial — Redação Oficial', '2026-12-26T15:00:00.000Z');
    const d = (await chamar('biblioteca', { token })).d;
    assert.equal(d.assuntos.length, 2); assert.equal(d.gravacoes.length, 1);
    assert.equal(d.resumo.automaticos, 1); assert.equal(d.resumo.automatico_em, '2026-12-27T20:00:00.000Z');   // Crase nunca foi aberta
    const c = d.assuntos.find(x => x.topico === 'Crase'); assert.ok(c.automatico && c.criado_em);
    await chamar('evento', { token, corpo: { tipo: 'abriu_aula', assunto: 'Crase — Língua Portuguesa', detalhe: { cron_id: c.cron_id } } });
    assert.equal((await chamar('biblioteca', { token })).d.resumo.automaticos, 0);
  });
  await teste('verbos: a aula diz o que foi feito nela, e a Evolução conta aulas', async () => {
    await chamar('evento', { token, corpo: { tipo: 'x', assunto: 'Crase — Língua Portuguesa', verbo: 'ler' } });
    await chamar('evento', { token, corpo: { tipo: 'questao', assunto: 'Crase — Língua Portuguesa', verbo: 'raciocinar', status: 'em_andamento' } });
    assert.deepEqual((await chamar('cronograma', { token })).d.itens.find(x => x.topico === 'Crase').verbos, ['ler']);
    const v = (await chamar('dashboard', { token })).d.por_verbo; assert.equal(v.find(x => x.verbo === 'ler').aulas, 1); assert.equal(v.find(x => x.verbo === 'raciocinar').aulas, 0);
    assert.ok(!H.includes("x.status === 'concluido' ? 8"));
  });
  await teste('aula gravada: a rota marca o trecho, mostra data e fonte, e não muda o banco', async () => {
    const id = banco.prepare("SELECT t.id FROM topicos t JOIN disciplinas d ON d.id = t.disciplina_id WHERE d.edital_id = ? AND t.nome = 'Crase'").get(b).id;
    const par = 'A crase é a fusão da preposição com o artigo feminino, e o candidato precisa reconhecer cada caso na prova.';
    const json = JSON.stringify({ topico: 'Crase', conferido_em: 'x', gabarito_v: 2, resumo: [par, 'A cidade à que me refiro fica longe. ' + par, par].join('\n\n'), questoes: [boa], questoes_me: [], flashcards: [{ frente: 'O que é crase?', verso: 'Fusão da preposição com o artigo feminino.' }] });
    banco.prepare('UPDATE conteudos SET json = ? WHERE topico_id = ?').run(json, id);
    const d = (await chamar('conteudo', { token, url: '/api/conteudo?topico_id=' + id })).d;
    assert.equal(d.revisar.length, 1); assert.equal(d.revisar[0].campo, 'aula'); assert.equal(d.gerado_em, '2026-12-27T20:00:00.000Z'); assert.deepEqual(d.fontes, []);
    assert.equal(d.flashcards[0].explicacao, par); assert.equal(d.questoes[0].conferida, true);
    assert.equal(banco.prepare('SELECT json FROM conteudos WHERE topico_id = ?').get(id).json, json);
    await chamar('flashcard', { token, corpo: { topico_id: id, lote: d.flashcards } });
    assert.equal((await chamar('flashcard', { token, url: '/api/flashcard?tudo=1' })).d.todos[0].explicacao, par);
  });

  await teste('tela: o mapa mostra todos os ramos e itens por inteiro, no celular e no computador', () => {
    const janela = { innerWidth: 375 }, c = vm.createContext({ esc: x => String(x), window: janela }); vm.runInContext(pedaco('  function svgMapa(m){', '  /* ---------- pedaços do assunto'), c);
    const item = 'classificação completa dos atos administrativos vinculados e discricionários';
    for (const [largura, w] of [[375, 340], [1024, 720]]) {
    janela.innerWidth = largura;
    const svg = c.svgMapa({ centro: 'Atos', ramos: Array.from({ length: 8 }, (_, i) => ({ titulo: 'Ramo ' + i, itens: Array(6).fill(item) })) });
    const txt = [...svg.matchAll(/<text[^>]*>([^<]*)</g)].map(m => m[1].replace('• ', '')).join(' ');
    assert.equal(txt.split(item).length - 1, 48); assert.ok(txt.includes('Ramo 7')); assert.ok(!/NaN|undefined|…/.test(svg));
    assert.ok(svg.includes(`viewBox="0 0 ${w} `));   // no celular, uma coluna: a letra não encolhe
    }
  });
  await teste('tela: o toast some mesmo quando o relógio ficou parado', () => {
    let agora = 1000; const ouv = {}, cl = new Set(), t = { id: 'toast', textContent: '', classList: { add: x => cl.add(x), remove: x => cl.delete(x) } };
    const c = vm.createContext({ $: () => t, Date: { now: () => agora }, setTimeout: (f, ms) => { if (ms === 350) f(); return 0; }, clearTimeout() {},
      document: { addEventListener: (n, f) => ouv[n] = f }, window: { addEventListener: (n, f) => ouv[n] = f } });
    vm.runInContext(pedaco('  var toastT, toastAte', '  /* ---------- modo real: API'), c);
    c.toast('Gravado'); assert.ok(cl.has('show'));
    ouv.visibilitychange(); assert.ok(cl.has('show'));                          // ainda no prazo
    agora += 60000; ouv.visibilitychange(); assert.ok(!cl.has('show')); assert.equal(t.textContent, '');
    c.toast('Outro'); ouv.click({ target: t }); assert.ok(!cl.has('show'));      // some ao tocar
  });
  await teste('tela: o filtro da Biblioteca guarda a escolha e volta a “Todas” se a disciplina sumiu', () => {
    let pintou = 0; const el = {};
    const c = vm.createContext({ $: id => el[id] = el[id] || {}, esc: x => String(x), bibRender: () => pintou++, BIB: { disc: 'todas', assuntos: [{ disciplina: 'Português "A"' }, { disciplina: "Noções d'Água" }, { disciplina: 'PORTUGUÊS "A"' }] } });
    vm.runInContext(pedaco('  function norm(s){', '\n') + pedaco('  function bibChips(){', '  function diaEHora'), c);
    c.bibFiltrar('portugues "a"'); assert.equal(pintou, 1); assert.equal(c.BIB.disc, 'portugues "a"');
    assert.equal(el.bibDiscs.innerHTML.split('<button').length - 1, 3); assert.ok(el.bibDiscs.innerHTML.includes('data-k="portugues &quot;a&quot;"'));
    c.BIB.assuntos = [{ disciplina: 'Direito' }]; c.bibChips(); assert.equal(c.BIB.disc, 'todas');
  });
  await teste('tela: “parecida com a questão N” continua certa quando uma questão sai ou entram novas', () => {
    const c = vm.createContext({}); vm.runInContext(pedaco('  function acertarParecidas(', '  function denunciarDaAula'), c);
    const l = [{ parecida: 1 }, { parecida: 2 }, { parecida: 4 }, {}]; c.acertarParecidas(l, 2);
    assert.deepEqual(l.map(q => q.parecida), [1, undefined, 3, undefined]);
    assert.ok(H.includes('q.parecida += antesDoLote'));
  });
  await teste('tela: selo e fonte por questão; scripts sem erro de sintaxe', () => {
    const c = vm.createContext({ esc: x => String(x) }); vm.runInContext(pedaco('  var SELO_Q =', '  var SEM_SELO_Q'), c);
    assert.ok(/gabarito conferido/.test(c.seloDaQuestao({ conferida: true }))); assert.ok(/sem selo/.test(c.seloDaQuestao({ conferida: false })));
    assert.ok(/sem fonte indicada/.test(c.fonteDaQuestao({ fontes: [] }, true)));
    const comFonte = c.fonteDaQuestao({ fontes: [{ texto: 'CF, art. 37' }], parecida: 2 }); assert.ok(!/art\. 37/.test(comFonte) && /questão 2/.test(comFonte));
    for (const m of H.matchAll(/<script(?![^>]*(?:src=|ld\+json|application\/json))[^>]*>([\s\S]*?)<\/script>/g)) new vm.Script(m[1]);
    for (const f of ['js/cartoes.js', 'sw.js']) new vm.Script(fs.readFileSync(path.join(__dirname, '../..', f), 'utf8'));
  });
  fim();
})();
