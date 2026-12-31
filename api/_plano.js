// Regras do cronograma, num lugar só (26/12/2026).
//
// 1) Teto do dia: nenhum dia passa das horas que a pessoa informou. Antes o
//    replanejamento apertava até 1,5× a carga, e o que não cabia ficava na data
//    antiga, em cima do que já estava lá: houve dia de 96h55.
// 2) Até a véspera: o conteúdo é distribuído de hoje até a véspera da prova. O que
//    não cabe vai para os dias depois dela, também dentro do teto, e a tela diz
//    com todas as letras o que ficou de fora. Nada é empilhado nem some.
// 3) A fila segue a ordem do plano (o que mais cai primeiro): o corte cai no fim.
const { hojeLocal } = require('./_lib');
const { assuntosRepetidos, assuntosAMais, pedacosAMais } = require('./_repetidos');

const HORAS_MIN = 0.5, HORAS_MAX = 14;
const EPS = 0.011;                       // só o arredondamento de centésimos (3 × 0,67 h)
const h2 = n => Math.round(n * 100) / 100;
const h1 = n => Math.round(n * 10) / 10;

function limitarHoras(v) {
  const n = Number(v);
  return isFinite(n) && n > 0 ? Math.min(HORAS_MAX, Math.max(HORAS_MIN, n)) : 2;
}
function limitarDias(v) {
  const n = Math.round(Number(v));
  return n >= 1 && n <= 7 ? n : 6;
}

