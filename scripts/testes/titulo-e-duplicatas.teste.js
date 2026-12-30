// Reteste de 28/12/2026, 22h: título diferente entre o Leitor e as questões; assunto repetido no cronograma.
const assert = require('assert'), vm = require('vm'), fs = require('fs'), path = require('path');
const { banco, cliente, chamar, teste, fim, novoAluno } = require('./_apoio');
const R = require('../../api/_repetidos'), P = require('../../api/_plano');
const H = fs.readFileSync(path.join(__dirname, '../../index.html'), 'utf8');
const linha = de => { const i = H.indexOf(de); assert.ok(i >= 0, de); return H.slice(i, H.indexOf('\n', i)); };

(async () => {
  await teste('título: o Leitor e a janela das questões mostram o mesmo nome, inteiro, e a mesma parte', () => {
    const el = {}, c = vm.createContext({ $: id => el[id] = el[id] || {}, String, Number });
    vm.runInContext(["  var API = false, TOKEN = ''", '  var AULA = null;', '  function nomeDaAula()', '  function parteDaAula()'].map(linha).join('\n'), c);
    const mostrar = it => { c.it = it; vm.runInContext(['    AULA = it;', '    ASSUNTO = it.topico', "    $('leitorTitle').textContent = ", "    $('lParte').textContent = ", "    $('vjanSub').textContent = "].map(linha).join('\n'), c); };
    for (const topico of ['Lei nº 8.112/1990 – Regime jurídico dos servidores', 'Atos administrativos — conceito, requisitos e atributos', 'Crase', 'Texto (parte geral) — leitura']) {
      mostrar({ topico, disciplina: 'Direito — Noções', parte: 1, partes: 1 });
      assert.equal(el.leitorTitle.textContent, topico); assert.equal(el.vjanSub.textContent, topico); assert.equal(el.lParte.textContent, '');
      mostrar({ topico, disciplina: 'Direito', parte: 2, partes: 3 });
      assert.equal(el.leitorTitle.textContent, topico); assert.equal(el.lParte.textContent, 'parte 2 de 3 · '); assert.equal(el.vjanSub.textContent, topico + ' · parte 2 de 3');
    }
    assert.ok(!/ASSUNTO[^\n]*\.split\(/.test(H), 'ninguém mais corta o nome no travessão');
  });
  await teste('assunto repetido com outra numeração ou a mesma lei escrita de outro jeito entra uma vez', () => {
    const fora = l => R.assuntosAMais(l.map((nome, i) => ({ id: String(i), nome, disciplina: 'Direito', edital_id: 'e', feitas: 0 }))).size;
    for (const n of ['1. Crase', '1.Crase', '2-Crase', 'a) Crase', 'II - Crase', 'IV. Crase', 'Item 3: Crase', 'Tópico 2 - Crase']) assert.equal(fora([n, 'Crase']), 1, n);
    for (const n of ['Lei 8.112/90', 'Lei n. 8112/1990', 'Lei Federal nº 8.112/1990']) assert.equal(fora(['Lei nº 8.112/1990', n]), 1, n);
    assert.equal(fora(['Lei nº 8.112/1990', 'Lei nº 8.112/1990, arts. 116 a 142', 'Lei nº 8.429/1992', 'Lei Complementar nº 101/2000', 'Lei nº 101/2000', 'Lei estadual nº 8.112/1990',
      'I Guerra Mundial', 'II Guerra Mundial', 'Vitamina C. Fontes', 'Vitamina D. Fontes', '5S na qualidade', 'Qualidade']), 0);
  });

  const montar = async () => {
    const token = await novoAluno(), pedir = (rota, corpo) => chamar(rota, { token, corpo });
    await pedir('edital', { etapa: 'salvar', titulo: 'TJ AM', cargo: 'Técnico', data_prova: null, disciplinas: [{ nome: 'Português', topicos: [{ nome: 'Crase', horas: 2 }, { nome: 'Regência', horas: 2 }] }] });
    await pedir('cronograma', { gerar: true, horas_dia: 2, dias_semana: 7 });
    return { pedir, aluno: banco.prepare('SELECT id FROM alunos ORDER BY rowid DESC LIMIT 1').get().id };
  };
  const conferir = async x => {
    const d = (await x.pedir('cronograma')).d;
    assert.deepEqual([d.resumo.assuntos, d.resumo.total, d.resumo.horas_totais], [2, 8, 4]);
    for (const t of ['Crase', 'Regência']) assert.deepEqual(d.itens.filter(i => i.topico === t).map(i => i.pedaco + '/' + i.pedacos), ['1/4', '2/4', '3/4', '4/4']);
    const v = (await x.pedir('dashboard')).d.cobertura, e = (await x.pedir('editais')).d.editais[0], t = (await P.totaisDosAlunos(cliente))[x.aluno];
    assert.deepEqual([v.total, e.sessoes, t.sessoes, t.horas], [8, 8, 8, 4]);
  };
  await teste('baixou as horas com duas telas abertas: a aula se reparte uma vez só, e cada pedaço diz o dia', async () => {
    const x = await montar();
    await x.pedir('aluno', { horas_dia: 0.5 });
    await Promise.all([1, 2, 3].map(() => x.pedir('cronograma')));
    await conferir(x);
    assert.equal(banco.prepare('SELECT COUNT(*) n FROM cronograma WHERE aluno_id = ?').get(x.aluno).n, 8);
  });
  await teste('plano já gravado com pedaços em dobro: todas as telas mostram uma vez e nada é apagado', async () => {
    const x = await montar();
    await x.pedir('aluno', { horas_dia: 0.5 }); await x.pedir('cronograma');
    // como a versão anterior gravava: ids sorteados, em outros dias
    banco.prepare(`INSERT INTO cronograma (id, aluno_id, edital_id, topico_id, data, ordem, status, parte, partes, horas)
      SELECT substr(id, 1, instr(id, '~')) || 'velho' || ordem, aluno_id, edital_id, topico_id, date(data, '+30 days'), ordem + 100, status, parte, partes, horas FROM cronograma WHERE aluno_id = ? AND instr(id, '~') > 0`).run(x.aluno);
    const n = banco.prepare('SELECT COUNT(*) n FROM cronograma WHERE aluno_id = ?').get(x.aluno).n; assert.equal(n, 14);
    await conferir(x);
    assert.equal(banco.prepare('SELECT COUNT(*) n FROM cronograma WHERE aluno_id = ?').get(x.aluno).n, n);
  });
  await teste('tela: toda lista do plano diz o dia do pedaço', () => {
    const c = vm.createContext({ Number }); vm.runInContext(linha('  function diaDaAula(x)'), c);
    assert.equal(c.diaDaAula({ pedaco: 2, pedacos: 4 }), ' · dia 2 de 4'); assert.equal(c.diaDaAula({}), '');
    // toda lista passa por qualAula ou rotuloAula, que dizem a parte e o dia
    assert.ok(H.split(/(?:qual|rotulo)Aula\((?:x|s|a|e|q|it|prox)\b/).length - 1 >= 20); assert.ok(!/partes \+ '<\/span>'|'\/' \+ \w\.partes/.test(H));
    assert.match(fs.readFileSync(path.join(__dirname, '../../sw.js'), 'utf8'), /persisteia-v(1[6-9]|[2-9]\d)/);
  });
  fim();
})();
