// Teto do dia, data única da prova e edital repetido.
const assert = require('assert');
const { banco, chamar, teste, fim, novoAluno, enviadas } = require('./_apoio');
const { hojeLocal, diasAte, dataValida, editalAtivo, getDb } = require('../../api/_lib');
const P = require('../../api/_plano');

const mais = (n, base) => { const d = new Date((base || hojeLocal()) + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const HOJE = hojeLocal();
const programa = (nd, nt, horas) => Array.from({ length: nd }, (_, i) => ({ nome: 'Disciplina ' + i, questoes: 10 + i,
  topicos: Array.from({ length: nt }, (_, j) => ({ nome: `Assunto ${i}.${j}`, horas: Array.isArray(horas) ? horas[j % horas.length] : horas, incidencia: (i * 3 + j) % 11 })) }));
async function montar({ prova = null, horas = 2, dias = 7, discs = programa(4, 12, [0.5, 1.5, 3, 5, 12]) } = {}) {
  const token = await novoAluno();
  const s = await chamar('edital', { token, corpo: { etapa: 'salvar', titulo: 'Concurso', cargo: 'Perito', data_prova: prova, disciplinas: discs } });
  assert.equal(s.s, 200, JSON.stringify(s));
  const g = await chamar('cronograma', { token, corpo: { gerar: true, horas_dia: horas, dias_semana: dias } });
  assert.equal(g.s, 200, JSON.stringify(g));
  return { token, edital: s.d.edital_id, g: g.d, aluno: banco.prepare('SELECT aluno_id FROM sessoes WHERE token = ?').get(token).aluno_id };
}
// nenhum dia, de hoje em diante, acima do teto; nada no dia da prova; nada em dia sem estudo
function conferir(itens, { horas, dias = 7, prova }) {
  const soma = {};
  for (const i of itens) if (i.data >= HOJE) soma[i.data] = (soma[i.data] || 0) + Number(i.horas);
  for (const d of Object.keys(soma)) {
    assert.ok(soma[d] <= horas + 0.011, `${d} com ${soma[d]} h (teto ${horas})`);
    assert.ok(P.ehDiaDeEstudo(d, dias), d + ' não é dia de estudo');
    assert.notEqual(d, prova, 'sessão no dia da prova');
  }
  assert.ok(itens.filter(i => i.status !== 'concluido').every(i => i.data >= HOJE), 'ficou sessão no passado');
}
const total = itens => Math.round(itens.reduce((n, i) => n + Number(i.horas), 0) * 10) / 10;

(async () => {
  for (const horas of [0.5, 1, 1.5, 2, 3, 8, 14]) for (const dias of [5, 6, 7]) for (const prova of [null, 1, 2, 15, 71, 400]) {
    await teste(`plano novo: ${horas} h, ${dias} dias, prova em ${prova}`, async () => {
      const iso = prova ? mais(prova) : null;
      const x = await montar({ horas, dias, prova: iso });
      const r = (await chamar('cronograma', { token: x.token })).d;
      conferir(r.itens, { horas, dias, prova: iso });
      assert.ok(Math.abs(total(r.itens) - x.g.horas_totais) < 1);
      assert.equal(r.dias_para_prova, prova);
      if (iso) assert.equal(r.cobertura.fora, r.itens.filter(i => i.data > iso).length);
    });
  }

  await teste('refazer e reorganizar nunca apagam o que já foi feito', async () => {
    const x = await montar({ horas: 2, dias: 7, prova: mais(60) });
    const ver = async () => (await chamar('cronograma', { token: x.token })).d;
    for (let i = 0; i < 5; i++) assert.equal((await chamar('cronograma', { token: x.token, corpo: { concluir: (await ver()).hoje.cron_id } })).s, 200);
    const a = await ver(), feitas = a.itens.filter(i => i.status === 'concluido').map(i => i.cron_id).sort(), assuntos = new Set(a.itens.map(i => i.topico_id)).size;
    assert.equal(feitas.length, 5);
    // um toque: muda o ritmo e as datas; as aulas são as mesmas
    const r = await chamar('cronograma', { token: x.token, corpo: { reorganizar: true, horas_dia: 3 } });
    assert.equal(r.s, 200); assert.equal(r.d.horas_dia, 3); assert.equal(r.d.dias_semana, 7);
    const b = await ver(); conferir(b.itens.filter(i => i.status !== 'concluido'), { horas: 3, prova: mais(60) });
    assert.deepEqual(b.itens.map(i => i.cron_id).sort(), a.itens.map(i => i.cron_id).sort());
    const leve = await chamar('cronograma', { token: x.token, corpo: { reorganizar: true, horas_dia: 1, dias_semana: 5 } }); assert.equal(leve.d.dias_semana, 5);
    const c = await ver(); conferir(c.itens.filter(i => i.status !== 'concluido'), { horas: 1, dias: 5, prova: mais(60) });
    assert.ok(Math.abs(total(c.itens) - total(a.itens)) < 1);   // pedaços arredondados
    // aula começada (só o Ler feito) também fica como estava
    const meio = c.hoje, nomeMeio = meio.topico + (Number(meio.partes) > 1 ? ' (parte ' + meio.parte + ')' : '') + ' — ' + meio.disciplina;
    assert.equal((await chamar('evento', { token: x.token, corpo: { tipo: 'leitura_teoria', assunto: nomeMeio, verbo: 'ler', status: 'concluido' } })).s, 200);
    // refazer pela ordem do edital: as concluídas ficam, nenhum assunto some nem se repete
    for (let k = 0; k < 2; k++) {
      const g = await chamar('cronograma', { token: x.token, corpo: { gerar: true, horas_dia: 2, dias_semana: 7, ordem_estudo: k ? 'prioridade' : 'edital' } }); assert.equal(g.s, 200, JSON.stringify(g));
      const d = await ver(); conferir(d.itens.filter(i => i.status !== 'concluido'), { horas: 2, prova: mais(60) });
      assert.deepEqual(d.itens.filter(i => i.status === 'concluido').map(i => i.cron_id).sort(), feitas);
      assert.deepEqual(d.itens.find(i => i.cron_id === meio.cron_id).verbos, ['ler']);
      assert.equal(new Set(d.itens.map(i => i.topico_id)).size, assuntos); assert.equal(g.d.sessoes, d.itens.length); assert.ok(Math.abs(total(d.itens) - total(a.itens)) < 1);
    }
  });
  await teste('faltou três dias: a aula perdida é a de hoje, sem fazer nada', async () => {
    const x = await montar({ horas: 2, dias: 7 }), a = (await chamar('cronograma', { token: x.token })).d;
    for (const i of a.itens) banco.prepare('UPDATE cronograma SET data = ? WHERE id = ?').run(mais(-3, i.data), i.cron_id);
    const b = (await chamar('cronograma', { token: x.token })).d;
    assert.equal(b.hoje.cron_id, a.hoje.cron_id); assert.equal(b.hoje.data, HOJE); assert.ok(b.replano.atrasadas > 0);
    // o aviso diz quantas aulas e em quantos dias, dura até a última e some ao reorganizar
    const n = a.itens.filter(i => mais(-3, i.data) < HOJE).length;
    assert.equal(b.atraso.aulas, n); assert.equal(b.atraso.dias, 3); assert.equal(b.atraso.ate, mais(2));
    await chamar('cronograma', { token: x.token, corpo: { concluir: b.hoje.cron_id } });
    const c = (await chamar('cronograma', { token: x.token })).d; assert.equal(c.replano, null); assert.equal(c.atraso.aulas, n - 1);
    await chamar('cronograma', { token: x.token, corpo: { reorganizar: true } });
    assert.equal((await chamar('cronograma', { token: x.token })).d.atraso, null);
  });

  await teste('muitos atrasos: 60 dias parados, prova em 15 dias', async () => {
    const x = await montar({ horas: 2, dias: 6, prova: mais(15) });
    // tudo marcado para trás e um dia com o que sobrou empilhado (o caso das 96h55)
    banco.prepare('UPDATE cronograma SET data = ? WHERE aluno_id = ? AND ordem % 2 = 0').run(mais(-60), x.aluno);
    banco.prepare('UPDATE cronograma SET data = ? WHERE aluno_id = ? AND ordem % 2 = 1').run(mais(3), x.aluno);
    const antes = banco.prepare('SELECT COUNT(*) n, SUM(horas) h FROM cronograma WHERE aluno_id = ?').get(x.aluno);
    const r = (await chamar('cronograma', { token: x.token })).d;
    conferir(r.itens, { horas: 2, dias: 6, prova: mais(15) });
    const depois = banco.prepare('SELECT COUNT(*) n, SUM(horas) h FROM cronograma WHERE aluno_id = ?').get(x.aluno);
    assert.deepEqual([depois.n, Math.round(depois.h)], [antes.n, Math.round(antes.h)], 'sumiu conteúdo');
    assert.ok(r.replano.atrasadas > 0 && r.replano.nao_coube > 0 && r.cobertura.horas_fora > 0);
    assert.equal(r.cobertura.fora, r.replano.nao_coube);
    const inc = r.cobertura.exemplos_fora.map(f => f.incidencia);
    assert.deepEqual(inc, inc.slice().sort((a, b) => b - a), 'fora de ordem de prioridade');
    const de2 = (await chamar('cronograma', { token: x.token })).d;
    assert.equal(de2.replano, null, 'replanejou de novo sem motivo');
  });
  await teste('só um dia cheio demais, sem atraso, também é corrigido', async () => {
    const x = await montar({ horas: 3 });
    banco.prepare('UPDATE cronograma SET data = ? WHERE aluno_id = ?').run(mais(2), x.aluno);
    const r = (await chamar('cronograma', { token: x.token })).d;
    conferir(r.itens, { horas: 3 }); assert.ok(r.replano.corrigiu_excesso);
  });
  await teste('prova amanhã: hoje cabe o teto, o resto fica de fora e é dito', async () => {
    const x = await montar({ horas: 2, prova: mais(1) });
    const r = (await chamar('cronograma', { token: x.token })).d;
    assert.ok(total(r.itens.filter(i => i.data === HOJE)) <= 2.01 && r.itens.some(i => i.data === HOJE));
    assert.ok(r.cobertura.fora > 0 && r.cobertura.horas_dia_que_cabe === null && r.cobertura.percentual < 100);
  });
  await teste('prova hoje: nada marcado para hoje, tudo de fora', async () => {
    const x = await montar({ horas: 2, prova: HOJE });
    const r = (await chamar('cronograma', { token: x.token })).d;
    assert.ok(r.itens.every(i => i.data > HOJE)); assert.equal(r.dias_para_prova, 0);
    assert.equal(r.cobertura.dentro, 0); conferir(r.itens, { horas: 2, prova: HOJE });
  });
  await teste('prova já passou: ritmo contínuo, sem travar', async () => {
    const x = await montar({ horas: 2, prova: mais(-10) });
    const r = (await chamar('cronograma', { token: x.token })).d;
    conferir(r.itens, { horas: 2 }); assert.ok(r.cobertura.prova_passou); assert.equal(r.dias_para_prova, -10);
  });
  await teste('nenhum dia de estudo até a prova (fim de semana livre)', async () => {
    // sábado → prova na segunda, estudando de segunda a sexta
    const fila = [{ id: 'a', topico_id: 'a', horas: 1 }];
    const m = P.distribuirMelhor(fila, { hoje: '2027-01-09', dataProva: '2027-01-11', diasSemana: 5, horasDia: 2 });
    assert.equal(m[0].data, '2027-01-12');
  });
  await teste('cabe inteiro: não diz que faltou', async () => {
    const x = await montar({ horas: 8, prova: mais(60), discs: programa(3, 6, 1.5) });
    const r = (await chamar('cronograma', { token: x.token })).d;
    assert.equal(r.cobertura.fora, 0); assert.equal(r.cobertura.percentual, 100);
  });
  await teste('horas que cabem: com o número sugerido, cabe mesmo', async () => {
    const x = await montar({ horas: 1, prova: mais(20), discs: programa(4, 10, 1.5) });
    const h = x.g.cobertura.horas_dia_que_cabe; assert.ok(h > 1);
    const g = (await chamar('cronograma', { token: x.token, corpo: { gerar: true, horas_dia: h, dias_semana: 7 } })).d;
    assert.equal(g.cobertura.fora, 0, JSON.stringify(g.cobertura).slice(0, 300));
  });
  await teste('concluir tudo, parte por parte, nunca passa do teto', async () => {
    const x = await montar({ horas: 2, prova: mais(40), discs: programa(3, 4, [5, 1.5]) });
    for (let k = 0; k < 40; k++) {
      const r = (await chamar('cronograma', { token: x.token })).d;
      const soma = {}; r.itens.filter(i => i.status !== 'concluido').forEach(i => { soma[i.data] = (soma[i.data] || 0) + i.horas; });
      Object.keys(soma).forEach(d => assert.ok(soma[d] <= 2.011, d + ' ' + soma[d]));
      if (r.hoje.status === 'concluido') break;
      await chamar('cronograma', { token: x.token, corpo: { concluir: r.hoje.cron_id, nota: 1 } });
      if (r.hoje.parte < r.hoje.partes) {
        const d = (await chamar('cronograma', { token: x.token })).d;
        const seg = d.itens.find(i => i.topico_id === r.hoje.topico_id && i.parte === r.hoje.parte + 1);
        assert.ok(seg.data > HOJE, 'parte seguinte no mesmo dia');
        assert.equal(seg.data, d.itens.filter(i => i.status !== 'concluido' && i.data > HOJE).map(i => i.data).sort()[0], 'parte seguinte longe');
      }
    }
  });
  await teste('baixou as horas depois: sessão longa se reparte e o total não muda', async () => {
    const x = await montar({ horas: 4, discs: programa(2, 5, 4) });
    const antes = (await chamar('cronograma', { token: x.token })).d;
    await chamar('aluno', { token: x.token, corpo: { horas_dia: 0.5 } });
    const r = (await chamar('cronograma', { token: x.token })).d;
    conferir(r.itens, { horas: 0.5 }); assert.equal(total(r.itens), total(antes.itens));
  });
  await teste('dois pedidos de plano ao mesmo tempo não dobram', async () => {
    const x = await montar();
    await Promise.all([1, 2, 3].map(() => chamar('cronograma', { token: x.token, corpo: { gerar: true } })));
    assert.equal(banco.prepare('SELECT COUNT(*) n FROM cronograma WHERE aluno_id = ?').get(x.aluno).n, x.g.itens);
    // cópia antiga já gravada: não soma, e continua no banco
    banco.prepare(`INSERT INTO cronograma (id, aluno_id, edital_id, topico_id, data, ordem, status, parte, partes, horas)
      SELECT 'copia-' || id, aluno_id, edital_id, topico_id, data, ordem, status, parte, partes, horas FROM cronograma WHERE aluno_id = ?`).run(x.aluno);
    const r = (await chamar('cronograma', { token: x.token })).d;
    assert.equal(r.resumo.total, x.g.itens); assert.equal(r.resumo.horas_totais, x.g.horas_totais);
    assert.equal(banco.prepare('SELECT COUNT(*) n FROM cronograma WHERE aluno_id = ?').get(x.aluno).n, 2 * x.g.itens);
    const d = (await chamar('dashboard', { token: x.token })).d; assert.equal(d.cobertura.total, x.g.itens);
  });

  // ---------- data única ----------
  await teste('71 e 15 dias: a mesma data em todas as telas e no lembrete', async () => {
    const x = await montar({ prova: mais(71) });
    // como a conta ficava: a pessoa corrigiu em Minha conta e só um lugar mudou
    banco.prepare('UPDATE config SET data_prova = ? WHERE aluno_id = ?').run(mais(15), x.aluno);
    const c = (await chamar('cronograma', { token: x.token })).d, a = (await chamar('aluno', { token: x.token })).d, e = (await chamar('editais', { token: x.token })).d;
    assert.deepEqual([c.dias_para_prova, a.dias_para_prova, e.editais[0].dias_para_prova], [15, 15, 15]);
    assert.deepEqual([a.data_prova, a.edital_data_prova, a.config.data_prova], [mais(15), mais(15), mais(15)]);
    process.env.VAPID_PUBLIC_KEY = 'x'; process.env.VAPID_PRIVATE_KEY = 'y';
    const insc = { endpoint: 'https://push.test/' + x.aluno, keys: { p256dh: 'a', auth: 'b' } };
    await chamar('push', { token: x.token, corpo: { acao: 'salvar', inscricao: insc } });
    await chamar('push', { token: x.token, corpo: { acao: 'teste', tipo: 'prova', inscricao: insc } });
    assert.match(enviadas[enviadas.length - 1].title, /Faltam 15 dias/);
    await chamar('aluno', { token: x.token, corpo: { data_prova: null } });
    assert.equal((await chamar('cronograma', { token: x.token })).d.data_prova, null, '"sem data" não pegou');
    assert.equal((await chamar('editais', { token: x.token })).d.editais[0].data_prova, null);
  });
  await teste('trocar de edital leva a data certa, inclusive "sem data"', async () => {
    const x = await montar({ prova: mais(30) });
    const b = (await chamar('edital', { token: x.token, corpo: { etapa: 'salvar', titulo: 'Outro', cargo: 'Escrivão', disciplinas: programa(1, 3, 1) } })).d;
    assert.equal((await chamar('aluno', { token: x.token })).d.data_prova, null);
    await chamar('editais', { token: x.token, corpo: { ativar: x.edital } });
    assert.equal((await chamar('aluno', { token: x.token })).d.dias_para_prova, 30);
    await chamar('editais', { token: x.token, corpo: { ativar: b.edital_id } });
    assert.equal((await chamar('aluno', { token: x.token })).d.data_prova, null);
    // conta antiga: a data da config sobrou do outro edital
    banco.prepare('UPDATE config SET data_prova = ? WHERE aluno_id = ?').run(mais(30), x.aluno);
    assert.equal((await editalAtivo(getDb(), x.aluno)).data_prova, null);
  });
  await teste('mudar a data redistribui, e salvar o ritmo não apaga a data', async () => {
    const x = await montar({ horas: 2, prova: mais(200) });
    await chamar('aluno', { token: x.token, corpo: { data_prova: mais(5) } });
    const r = (await chamar('cronograma', { token: x.token })).d;
    conferir(r.itens, { horas: 2, prova: mais(5) }); assert.ok(r.cobertura.fora > 0);
    await chamar('aluno', { token: x.token, corpo: { horas_dia: 3, dias_semana: 7 } });
    assert.equal((await chamar('aluno', { token: x.token })).d.data_prova, mais(5));
    assert.equal((await chamar('aluno', { token: x.token, corpo: { data_prova: '2027-02-31' } })).s, 400);
  });
  await teste('virada do dia em Manaus e datas', () => {
    const { diaLocal } = require('../../api/_lib');
    assert.equal(diaLocal('2027-03-01T03:59:59Z'), '2027-02-28'); assert.equal(diaLocal('2027-03-01T04:00:00Z'), '2027-03-01');
    assert.equal(diasAte('2027-03-01', '2027-02-28'), 1); assert.equal(diasAte('01/03/2027', '2027-03-01'), 0);
    assert.equal(dataValida('2027-02-29'), null); assert.equal(dataValida('2028-02-29'), '2028-02-29');
  });

  // ---------- edital repetido ----------
  await teste('duplo clique e reenvio não criam outro edital', async () => {
    const token = await novoAluno(), discs = programa(3, 5, 2);
    const corpo = { etapa: 'salvar', titulo: 'PC', cargo: 'Perito', data_prova: mais(50), disciplinas: discs };
    const rs = await Promise.all([1, 2, 3].map(() => chamar('edital', { token, corpo })));
    assert.equal(new Set(rs.map(r => r.d.edital_id)).size, 1, JSON.stringify(rs));
    assert.ok(rs.every(r => r.s === 200 && !r.d.ja_existia && r.d.n_topicos === 15));
    banco.prepare("UPDATE editais SET criado_em = '2026-01-01T00:00:00Z' WHERE id = ?").run(rs[0].d.edital_id);
    const tarde = (await chamar('edital', { token, corpo })).d;
    assert.ok(tarde.ja_existia); assert.equal(tarde.edital_id, rs[0].d.edital_id);
    const dequerer = await Promise.all([1, 2].map(() => chamar('edital', { token, corpo: Object.assign({ outro_mesmo_assim: true }, corpo) })));
    assert.equal((await chamar('editais', { token })).d.editais.length, 2, JSON.stringify(dequerer));
    const outroCargo = (await chamar('edital', { token, corpo: Object.assign({}, corpo, { cargo: 'Escrivão' }) })).d;
    assert.notEqual(outroCargo.edital_id, tarde.edital_id);
  });
  await teste('edital já duplicado na conta: horas não somam em dobro e nada é apagado', async () => {
    const x = await montar({ discs: programa(3, 5, 2) });
    const y = (await chamar('edital', { token: x.token, corpo: { etapa: 'salvar', titulo: 'Concurso', cargo: 'Perito', disciplinas: programa(3, 5, 2), outro_mesmo_assim: true } })).d;
    await chamar('cronograma', { token: x.token, corpo: { gerar: true, horas_dia: 2, dias_semana: 7 } });
    const e = (await chamar('editais', { token: x.token })).d;
    assert.equal(e.editais.length, 2); assert.equal(e.repetidos, 1); assert.equal(e.soma.horas_edital, 30);
    assert.ok(e.editais.find(k => k.id === x.edital).repetido && !e.editais.find(k => k.id === y.edital_id).repetido);
    const d = (await chamar('dashboard', { token: x.token, url: '/api/dashboard?edital=todos' })).d;
    assert.equal(d.cobertura.total, x.g.itens);
  });
  fim();
})();