// dias da semana em que a pessoa estuda (0 = domingo). Fora deles, zero hora.
const SEMANA = {
  1: [1], 2: [2, 4], 3: [1, 3, 5], 4: [1, 2, 4, 5], 5: [1, 2, 3, 4, 5], 6: [1, 2, 3, 4, 5, 6], 7: [0, 1, 2, 3, 4, 5, 6]
};
function maisUm(iso) {
  const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
const ehDiaDeEstudo = (iso, diasSemana) => SEMANA[limitarDias(diasSemana)].includes(new Date(iso + 'T12:00:00Z').getUTCDay());

// Dias de estudo a partir de hoje, um por chamada. O dia da prova nunca entra.
function calendario(hoje, dataProva, diasSemana) {
  let d = hoje;
  return () => {
    while (!ehDiaDeEstudo(d, diasSemana) || d === dataProva) d = maisUm(d);
    const r = d; d = maisUm(d);
    return r;
  };
}

const provaVale = (dataProva, hoje) => !!dataProva && dataProva >= hoje;
const antesDaProva = (data, dataProva, hoje) => !provaVale(dataProva, hoje) || data < dataProva;

// A mesma sessão gravada duas vezes (dois pedidos de plano ao mesmo tempo) conta uma
// vez só. Nada é apagado: a cópia só deixa de aparecer. Sessão longa repartida em
// dois dias tem "~" no id e não é cópia.
// ocultos: assuntos que o edital repete e pedaços em dobro (assuntosRepetidos, em _repetidos.js).
function semRepetidas(linhas, ocultos) {
  const fica = new Map(), saida = [];
  for (const r of linhas) {
    const ident = String(r.id || r.cron_id || '');
    if (ocultos && (ocultos.has(r.topico_id) || ocultos.has(ident))) continue;
    if (ident.includes('~')) { saida.push(r); continue; }
    const k = (r.edital_id || '') + '|' + r.topico_id + '|' + (Number(r.parte) || 1);
    if (!fica.has(k)) { fica.set(k, saida.length); saida.push(r); }
    else if (r.status === 'concluido' && saida[fica.get(k)].status !== 'concluido') saida[fica.get(k)] = r;
  }
  return saida;
}

// Aula repartida em mais de um dia (o "~" do id): diz qual dia é cada pedaço, para não parecer assunto repetido.
function marcarPedacos(linhas) {
  const grupos = {}, base = r => String(r.id || r.cron_id || '').split('~')[0];
  for (const r of linhas) (grupos[base(r)] = grupos[base(r)] || []).push(r);
  for (const g of Object.values(grupos)) if (g.length > 1) {
    g.sort((a, b) => String(a.data).localeCompare(String(b.data)) || Number(a.ordem) - Number(b.ordem)).forEach((r, i) => { r.pedaco = i + 1; r.pedacos = g.length; });
  }
  return linhas;
}

/**
 * Os totais do plano, uma conta só para Plano, Evolução, Meus editais e Painel (28/12/2026):
 *  assuntos = o que o edital pede; sessoes = vezes de sentar e estudar (assunto grande tem mais de uma); dias = dias com aula.
 * linhas: já sem repetidas.
 */
function totais(linhas) {
  const porAssunto = {}, dias = new Set(); let horas = 0, feitasH = 0, concluidas = 0, fim = '';
  for (const r of linhas) {
    const h = Number(r.horas) || 0, ok = r.status === 'concluido';
    const a = porAssunto[r.topico_id] = porAssunto[r.topico_id] || { n: 0, ok: 0 };
    a.n++; horas += h; if (ok) { a.ok++; concluidas++; feitasH += h; }
    if (r.data) { dias.add(r.data); if (r.data > fim) fim = r.data; }
  }
  const l = Object.values(porAssunto);
  return { assuntos: l.length, assuntos_concluidos: l.filter(a => a.ok === a.n).length, sessoes: linhas.length, concluidas, dias: dias.size, horas: h1(horas), horas_feitas: h1(feitasH), termina_em: fim || null };
}
/** Painel da gestora: {aluno_id: {totais do plano em estudo, concluidas_sempre: sessões concluídas em qualquer edital}}. */
async function totaisDosAlunos(db) {
  const linhas = (await db.execute(`SELECT c.id, c.aluno_id, c.edital_id, c.topico_id, c.parte, c.status, c.horas, c.data, c.partes, t.peso, t.nome, d.nome AS disciplina,
      COALESCE((SELECT e.id FROM config g JOIN editais e ON e.id = g.edital_ativo AND e.aluno_id = c.aluno_id WHERE g.aluno_id = c.aluno_id),
        (SELECT e.id FROM editais e WHERE e.aluno_id = c.aluno_id ORDER BY e.criado_em DESC LIMIT 1)) AS em_estudo
    FROM cronograma c JOIN topicos t ON t.id = c.topico_id JOIN disciplinas d ON d.id = t.disciplina_id ORDER BY d.ordem, t.ordem, c.parte`)).rows;
  const porAluno = {}, saida = {};
  for (const r of linhas) (porAluno[r.aluno_id] = porAluno[r.aluno_id] || []).push(r);
  for (const a of Object.keys(porAluno)) {
    const tops = {};
    for (const r of porAluno[a]) { const t = tops[r.topico_id] = tops[r.topico_id] || { id: r.topico_id, nome: r.nome, disciplina: r.disciplina, edital_id: r.edital_id, feitas: 0 }; if (r.status === 'concluido') t.feitas++; }
    const l = semRepetidas(porAluno[a], new Set([...assuntosAMais(Object.values(tops)), ...pedacosAMais(porAluno[a])]));
    saida[a] = Object.assign(totais(l.filter(r => r.edital_id === r.em_estudo)), { sessoes_sempre: l.length, concluidas_sempre: l.filter(r => r.status === 'concluido').length });
  }
  return saida;
}

/**
 * Põe a fila nos dias. Devolve [{s, data}] na ordem do calendário.
 * ocupado: { 'AAAA-MM-DD': { horas, topicos:Set } } do que já foi feito em cada dia.
 * repetir: aceita duas partes do mesmo assunto no mesmo dia (só na reta final).
 */
function distribuir(fila, { hoje, dataProva, diasSemana, horasDia, ocupado = {}, repetir = false }) {
  const proximo = calendario(hoje, provaVale(dataProva, hoje) ? dataProva : null, diasSemana);
  const saida = [];
  let resta = fila.slice(), guarda = 0;
  while (resta.length && guarda++ < 20000) {
    const dia = proximo(), o = ocupado[dia] || {};
    let usadas = Number(o.horas) || 0;
    const topicos = new Set(o.topicos || []), presos = new Set(), sobra = [];
    const podeRepetir = repetir && antesDaProva(dia, dataProva, hoje);
    for (const s of resta) {
      const h = Number(s.horas) || 1;
      const cabe = usadas + h <= horasDia + EPS;
      // se a parte 1 não coube, a parte 2 também espera
      if (!cabe || presos.has(s.topico_id) || (topicos.has(s.topico_id) && !podeRepetir)) { presos.add(s.topico_id); sobra.push(s); continue; }
      saida.push({ s, data: dia }); usadas += h; topicos.add(s.topico_id);
    }
    resta = sobra;
  }
  return saida;
}
const foraDaProva = (mapa, op) => mapa.filter(m => !antesDaProva(m.data, op.dataProva, op.hoje)).length;

// Um assunto por dia é melhor; mas, se isso deixar conteúdo de fora, repete o assunto.
function distribuirMelhor(fila, op) {
  const a = distribuir(fila, op);
  if (!foraDaProva(a, op)) return a;
  const b = distribuir(fila, Object.assign({}, op, { repetir: true }));
  return foraDaProva(b, op) < foraDaProva(a, op) ? b : a;
}

// Quantas horas por dia seriam precisas para caber tudo (null: nem com 14 h).
function horasQueCabem(fila, op) {
  for (let h = Math.ceil((op.horasDia + EPS) * 2) / 2; h <= HORAS_MAX; h += 0.5) {
    if (!foraDaProva(distribuirMelhor(fila, Object.assign({}, op, { horasDia: h })), op)) return h;
  }
  return null;
}

// Quantos dias por semana, com as mesmas horas, fariam caber tudo (null: nem os sete).
function diasQueCabem(fila, op) {
  for (let d = op.diasSemana + 1; d <= 7; d++) if (!foraDaProva(distribuirMelhor(fila, Object.assign({}, op, { diasSemana: d })), op)) return d;
  return null;
}

/** O que cabe até a véspera e o que ficou de fora, do que mais cai para o que menos cai. */
function cobertura(itens, { dataProva, hoje, horasDia, diasSemana }) {
  const total = itens.length;
  const horasTotais = h1(itens.reduce((n, r) => n + (Number(r.horas) || 0), 0));
  if (!dataProva) return { tem_prova: false, sessoes: total, horas: horasTotais, fora: 0 };
  if (dataProva < hoje) return { tem_prova: true, prova_passou: true, sessoes: total, horas: horasTotais, fora: 0 };
  let dentro = 0, horasDentro = 0;
  const fora = [], vistos = new Map(), assuntos = new Map(), pend = [], ocupado = {};
  for (const r of itens) {
    const h = Number(r.horas) || 0, feito = r.status === 'concluido';
    assuntos.set(r.topico_id, (assuntos.get(r.topico_id) || 0) + 1);
    if (feito) {
      if (r.data >= hoje) { const o = ocupado[r.data] = ocupado[r.data] || { horas: 0, topicos: new Set() }; o.horas += h; o.topicos.add(r.topico_id); }
    } else pend.push(r);
    if (feito || r.data < dataProva) { dentro++; horasDentro += h; continue; }
    if (vistos.has(r.topico_id)) { vistos.get(r.topico_id).sessoes_fora++; continue; }
    fora.push({ sessoes_fora: 1, topico_id: r.topico_id, nome: r.topico || r.nome, disciplina: r.disciplina, incidencia: r.incidencia == null ? null : Number(r.incidencia) });
    vistos.set(r.topico_id, fora[fora.length - 1]);
  }
  for (const x of fora) { x.sessoes = assuntos.get(x.topico_id); delete x.topico_id; }
  const nota = x => x.incidencia == null ? 5 : x.incidencia;
  fora.sort((a, b) => nota(b) - nota(a));
  const nFora = total - dentro, conta = { hoje, dataProva, diasSemana, horasDia, ocupado };
  return {
    tem_prova: true, sessoes: total, dentro, fora: nFora, assuntos: assuntos.size, assuntos_dentro: assuntos.size - fora.length, assuntos_fora: fora.length,   // dentro: cabe inteiro
    // em horas, como a frase da tela; arredonda para baixo: "100%" só quando tudo cabe
    percentual: !nFora ? (total ? 100 : 0) : Math.min(99, Math.floor((horasDentro / (horasTotais || 1)) * 100)),
    horas_dentro: h1(horasDentro), horas_totais: horasTotais, horas_fora: h1(Math.max(0, horasTotais - horasDentro)),
    horas_dia: horasDia,
    horas_dia_que_cabe: nFora ? horasQueCabem(pend, conta) : null, dias_semana_que_cabe: nFora ? diasQueCabem(pend, conta) : null,
    exemplos_fora: fora.slice(0, 40)
  };
}

/**
 * Replanejamento: acerta o plano com a realidade antes de mostrar.
 * Roda quando há sessão atrasada, dia acima do teto, sessão marcada para o dia da
 * prova, folga hoje para quem já concluiu o que tinha, ou quando mandam (forcar).
 * op.puxar = {id, topico}: a parte seguinte da que acabou de ser estudada abre o próximo dia.
 */
async function replanejar(db, alunoId, edital, op = {}) {
  const cfg = (await db.execute({ sql: 'SELECT horas_dia, dias_semana FROM config WHERE aluno_id = ?', args: [alunoId] })).rows[0] || {};
  const horasDia = limitarHoras(cfg.horas_dia), diasSemana = limitarDias(cfg.dias_semana);
  const hoje = op.hoje || hojeLocal(), dataProva = edital.data_prova || null;
  const linhas = semRepetidas((await db.execute({
    sql: 'SELECT id, topico_id, data, ordem, status, parte, partes, horas FROM cronograma WHERE aluno_id = ? AND edital_id = ? ORDER BY ordem, parte',
    args: [alunoId, edital.id]
  })).rows.map(r => Object.assign({}, r)), await assuntosRepetidos(db, alunoId));
  let fila = linhas.filter(r => r.status !== 'concluido');
  if (!fila.length) return null;

  const ocupado = {}, noDia = {};
  for (const r of linhas) {
    const h = Number(r.horas) || 1;
    if (r.status === 'concluido') {
      if (r.data < hoje) continue;
      const o = ocupado[r.data] = ocupado[r.data] || { horas: 0, topicos: new Set() };
      o.horas += h; o.topicos.add(r.topico_id);
    } else noDia[r.data] = (noDia[r.data] || 0) + h;
  }
  const atrasadas = fila.filter(r => r.data < hoje).length;
  const acima = Object.keys(noDia).some(d => d >= hoje && noDia[d] + ((ocupado[d] || {}).horas || 0) > horasDia + EPS);
  const noDiaDaProva = provaVale(dataProva, hoje) && fila.some(r => r.data === dataProva);
  // quem terminou o de hoje e ainda tem horas livres hoje puxa a fila; plano recém-montado, não
  const folgaHoje = ehDiaDeEstudo(hoje, diasSemana) && hoje !== dataProva && linhas.some(r => r.status === 'concluido') &&
    fila.every(r => r.data > hoje) && ((ocupado[hoje] || {}).horas || 0) + (Number(fila[0].horas) || 1) <= horasDia + EPS;
  // aula marcada para depois da prova (mudou a data ou as horas): se há vaga antes, ela volta.
  // Se não há, nada muda, para o plano não se mexer a cada abertura.
  const depois = provaVale(dataProva, hoje) ? fila.filter(r => r.data > dataProva).length : 0;
  if (!op.forcar && !atrasadas && !acima && !noDiaDaProva && !folgaHoje) {
    if (!depois) return null;
    op = Object.assign({}, op, { soSeMelhorar: depois });
  }

  if (op.puxar) {
    const seg = fila.find(r => r.id === op.puxar.id);
    if (seg) {
      fila = fila.filter(r => r !== seg);
      let i = 0; while (i < fila.length && fila[i].data <= hoje) i++;
      fila.splice(i, 0, seg);
    }
    (ocupado[hoje] = ocupado[hoje] || { horas: 0, topicos: new Set() }).topicos.add(op.puxar.topico);
  }

  // Baixou as horas por dia e a sessão ficou maior que o dia inteiro: ela continua no
  // dia seguinte, em pedaços iguais, em vez de estourar o teto.
  const novas = [];
  fila = fila.flatMap(s => {
    const h = Number(s.horas) || 1;
    if (h <= horasDia + EPS) return [s];
    // o id do pedaço nasce igual para o mesmo pedido: duas telas abertas ao mesmo tempo não criam pedaços em dobro
    const n = Math.ceil(h / horasDia - 0.001), pedaco = h2(h / n), lista = [];
    for (let k = 0; k < n; k++) {
      const p = Object.assign({}, s, { horas: pedaco, mudouHoras: true });
      if (k) { p.id = `${s.id}~${Math.round(h * 100)}.${k}`; p.nova = true; novas.push(p); }
      lista.push(p);
    }
    return lista;
  });

  const parametros = { hoje, dataProva, diasSemana, horasDia, ocupado };
  const mapa = distribuirMelhor(fila, parametros);
  if (op.soSeMelhorar && foraDaProva(mapa, parametros) >= op.soSeMelhorar) return null;
  // a ordem passa a ser a do calendário; as concluídas ficam onde estavam
  const maior = linhas.reduce((m, r) => Math.max(m, Number(r.ordem) || 0), 0);
  const ordens = linhas.filter(r => r.status !== 'concluido').map(r => Number(r.ordem) || 0).concat(novas.map((_, i) => maior + 1 + i)).sort((a, b) => a - b);
  const comandos = [];
  mapa.forEach(({ s, data }, i) => {
    if (s.nova) {
      comandos.push({ sql: `INSERT OR IGNORE INTO cronograma (id, aluno_id, edital_id, topico_id, data, ordem, status, parte, partes, horas) VALUES (?,?,?,?,?,?,'pendente',?,?,?)`,
        args: [s.id, alunoId, edital.id, s.topico_id, data, ordens[i], s.parte == null ? 1 : s.parte, s.partes == null ? 1 : s.partes, s.horas] });
    } else if (s.data !== data || Number(s.ordem) !== ordens[i] || s.mudouHoras) {
      comandos.push({ sql: 'UPDATE cronograma SET data = ?, ordem = ?, horas = ? WHERE id = ? AND aluno_id = ?',
        args: [data, ordens[i], s.horas == null ? null : s.horas, s.id, alunoId] });
    }
  });
  if (!comandos.length && !op.forcar) return null;       // já estava no melhor arranjo
  if (comandos.length) await db.batch(comandos, 'write');
  if (atrasadas) await guardarAtrasadas(db, alunoId, linhas.filter(r => r.status !== 'concluido' && r.data < hoje).map(r => r.id));
  const fora = mapa.filter(m => !antesDaProva(m.data, dataProva, hoje));
  return {
    replanejado: true, atrasadas, reagendadas: mapa.length, corrigiu_excesso: acima, carga_dia: horasDia,
    nao_coube: fora.length, horas_fora: h1(fora.reduce((n, m) => n + (Number(m.s.horas) || 1), 0)),
    termina_em: mapa.length ? mapa[mapa.length - 1].data : null
  };
}

// As aulas que ficaram para trás, para o aviso "em N dias você põe em dia" durar até a última delas,
// em qualquer aparelho. Reorganizar ou refazer o plano zera a lista.
async function lerAtrasadas(db, alunoId) {
  try { return JSON.parse(((await db.execute({ sql: 'SELECT atrasadas FROM config WHERE aluno_id = ?', args: [alunoId] })).rows[0] || {}).atrasadas || '[]'); } catch (_) { return []; }
}
async function guardarAtrasadas(db, alunoId, ids) {
  const l = ids.length ? [...new Set((await lerAtrasadas(db, alunoId)).concat(ids))].slice(-400) : [];
  await db.execute({ sql: 'INSERT INTO config (aluno_id, atrasadas) VALUES (?,?) ON CONFLICT(aluno_id) DO UPDATE SET atrasadas = excluded.atrasadas', args: [alunoId, JSON.stringify(l)] });
}

module.exports = { lerAtrasadas, guardarAtrasadas, HORAS_MIN, HORAS_MAX, EPS, limitarHoras, limitarDias, calendario, ehDiaDeEstudo, semRepetidas, marcarPedacos, totais, totaisDosAlunos, distribuir, distribuirMelhor, horasQueCabem, cobertura, replanejar };
