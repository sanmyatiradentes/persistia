// Reteste de 29/12/2026: parte sem título próprio, texto-base repetido, nome igual sem distinção e "42% do edital".
const assert = require('assert'), vm = require('vm'), fs = require('fs'), path = require('path');
const { banco, chamar, teste, fim, novoAluno } = require('./_apoio');
const L = require('../../api/_lib');
let ia = async () => { throw new Error('sem IA'); };
const pedidos = [];
L.chamarGemini = async (sis, pedido, ...r) => { pedidos.push(sis + '\n' + pedido); return JSON.stringify(await ia(sis, pedido, ...r)); };
const { titulosDasPartes } = require('../../api/_partes'), S = require('../../api/_semelhanca');
const H = fs.readFileSync(path.join(__dirname, '../../index.html'), 'utf8');
// uma função da página, inteira
const funcao = nome => { const i = H.indexOf('\n  function ' + nome + '('), l = H.slice(i + 1, H.indexOf('\n', i + 1)); assert.ok(i > 0, nome); return /\}\s*$/.test(l) ? l : H.slice(i, H.indexOf('\n  }', i) + 4); };
const pagina = (nomes, extra) => { const c = vm.createContext(Object.assign({ esc: x => String(x == null ? '' : x).replace(/&/g, '&amp;').replace(/</g, '&lt;'), PAL: ['#000'], hojeDia: L.hojeLocal, itemAtivo: () => null, fmtData: x => x }, extra)); vm.runInContext(nomes.map(funcao).join('\n'), c); return c; };
const mais = n => { const d = new Date(L.hojeLocal() + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const semTags = h => h.replace(/<[^>]+>/g, '');

const RESUMO = ('Frase completa sobre o assunto da aula de hoje. '.repeat(8) + '\n').repeat(4).trim();
const guardar = (chave, p) => banco.prepare('INSERT OR REPLACE INTO conteudos (topico_id, json, criado_em) VALUES (?,?,?)').run(chave, JSON.stringify(p), '2026-12-29');
async function plano(disciplinas, prova, horas = 2, dias = 7) {
  const token = await novoAluno(), pedir = (rota, corpo, url) => chamar(rota, { token, corpo, url });
  const e = await pedir('edital', { etapa: 'salvar', titulo: 'Concurso ' + Math.random(), cargo: 'Técnico', data_prova: prova || null, disciplinas });
  assert.equal(e.s, 200, JSON.stringify(e.d));
  const g = (await pedir('cronograma', { gerar: true, horas_dia: horas, dias_semana: dias })).d; assert.ok(g.ok);
  return { pedir, g, ver: async () => (await pedir('cronograma')).d };
}
// textos-base bem diferentes entre si
const TEMAS = ['feira', 'vacina', 'metro', 'biblioteca', 'enchente', 'futebol', 'museu', 'colheita', 'orquestra', 'aeroporto'];
const texto = k => `A crônica sobre ${TEMAS[k]} abre assim. ` + Array.from({ length: 70 }, (_, i) => TEMAS[k] + 'abcdefghij'[i % 10] + 'klmnopq'[i % 7]).join(' ') + '. Fim.';
const Q = (t, item) => ({ enunciado: 'Texto: ' + t + '\n\nItem: ' + item, gabarito: true, comentario: 'ok' });

(async () => {
  await teste('título da parte: subtítulo; se é o do assunto ou o da outra parte, o que a aula já tem; sem aula, nenhum', () => {
    const t = l => titulosDasPartes('3.1 Atos administrativos', l);
    assert.deepEqual(t([{ subtitulo: 'Conceito e requisitos' }, { subtitulo: 'Anulação e revogação.' }, null]), ['Conceito e requisitos', 'Anulação e revogação', null]);
    assert.deepEqual(t([{ subtitulo: 'Conceito' }, { subtitulo: 'conceito', resumo: '## Vícios do ato\n\nTexto' }]), ['Conceito', 'Vícios do ato']);
    assert.deepEqual(t([null, { subtitulo: 'Atos administrativos - parte 2', resumo: RESUMO, mapa: { centro: 'Atos administrativos', ramos: [{ titulo: 'Anulação' }, { titulo: 'Convalidação' }] } }]), [null, 'Anulação e Convalidação']);
    assert.deepEqual(t([{ subtitulo: 'Parte 1: Conceito' }, { subtitulo: 'Atos administrativos' }]), ['Conceito', null]);
  });

  await teste('título da parte igual no plano, na aula, na Biblioteca e na revisão; a parte não escrita não ganha título', async () => {
    const x = await plano([{ nome: 'Direito Administrativo', topicos: [{ nome: 'Atos administrativos', horas: 6 }] }]);
    const id = (await x.ver()).itens[0].topico_id;
    const aula = (parte, extra) => Object.assign({ resumo: RESUMO, topico: 'Atos administrativos', disciplina: 'Direito Administrativo', parte, partes: 3, subtitulo: 'Conceito e requisitos', questoes: [], questoes_me: [], conferido_em: '2026-12-29', gabarito_v: 2 }, extra);
    guardar(id + ':1/3', aula(1)); guardar(id + ':2/3', aula(2, { mapa: { centro: 'Atos administrativos', ramos: [{ titulo: 'Anulação', itens: [] }, { titulo: 'Revogação', itens: [] }] } }));
    const d = await x.ver();
    assert.deepEqual(d.itens.map(i => [i.parte, i.subtitulo]), [[1, 'Conceito e requisitos'], [2, 'Anulação e Revogação'], [3, undefined]]);
    assert.equal(d.hoje.subtitulo, 'Conceito e requisitos');
    assert.deepEqual((await x.pedir('biblioteca')).d.assuntos.map(a => a.subtitulo), ['Conceito e requisitos', 'Anulação e Revogação']);
    assert.equal((await x.pedir('conteudo', null, `/api/conteudo?topico_id=${id}&parte=2`)).d.subtitulo, 'Anulação e Revogação');
    assert.equal(JSON.parse(banco.prepare('SELECT json FROM conteudos WHERE topico_id = ?').get(id + ':2/3').json).subtitulo, 'Conceito e requisitos', 'o gravado não muda');
    // a aula que falta é pedida à IA sabendo do que as outras tratam
    ia = async () => ({ subtitulo: 'Convalidação', resumo: RESUMO, explicacao_simples: 'ok.' }); pedidos.length = 0;
    assert.equal((await x.pedir('conteudo', null, `/api/conteudo?topico_id=${id}&parte=3&bloco=texto`)).d.subtitulo, 'Convalidação');
    assert.ok(pedidos.length === 1 && pedidos[0].includes('O bloco 1 já foi escrito e trata de "Conceito e requisitos"') && pedidos[0].includes('trata de "Anulação e Revogação"'));
    const c = pagina(['diaDaAula', 'qualAula', 'rotuloAula']);
    assert.equal(c.qualAula(d.itens[1]), ' · parte 2 de 3: Anulação e Revogação'); assert.equal(c.qualAula(d.itens[2]), ' · parte 3 de 3');
  });

  await teste('Leitor e questões mostram o título da parte assim que a aula chega', () => {
    const el = {}, c = pagina(['diaDaAula', 'qualAula', 'parteDaAula', 'pintarParte', 'tituloDaParte'], { $: id => el[id] = el[id] || {}, fmtHoras: h => h + ' h', rotuloConcluir() {}, pintarGuia() {}, desenharAulasDoDia() {}, PLANO_ITENS: [],
      AULA: { topico_id: 't', topico: 'Atos', disciplina: 'Direito', parte: 2, partes: 3, horas: 2 }, REAL: { itens: [{ topico_id: 't', parte: 1 }, { topico_id: 't', parte: 2 }] } });
    c.pintarParte(c.AULA); assert.equal(el.lParte.textContent, 'parte 2 de 3 · ');
    c.tituloDaParte({ parte: 1, partes: 3, subtitulo: 'De outra parte' }); assert.equal(el.lParte.textContent, 'parte 2 de 3 · ');
    c.tituloDaParte({ parte: 2, partes: 3, subtitulo: 'Anulação' });
    assert.equal(el.lParte.textContent, 'parte 2 de 3: Anulação · '); assert.equal(el.hdrAssuntoSub.textContent, 'Direito · parte 2 de 3: Anulação · 2 h');
    assert.deepEqual(c.REAL.itens.map(i => i.subtitulo), [undefined, 'Anulação']);
  });

  await teste('duas perguntas sobre o mesmo texto são duas questões; a mesma pergunta sobre outro texto também', () => {
    const l = [Q(texto(0), 'O autor critica o preço das frutas.'), Q(texto(0), 'O narrador compara a feira antiga com a atual.'), Q(texto(1), 'O autor critica o preço das frutas.'), Q(texto(0), 'O autor critica o preço das frutas.')];
    assert.equal(S.semRepetidosNaAula({ questoes: l }).questoes.length, 3);
    assert.ok(S.marcarParecidas(l.slice(0, 3)).every(q => !q.parecida));
    assert.ok(S.mesmoTexto(texto(0), texto(0).replace('abre', 'começa')) && !S.mesmoTexto(texto(0), texto(1)));
  });

  const leitura = async () => { const x = await plano([{ nome: 'Língua Portuguesa', topicos: [{ nome: 'Interpretação de textos ' + Math.random(), horas: 2 }] }]); return Object.assign(x, { id: (await x.ver()).itens[0].topico_id }); };
  await teste('gerar a aula: pede textos em número certo, refaz se vierem repetidos e junta o que ainda repetir', async () => {
    const x = await leitura(); let n = 0; pedidos.length = 0;
    guardar(x.id + '::texto', { resumo: RESUMO });
    const itens = l => l.map((t, i) => ({ texto: t, enunciado: 'Afirmação de número ' + TEMAS[i] + '.', gabarito: true, comentario: 'ok' }));
    ia = async () => ++n === 1 ? { textos_base: [texto(0), texto(0), texto(0)], questoes: itens([0, 1, 2]), questoes_me: [], flashcards: [], feynman: [] }
      : { textos_base: [texto(0), texto(1), texto(2), texto(3), texto(0)], questoes: itens([0, 1, 2, 3, 4]), questoes_me: [], flashcards: [], feynman: [] };
    await x.pedir('conteudo', null, `/api/conteudo?topico_id=${x.id}&bloco=pratica`);
    assert.equal(n, 2); assert.match(pedidos[0], /7 textos, cada um/); assert.match(pedidos[1], /repetidos ou poucos/);
    const qs = JSON.parse(banco.prepare('SELECT json FROM conteudos WHERE topico_id = ?').get(x.id + '::pratica').json).questoes;
    assert.deepEqual(qs.map(q => S.textoBase(q.enunciado).base), [0, 1, 2, 3, 0].map(texto));
  });
  await teste('mais questões: texto já usado na aula ou repetido no lote é descartado antes da conferência', async () => {
    const x = await leitura();
    guardar(x.id, { resumo: RESUMO, questoes: [Q(texto(0), 'Primeira afirmação sobre a feira.')], questoes_me: [], conferido_em: '2026-12-29', gabarito_v: 2 });
    let volta = 0; pedidos.length = 0;
    ia = async (sis, pedido) => /examinador/.test(sis) ? { itens: Array.from({ length: 16 }, (_, i) => ({ n: i + 1, resposta: 'certo' })) }
      : { itens: (volta++ ? [4] : [0, 1, 1, 2, 3]).map((t, i) => ({ texto_base: texto(t), enunciado: 'Afirmação ' + TEMAS[t] + ' ' + TEMAS[9 - i] + ' do texto.', gabarito: true, comentario: 'ok' })) };
    const r = await x.pedir('mais', { topico_id: x.id, parte: 1, partes: 1, tipo: 'questoes' });
    assert.equal(r.s, 200, JSON.stringify(r.d));
    assert.deepEqual(r.d.novos.map(q => S.textoBase(q.enunciado).base), [1, 2, 3, 4].map(texto));
    const pede = pedidos.filter(p => /Textos-base já usados/.test(p)); assert.ok(pede[0].includes('A crônica sobre feira') && pede[1].includes('A crônica sobre vacina'));
  });
  await teste('tela: o texto sai inteiro uma vez; as outras dizem qual questão e deixam abrir', () => {
    const c = pagina(['textoBase', 'mesmoTextoDe', 'enunciadoHtml']), l = [Q(texto(0), 'Item um.'), Q(texto(1), 'Item dois.'), Q(texto(0), 'Item três.'), { enunciado: 'Sem texto.' }];
    const h = l.map((_, i) => c.enunciadoHtml(l, i, 0));
    assert.ok(!h[0].includes('<details') && h[0].includes(texto(0)) && !h[1].includes('<details') && !h[3].includes('<details'));
    assert.match(h[2], /<summary>Mesmo texto da questão 1 · ver o texto<\/summary>/); assert.ok(h[2].includes(texto(0)) && h[2].endsWith('<p class="q-enun">Item três.</p>'));
    assert.ok(!c.enunciadoHtml(l, 2, 1).includes('<details'), 'a primeira não está na tela: o texto vem inteiro');
    for (const q of l) assert.equal(JSON.stringify(c.textoBase(q)), JSON.stringify(S.textoBase(q.enunciado)));
    assert.match(S.umTextoPorVez(l)[2].enunciado, /^\(Mesmo texto da questão 1\.\) Item três\.$/);
    assert.ok(!/q-enun">' \+ esc\((?:me\[q\]|qz\[i\]|q)\.enunciado/.test(H), 'toda questão passa por enunciadoHtml');
  });

  await teste('cronograma: nenhuma linha igual a outra, com parte, dia e o mesmo nome em duas disciplinas; horas conservadas', async () => {
    const ds = [{ nome: 'Direito Penal', topicos: [{ nome: 'Princípios', horas: 4 }, { nome: 'Crimes', horas: 2 }] }, { nome: 'Direito Civil', topicos: [{ nome: '1. Princípios', horas: 4 }, { nome: 'Contratos', horas: 2 }] }];
    const x = await plano(ds, mais(5)); await x.pedir('aluno', { horas_dia: 1 });
    const d = await x.ver();
    assert.equal(d.resumo.horas_totais, 12); assert.equal(d.cobertura.horas_totais, 12); assert.equal(d.resumo.assuntos, 4);
    assert.ok(d.itens.filter(i => /Princípios/.test(i.topico)).every(i => i.homonimo) && d.itens.filter(i => !/Princípios/.test(i.topico)).every(i => !i.homonimo));
    const c = pagina(['diaDaAula', 'qualAula', 'rotuloAula', 'htmlPorDia', 'fmtHoras']), unicas = l => assert.equal(new Set(l).size, d.itens.length);
    unicas(d.itens.map(i => i.topico.replace(/^1\. /, '') + c.qualAula(i, true)));
    d.itens.forEach(i => { if (i.fora_da_prova) i.data = null; });   // como a tela recebe
    const h = c.htmlPorDia(d.itens);
    unicas([...h.matchAll(/<span class="an">([\s\S]*?)<\/button>/g)].map(m => semTags(m[1])));
    assert.match(semTags(h), /Princípios · parte 1 de 2 · dia 1 de 2 · Direito Penal/);   // o resumo do dia não mostra a disciplina
    for (const i of ['recentes', 'proximos', 'dia_de_hoje']) for (const r of d[i]) assert.ok(r.partes >= 1 && ('subtitulo' in r), i);
  });

  await teste('o que cabe: assuntos somam o total, horas não incham, e a saída sugerida faz caber', async () => {
    const x = await plano([{ nome: 'Direito', topicos: ['Posse', 'Dolo', 'Culpa', 'Prazo', 'Multa', 'Fiança', 'Penhor'].map(nome => ({ nome, horas: 3 })) }], mais(12), 2, 5);
    const c = (await x.ver()).cobertura;
    assert.equal(c.assuntos, 7); assert.equal(c.assuntos_dentro + c.assuntos_fora, 7); assert.ok(c.assuntos_fora > 0 && c.fora > 0);
    assert.equal(c.horas_totais, 21); assert.equal(Math.round((c.horas_dentro + c.horas_fora) * 10) / 10, 21);
    assert.equal(c.exemplos_fora.reduce((n, e) => n + e.sessoes_fora, 0), c.fora);
    assert.equal(c.percentual, Math.floor(c.horas_dentro / 21 * 100));
    assert.ok(c.horas_dia_que_cabe > 2);
    const g = (await x.pedir('cronograma', { gerar: true, horas_dia: c.horas_dia_que_cabe, dias_semana: 5 })).d; assert.equal(g.cobertura.fora, 0);
    // e o outro caminho, com as mesmas horas
    const y = await plano([{ nome: 'Direito', topicos: ['Posse', 'Dolo', 'Culpa', 'Prazo'].map(nome => ({ nome, horas: 2 })) }], mais(7), 2, 2), cy = (await y.ver()).cobertura;
    assert.ok(cy.fora > 0 && cy.dias_semana_que_cabe > 2);
    assert.equal((await y.pedir('cronograma', { gerar: true, horas_dia: 2, dias_semana: cy.dias_semana_que_cabe })).d.cobertura.fora, 0);
  });
  await teste('tela: diz quantos assuntos cabem, o que fazer, e que a porcentagem não é progresso', () => {
    const c = pagina(['fmtHoras', 'plural', 'quantoCabe', 'textoCaberia', 'textoDaProjecao']);
    const cob = { tem_prova: true, assuntos: 60, assuntos_dentro: 20, assuntos_fora: 40, sessoes: 150, fora: 91, percentual: 42, horas_dentro: 63, horas_totais: 150, horas_fora: 87, horas_dia: 2, horas_dia_que_cabe: 5, dias_semana_que_cabe: null };
    const t = semTags(c.textoDaProjecao({ data_prova: '2027-02-10', resumo: {}, cobertura: cob }, 40));
    assert.match(t, /cabem 20 de 60 assuntos\. Os outros 40 não cabem inteiros: 91 sessões ficam sem data\./);
    assert.match(t, /42% das horas do edital\)\. Não é o quanto você já estudou\./); assert.match(t, /seriam 5 h por dia nos mesmos dias de estudo\./);
    assert.match(semTags(c.textoCaberia(Object.assign({}, cob, { dias_semana_que_cabe: 7 }), 40)), /5 h por dia nos mesmos dias de estudo ou 7 dias por semana com as mesmas horas/);
    assert.match(c.textoCaberia(Object.assign({}, cob, { horas_dia_que_cabe: null }), 40), /Nem com 14 horas/);
    assert.match(fs.readFileSync(path.join(__dirname, '../../sw.js'), 'utf8'), /persisteia-v(1[89]|[2-9]\d)/);
  });
  fim();
})();
