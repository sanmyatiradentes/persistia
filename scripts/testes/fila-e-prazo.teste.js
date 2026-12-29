// Reteste de 27/12/2026: fila de cartões, contadores iguais em todas as telas, aula sem data
// quando não cabe até a prova, selo no caderno e porcentagem da espera sempre à vista.
const assert = require('assert'), vm = require('vm'), fs = require('fs'), path = require('path');
const { banco, chamar, teste, fim, novoAluno, enviadas } = require('./_apoio');
const { hojeLocal } = require('../../api/_lib');
const H = fs.readFileSync(path.join(__dirname, '../../index.html'), 'utf8');
const mais = n => { const d = new Date(hojeLocal() + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const ha = dias => new Date(Date.now() - dias * 86400000).toISOString();

// pega funções da página pelo nome (do "function x(" até a chave que fecha, no mesmo recuo)
const funcao = n => { const m = H.match(new RegExp('\\n  function ' + n + '\\([\\s\\S]*?\\n  \\}|\\n  function ' + n + '\\(.*\\}')); assert.ok(m, n); return m[0]; };

async function conta(titulo, discs, prova, token) {
  token = token || await novoAluno();
  const s = (await chamar('edital', { token, corpo: { etapa: 'salvar', titulo, cargo: titulo, data_prova: prova || null, outro_mesmo_assim: true,
    disciplinas: discs.map(nome => ({ nome, topicos: [1, 2].map(k => ({ nome: nome + ' assunto ' + k, horas: 1 })) })) } })).d;
  await chamar('cronograma', { token, corpo: { gerar: true, horas_dia: 2, dias_semana: 7 } });
  const tops = banco.prepare('SELECT t.id, t.nome, d.nome AS disc FROM topicos t JOIN disciplinas d ON d.id = t.disciplina_id WHERE d.edital_id = ? ORDER BY d.ordem, t.ordem').all(s.edital_id);
  return { token, edital: s.edital_id, tops, aluno: banco.prepare('SELECT aluno_id FROM sessoes WHERE token = ?').get(token).aluno_id };
}
const concluir = t => banco.prepare("UPDATE cronograma SET status = 'concluido' WHERE topico_id = ?").run(t.id);
let k = 0;
const gravar = (x, t, frente, venceu, verso = 'v', intervalo = 0) => banco.prepare('INSERT INTO flashcards (id, aluno_id, frente, verso, origem, intervalo_dias, proxima_revisao, criado_em) VALUES (?,?,?,?,?,?,?,?)')
  .run('c' + (++k), x.aluno, frente, verso, t ? 'topico:' + t.id : null, intervalo, ha(venceu), ha(30));
const contagens = async token => {
  const fc = (await chamar('flashcard', { token })).d, b = (await chamar('flashcard', { token, url: '/api/flashcard?tudo=1' })).d;
  return [(await chamar('dashboard', { token })).d.flashcards_devidos, (await chamar('revisao', { token })).d.fc_vencidos,
    (await chamar('aluno', { token })).d.flashcards_devidos, fc.total, b.total, b.todos.filter(c => c.devido).length];
};

(async () => {
  await teste('fila: cartão gravado em dobro aparece uma vez, e os do mesmo assunto vêm juntos', async () => {
    const x = await conta('A', ['Português', 'Direito']); x.tops.forEach(concluir);
    // datas alternadas de propósito: pela data pura, a fila pularia de uma disciplina para outra
    [1, 2, 3].forEach(i => x.tops.forEach((t, j) => gravar(x, t, t.nome + ' pergunta ' + i, 20 - i * 4 - j)));
    gravar(x, x.tops[0], x.tops[0].nome + ' pergunta 1', 2);
    gravar(x, x.tops[0], ' ' + x.tops[0].nome.toUpperCase() + '  Pergunta 2', 2, 'outra resposta');
    const f = (await chamar('flashcard', { token: x.token })).d.devidos;
    assert.equal(f.length, 12);
    assert.equal(new Set(f.map(c => c.frente.toLowerCase().trim())).size, 12);
    const trocas = campo => f.filter((c, i) => i && c[campo] !== f[i - 1][campo]).length;
    assert.equal(trocas('disciplina'), 1); assert.equal(trocas('topico'), 3);
    assert.deepEqual(await contagens(x.token), [12, 12, 12, 12, 12, 12]);
  });
  await teste('fila: revisar vale para as cópias do cartão', async () => {
    const x = await conta('B', ['Português']); concluir(x.tops[0]);
    gravar(x, x.tops[0], 'crase', 3); gravar(x, x.tops[0], 'crase', 2); gravar(x, x.tops[0], 'outro', 1);
    const f = (await chamar('flashcard', { token: x.token })).d.devidos;
    await chamar('flashcard', { token: x.token, corpo: { revisar: f.find(c => c.frente === 'crase').id, nota: 2 } });
    assert.deepEqual((await chamar('flashcard', { token: x.token })).d.devidos.map(c => c.frente), ['outro']);
    // cópia antiga nunca revisada não traz de volta o cartão que já foi revisado
    gravar(x, x.tops[0], 'crase', 9);
    assert.deepEqual((await chamar('flashcard', { token: x.token })).d.devidos.map(c => c.frente), ['outro']);
  });
  await teste('fila: só o edital em estudo; trocar de edital traz os dele', async () => {
    const x = await conta('C', ['Português']); concluir(x.tops[0]); gravar(x, x.tops[0], 'do primeiro', 1); gravar(x, null, 'criado por mim', 1);
    const y = await conta('D', ['Química'], null, x.token); concluir(y.tops[0]); gravar(x, y.tops[0], 'do segundo', 1);
    const frentes = async () => (await chamar('flashcard', { token: x.token })).d.devidos.map(c => c.frente).sort();
    assert.deepEqual(await frentes(), ['criado por mim', 'do segundo']);
    assert.deepEqual(await contagens(x.token), [2, 2, 2, 2, 2, 2]);
    await chamar('editais', { token: x.token, corpo: { ativar: x.edital } });
    assert.deepEqual(await frentes(), ['criado por mim', 'do primeiro']);
  });
  await teste('gravar: pedidos ao mesmo tempo não dobram, parte 2 entra e aula refeita não soma', async () => {
    const x = await conta('E', ['Português']), t = x.tops[0], n = () => banco.prepare('SELECT COUNT(*) n FROM flashcards WHERE aluno_id = ?').get(x.aluno).n;
    const lote = p => [1, 2, 3].map(i => ({ frente: p + i, verso: 'v' })), manda = extra => chamar('flashcard', { token: x.token, corpo: Object.assign({ topico_id: t.id }, extra) });
    await Promise.all([1, 2, 3].map(() => manda({ lote: lote('a') }))); assert.equal(n(), 3);
    await manda({ lote: lote('refeita') }); assert.equal(n(), 3);
    await manda({ lote: lote('parte2-'), partes: 2 }); assert.equal(n(), 6);
    await manda({ lote: lote('extra'), mais: true }); assert.equal(n(), 9);
    for (let i = 0; i < 2; i++) await manda({ frente: 'minha dúvida', verso: 'r', topico_id: undefined }); assert.equal(n(), 10);
  });
  await teste('contadores: dose de 20 com o total ao lado, norma local fora de todos, lembrete igual', async () => {
    const x = await conta('F', ['Português', 'Lei Orgânica do Município']); x.tops.forEach(concluir);
    for (let i = 0; i < 25; i++) gravar(x, x.tops[0], 'p' + i, 1);
    gravar(x, x.tops[2], 'norma local', 1);
    const c = await contagens(x.token); assert.deepEqual(c, [25, 25, 25, 25, 25, 25]);
    assert.equal((await chamar('flashcard', { token: x.token })).d.devidos.length, 20);
    process.env.VAPID_PUBLIC_KEY = 'x'; process.env.VAPID_PRIVATE_KEY = 'y';
    const inscricao = { endpoint: 'https://push.test/f', keys: { p256dh: 'a', auth: 'b' } };
    await chamar('push', { token: x.token, corpo: { acao: 'salvar', inscricao } });
    await chamar('push', { token: x.token, corpo: { acao: 'teste', tipo: 'revisao', inscricao } });
    assert.match(enviadas[enviadas.length - 1].body, /25 cartões vencidos/);
    const q = vm.runInNewContext(funcao('qtdCartoes') + '; qtdCartoes');
    assert.deepEqual([1, 20, 25].map(q), ['1 cartão', '20 cartões', '20 de 25 cartões']);
  });
  await teste('caderno: o botão diz o mesmo número da lista, e o selo acompanha a questão', async () => {
    const x = await conta('G', ['Português']), t = x.tops[0], Q = n => ({ enunciado: 'Afirmação ' + n + ' sobre concordância.', gabarito: true, comentario: 'ok' });
    banco.prepare('INSERT INTO conteudos (topico_id, json, criado_em) VALUES (?,?,?)').run(t.id, JSON.stringify({ conferido_em: '2026-12-20', gabarito_v: 2, questoes: [Q(1)], questoes_me: [] }), '2026-12-20');
    for (const n of [1, 2]) await chamar('revisao', { token: x.token, corpo: { erro: { topico_id: t.id, parte: 1, partes: 1, questao: Q(n) } } });
    banco.prepare("INSERT INTO erros (id, aluno_id, edital_id, topico_id, parte, partes, chave, questao, proxima, criado_em, atualizado_em) VALUES ('outro',?,'outro-edital',NULL,1,1,'zz','{}',?,'x','x')").run(x.aluno, mais(0));
    banco.prepare('UPDATE erros SET proxima = ? WHERE aluno_id = ?').run(mais(0), x.aluno);
    const lista = (await chamar('revisao', { token: x.token, url: '/api/revisao?caderno=1' })).d.erros, r = (await chamar('revisao', { token: x.token })).d;
    assert.equal(lista.length, 2); assert.deepEqual(r.caderno, { total: 2, ativos: 2 }); assert.equal(r.erros_vencidos, 2);
    const selos = l => l.map(e => [(e.questao || e).enunciado.slice(10, 11), e.conferida]).sort().join();
    assert.equal(selos(lista), '1,true,2,false'); assert.equal(selos(r.questoes), '1,true,2,false');
  });

  await teste('cronograma: o que não cabe até a prova vem marcado e fica sem data na tela e no PDF', async () => {
    const x = await conta('H', ['Português', 'Direito', 'Química', 'Física'], mais(3));
    const d = (await chamar('cronograma', { token: x.token })).d, fora = d.itens.filter(i => i.fora_da_prova);
    assert.ok(fora.length > 0 && fora.length < d.itens.length); assert.equal(fora.length, d.cobertura.fora);
    const js = { esc: String, fmtHoras: h => h + ' h', PAL: ['a'], hojeDia: hojeLocal, itemAtivo: () => null };
    const tela = vm.runInNewContext(['diaDaAula', 'semDataDepoisDaProva', 'htmlPorDia'].map(funcao).join('\n') + '; ({ s: semDataDepoisDaProva, h: htmlPorDia })', js);
    const itens = tela.s(d).itens;
    assert.ok(itens.every(i => i.fora_da_prova ? i.data === null : i.data < mais(3)));
    const html = tela.h(itens);
    assert.ok(html.includes('Não cabem até a prova') && html.includes(fora.length + (fora.length === 1 ? ' sessão' : ' sessões')));
    for (const i of itens) assert.ok(html.includes(i.cron_id), 'sumiu aula');
    assert.ok(/fora_da_prova; \}\)\.length;\n\n    if\(logo\)/.test(H));
  });
  await teste('cronograma: sem prova, ou com a prova já passada, todas têm data', async () => {
    for (const p of [null, mais(-5)]) {
      const x = await conta('I' + p, ['Português'], p);
      assert.ok((await chamar('cronograma', { token: x.token })).d.itens.every(i => !i.fora_da_prova && i.data));
    }
  });
  await teste('cronograma: aumentou as horas, a aula de depois da prova volta para antes dela', async () => {
    const x = await conta('J', ['Português', 'Direito', 'Química', 'Física'], mais(3));
    const fora = async () => (await chamar('cronograma', { token: x.token })).d.itens.filter(i => i.fora_da_prova).length;
    const antes = await fora(); assert.ok(antes > 0); assert.equal(await fora(), antes);
    assert.equal((await chamar('cronograma', { token: x.token })).d.replano, null);
    await chamar('aluno', { token: x.token, corpo: { horas_dia: 4, dias_semana: 7 } });
    assert.equal(await fora(), 0);
  });

  // ---------- tela, com as funções da própria página ----------
  function pagina() {
    const els = {}, pedidos = [], adiados = [];
    const el = id => els[id] = els[id] || { id, style: {}, textContent: '', innerHTML: '', c: new Set(),
      classList: { add(c) { els[id].c.add(c); }, remove(c) { els[id].c.delete(c); }, contains: c => els[id].c.has(c), toggle(c, v) { v ? els[id].c.add(c) : els[id].c.delete(c); } },
      getBoundingClientRect: () => ({ height: 50, top: 100, bottom: 150 }) };
    const corpo = el('body');
    const ctx = { $: el, document: { body: corpo }, innerHeight: 800, API: 1, TOKEN: 't', carregarRevisao() {}, clearTimeout() {}, CONT_DONO: 'um', FEITOS: {}, fcs: [], fcLabels: [], toast() {}, evento() {}, carregarReal() {},
      itemAtivo: () => ({ topico_id: 'T' }), setTimeout: f => adiados.push(f),
      apiFetch: (u, c) => { pedidos.push(c || u); return { then(f) { ctx.chegou = f; return { then(g) { ctx.dados = g; return { catch() {} }; }, catch() {} }; }, catch() {} }; } };
    vm.createContext(ctx);
    const vars = H.match(/\n  var fcI = 0, FC_MODO[^\n]*/)[0] + H.match(/\n  var FC_AVAL = \{\};/)[0] + H.match(/\n  var FC_SAIU[^\n]*/)[0];
    vm.runInContext(vars + ['treinarFeito', 'semMd', 'qtdCartoes', 'cartoesDaAula', 'recontarCartoes', 'fcHoje', 'fcModo', 'fcMostra', 'fcNext', 'aplicarFlashcards', 'esperaPilula'].map(funcao).join('\n'), ctx);
    return { ctx, el, pedidos, passar: () => { while (adiados.length) adiados.shift()(); } };
  }
  const aula = { conferido_em: 'x', flashcards: ['a', 'b', 'c'].map(f => ({ frente: f, verso: f + '!' })) };
  await teste('tela: a conferência chega no meio do treino e o cartão avaliado não volta', () => {
    const p = pagina(); p.ctx.aplicarFlashcards(aula); assert.equal(p.el('fcF').textContent, 'a');
    p.ctx.fcNext(2); p.ctx.fcNext(2);          // toque dobrado conta uma vez
    p.passar(); assert.equal(p.el('fcF').textContent, 'b');
    p.ctx.aplicarFlashcards(aula);
    assert.deepEqual(Array.from(p.ctx.fcs, c => c[0]), ['b', 'c']);
    assert.equal(p.pedidos.filter(x => x.revisar_frente).length, 1);
  });
  await teste('tela: a aula que chega durante a revisão não mistura as duas filas', () => {
    const p = pagina(); p.ctx.aplicarFlashcards(aula); p.ctx.fcModo('revisao');
    p.ctx.dados({ total: 1, devidos: [{ id: 'r1', frente: 'velho', verso: 'v', topico: 'Crase', disciplina: 'Português' }] });
    assert.equal(p.el('fcDe').textContent, 'Português · Crase');
    p.ctx.aplicarFlashcards(aula); assert.equal(p.el('fcF').textContent, 'velho');
    p.ctx.fcNext(1); assert.equal(p.pedidos[p.pedidos.length - 1].revisar, 'r1');
    // pediu a revisão e voltou para "hoje" antes de ela chegar
    const q = pagina(); q.ctx.aplicarFlashcards(aula); q.ctx.fcModo('revisao'); const chega = q.ctx.dados; q.ctx.fcModo('hoje');
    chega({ total: 1, devidos: [{ id: 'r1', frente: 'velho', verso: 'v' }] });
    assert.equal(q.el('fcF').textContent, 'a'); assert.equal(q.ctx.fcs.length, 3);
  });
  await teste('tela: a porcentagem da espera aparece por cima da janela de cartões', () => {
    const p = pagina(), caixa = p.el('esperaAula');
    p.ctx.esperaPilula(caixa, '20%'); assert.equal(p.el('esperaPil').style.display, 'none');
    p.el('body').c.add('pc-aberto'); p.ctx.esperaPilula(caixa, '20%'); assert.equal(p.el('esperaPil').style.display, 'block');
    p.el('body').c.clear(); p.el('revModal').c.add('open'); p.ctx.esperaPilula(caixa, '20%'); assert.equal(p.el('esperaPil').style.display, 'block');
    const z = (css, re) => Number(css.match(re)[1]);
    assert.ok(z(H, /\.espera-pil\{[^}]*z-index:(\d+)/) > z(fs.readFileSync(path.join(__dirname, '../../css/cartoes.css'), 'utf8'), /#pc\{[^}]*z-index:(\d+)/));
  });
  await teste('tela: cartão com as duas faces protegidas também no Safari', () => {
    assert.ok(/-webkit-backface-visibility:hidden/.test(H) && /-webkit-transform-style:preserve-3d/.test(H));
    assert.ok(H.includes('.fc.flip .fc-f, .fc:not(.flip) .fc-b{visibility:hidden}'));
  });
  await teste('fila: negrito, aspas e ponto final não fazem outro cartão, acento e sinal do meio fazem', async () => {
    const x = await conta('K', ['Português']); concluir(x.tops[0]);
    gravar(x, x.tops[0], 'O que é **dolo**?', 3); gravar(x, x.tops[0], 'O que é "dolo"', 2, 'v.');
    gravar(x, x.tops[0], 'por ou pôr', 1); gravar(x, x.tops[0], 'pôr ou por', 1);
    const f = (await chamar('flashcard', { token: x.token })).d.devidos; assert.equal(f.length, 3);
    await chamar('flashcard', { token: x.token, corpo: { revisar: f.find(c => /dolo/.test(c.frente)).id, nota: 2 } });
    assert.deepEqual(await contagens(x.token).then(c => c.slice(0, 4)), [2, 2, 2, 2]);
    assert.equal(banco.prepare("SELECT COUNT(*) n FROM flashcards WHERE aluno_id = ? AND intervalo_dias > 0").get(x.aluno).n, 2);
  });
  await teste('tela: pergunta repetida na aula aparece uma vez, e avaliar atualiza os contadores', () => {
    const p = pagina(); p.ctx.aplicarFlashcards({ conferido_em: 'x', flashcards: ['a', '**A**?', 'b'].map(f => ({ frente: f, verso: 'v' })) });
    assert.deepEqual(Array.from(p.ctx.fcs, c => c[0]), ['a', 'b']);
    p.ctx.fcNext(2); assert.equal(p.ctx.chegou, p.ctx.recontarCartoes);
  });
  await teste('tela: o último cartão da dose só recarrega a tela depois de gravado', () => {
    const p = pagina(); let recargas = 0; p.ctx.carregarReal = () => recargas++;
    p.ctx.fcModo('revisao'); p.ctx.dados({ total: 1, devidos: [{ id: 'r1', frente: 'x', verso: 'v' }] });
    p.ctx.fcNext(2); assert.equal(recargas, 0); p.ctx.chegou(); assert.equal(recargas, 1);
  });
  await teste('app aberto: versão nova recarrega só quem ficou fora e está parado; o resto vê o aviso', async () => {
    const abrir = async ({ fora, ocupado, etiqueta = 'b' }) => {
      const aviso = { style: { display: 'none' } }; let recarregou = 0, atual = '"a"';
      const c = { $: () => aviso, algoEmAndamento: () => !!ocupado, sessionStorage: { getItem: () => null, setItem() {} }, location: { reload: () => recarregou++ }, Date,
        fetch: async (u, o) => { assert.equal(o.method, 'HEAD'); return { ok: true, headers: { get: () => atual } }; } };
      vm.createContext(c);
      vm.runInContext(H.match(/\n  var PAGINA = [^\n]*/)[0] + ['etiquetaDaPagina', 'conferirVersao', 'recarregarPagina'].map(funcao).join('\n'), c);
      const espera = () => new Promise(r => setTimeout(r, 5));
      c.conferirVersao(); await espera();
      atual = 'W/"' + etiqueta + '"'; c.PAGINA.vista = 0; c.PAGINA.saiu = Date.now() - fora * 60000; c.conferirVersao(); await espera();
      return [recarregou, aviso.style.display];
    };
    assert.deepEqual(await abrir({ fora: 40 }), [1, 'none']);
    assert.deepEqual(await abrir({ fora: 40, ocupado: true }), [0, 'flex']);
    assert.deepEqual(await abrir({ fora: 1 }), [0, 'flex']);
    assert.deepEqual(await abrir({ fora: 40, etiqueta: 'a' }), [0, 'none']);
  });
  await teste('app aberto: a troca da v9 recarrega só a página em segundo plano, e só uma vez', async () => {
    const rodar = async caches0 => {
      const ouvintes = {}, foram = [];
      const j = (visibilityState, url) => ({ visibilityState, url, navigate: async u => foram.push(u) });
      const self = { addEventListener: (n, f) => ouvintes[n] = f, clients: { claim: async () => {}, matchAll: async () => [j('hidden', 'fundo'), j('visible', 'em uso')] } };
      vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../sw.js'), 'utf8'), { self, caches: { keys: async () => caches0, delete: async () => {} }, location: {}, URL });
      let fim; ouvintes.activate({ waitUntil: p => fim = p }); await fim; await new Promise(r => setTimeout(r, 5));
      return foram;
    };
    assert.deepEqual(await rodar(['persisteia-v9', 'persisteia-v10']), ['fundo']);
    assert.deepEqual(await rodar(['persisteia-v10']), []); assert.deepEqual(await rodar(['persisteia-api']), []);
  });
  await teste('selo: questão sem conferência diz isso, no caderno e na revisão', () => {
    assert.equal(H.split('SELO_Q : SEM_SELO_Q').length, 3);
  });
  fim();
})();
