// Dashboard real do aluno: cobertura, verbos, acerto em questões, constância.
//
// Cada edital tem a sua Evolução (dez/2026: a aluna que trocou de edital via o acerto do
// edital antigo misturado ao novo e achou que tinha piorado).
// GET ?edital=<id>  → só aquele edital (padrão: o que ela está estudando agora)
// GET ?edital=todos → tudo junto, como era antes
//
// Evento novo já vem com edital_id (api/evento.js). Evento antigo, sem marca, é atribuído
// pelo assunto (o tópico pertence a um edital) e, se não der, pela data: vale o edital
// cadastrado mais recentemente antes daquele evento.
const { getDb, ensureSchema, agora, alunoDoToken, cors, editalAtivo, hojeLocal, diaLocal } = require('./_lib');
const { numerosDoAluno, seguidos } = require('./_numeros');
const { semRepetidas, totais } = require('./_plano');
const { repetidos, assuntosRepetidos } = require('./_repetidos');
const { norma, tituloDoEdital } = require('./_semelhanca');

const semParte = s => String(s || '').replace(/ \(parte \d+\)$/, '').trim().toLowerCase();

module.exports = async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET') return res.status(405).json({ erro: 'Use GET' });
  await ensureSchema();
  const aluno = await alunoDoToken(req);
  if (!aluno) return res.status(401).json({ erro: 'Entre na sua conta' });
  const db = getDb();

  try {
    // ----- editais da conta e qual mostrar -----
    const eds = await db.execute({
      sql: 'SELECT id, titulo, cargo, criado_em FROM editais WHERE aluno_id = ? ORDER BY criado_em', args: [aluno.id]
    });
    const ativo = await editalAtivo(db, aluno.id);
    const pedido = String((req.query || {}).edital || '');
    const todos = pedido === 'todos' || !eds.rows.length;
    const alvo = todos ? null : (eds.rows.find(e => e.id === pedido) || ativo || eds.rows[eds.rows.length - 1]).id;

    eds.rows = eds.rows.map(e => Object.assign({}, e, { titulo: tituloDoEdital(e.titulo) }));

    // de qual edital é cada "tópico — disciplina" (para os eventos antigos, sem marca)
    const tops = await db.execute({
      sql: `SELECT d.edital_id, d.nome AS disciplina, t.nome AS topico FROM topicos t
            JOIN disciplinas d ON d.id = t.disciplina_id JOIN editais e ON e.id = d.edital_id WHERE e.aluno_id = ?`,
      args: [aluno.id]
    });
    const donos = {};                                       // "topico|disciplina" → [edital_id]
    for (const r of tops.rows) {
      const k = semParte(r.topico) + '|' + String(r.disciplina || '').trim().toLowerCase();
      (donos[k] = donos[k] || []).push(r.edital_id);
    }
    const porData = ts => {                                 // edital mais recente cadastrado até ts
      let ult = eds.rows.length ? eds.rows[0].id : null;
      for (const e of eds.rows) if (e.criado_em <= ts) ult = e.id;
      return ult;
    };
    const editalDe = (edId, topico, disciplina, ts) => {
      if (edId) return edId;
      const k = semParte(topico) + '|' + String(disciplina || '').trim().toLowerCase();
      const cand = donos[k];
      if (cand && cand.length === 1) return cand[0];
      const pd = porData(ts);
      if (cand && cand.length > 1) {
        // o tópico existe em mais de um edital: o mais recente cadastrado antes do evento
        let melhor = null;
        for (const e of eds.rows) if (cand.includes(e.id) && e.criado_em <= ts) melhor = e.id;
        return melhor || pd;
      }
      return pd;
    };
    const conta = edId => todos || edId === alvo;
    // "todos juntos": o mesmo edital cadastrado duas vezes, ou o mesmo concurso com outra data
    // de prova, soma o cronograma uma vez só
    const copias = await repetidos(db, aluno.id, ativo ? ativo.id : null);
    const contaPlano = edId => conta(edId) && !(todos && copias[edId]);

    // ----- cobertura do cronograma -----
    const cron = await db.execute({
      sql: `SELECT c.id, c.topico_id, c.status, c.data, c.parte, c.partes, c.horas, d.nome AS disciplina, d.edital_id, t.nome AS topico FROM cronograma c
            JOIN topicos t ON t.id = c.topico_id JOIN disciplinas d ON d.id = t.disciplina_id
            WHERE c.aluno_id = ?`,
      args: [aluno.id]
    });
    const sessoes = semRepetidas(cron.rows, await assuntosRepetidos(db, aluno.id));
    const porDisc = {};
    for (const r of sessoes) {
      if (!contaPlano(r.edital_id)) continue;
      porDisc[r.disciplina] = porDisc[r.disciplina] || { total: 0, concluidos: 0 };
      porDisc[r.disciplina].total++;
      if (r.status === 'concluido') porDisc[r.disciplina].concluidos++;
    }

    const tot = totais(sessoes.filter(r => contaPlano(r.edital_id))), total = tot.sessoes, concl = tot.concluidas;

    // ----- cumprimento do plano: previsto até hoje × concluído (13/12/2026) -----
    // por disciplina, por mês e por verbo (do edital mostrado) e por edital (todos)
    const hojeISO = hojeLocal();
    const novoC = nome => ({ nome, total: 0, previstas: 0, concluidas: 0, concluidas_previstas: 0 });
    const somaC = (o, r) => {
      const prev = String(r.data || '') <= hojeISO, ok = r.status === 'concluido';
      o.total++; if (prev) o.previstas++; if (ok) o.concluidas++; if (ok && prev) o.concluidas_previstas++;
    };
    const cDisc = {}, cMes = {}, cEd = {};
    const assuntosDevidos = new Set();
    for (const r of sessoes) {
      somaC(cEd[r.edital_id] = cEd[r.edital_id] || novoC(r.edital_id), r);
      if (!contaPlano(r.edital_id)) continue;
      somaC(cDisc[r.disciplina] = cDisc[r.disciplina] || novoC(r.disciplina), r);
      const mes = String(r.data || '').slice(0, 7);
      if (mes) somaC(cMes[mes] = cMes[mes] || novoC(mes), r);
      if (String(r.data || '') <= hojeISO) {
        assuntosDevidos.add((r.topico + (Number(r.partes) > 1 ? ' (parte ' + r.parte + ')' : '') + ' — ' + r.disciplina).trim().toLowerCase());
      }
    }
    const prog = await db.execute({
      sql: `SELECT assunto, verbo, status FROM progresso WHERE aluno_id = ?`, args: [aluno.id]
    });
    const cVerbo = {}, doPlano = new Set(sessoes.filter(r => contaPlano(r.edital_id)).map(r => (r.topico + (Number(r.partes) > 1 ? ' (parte ' + r.parte + ')' : '') + ' — ' + r.disciplina).trim().toLowerCase()));
    const aulasPorVerbo = {};                               // em quantas aulas do plano o verbo foi concluído
    for (const v of ['ler', 'ouvir', 'raciocinar', 'treinar', 'falar', 'digitar', 'escrever', 'perguntar']) cVerbo[v] = { nome: v, previstas: assuntosDevidos.size, concluidas: 0 };
    for (const p of prog.rows) {
      if (p.status !== 'concluido' || !cVerbo[p.verbo]) continue;
      if (doPlano.has(String(p.assunto || '').trim().toLowerCase())) aulasPorVerbo[p.verbo] = (aulasPorVerbo[p.verbo] || 0) + 1;
      if (assuntosDevidos.has(String(p.assunto || '').trim().toLowerCase())) cVerbo[p.verbo].concluidas++;
    }
    const pctC = o => Object.assign(o, { pct: o.previstas ? Math.min(100, Math.round(100 * (o.concluidas_previstas != null ? o.concluidas_previstas : o.concluidas) / o.previstas)) : null });
    const nomeEd = {}; for (const e of eds.rows) nomeEd[e.id] = e.titulo || 'Edital';
    const cumprimento = {
      hoje: hojeISO,
      por_disciplina: Object.values(cDisc).map(pctC).sort((a, b) => (a.pct == null) - (b.pct == null) || (a.pct || 0) - (b.pct || 0)),
      por_mes: Object.values(cMes).map(pctC).sort((a, b) => a.nome < b.nome ? -1 : 1),
      por_verbo: Object.values(cVerbo).map(pctC),
      por_edital: Object.values(cEd).filter(o => nomeEd[o.nome] && !copias[o.nome]).map(o => Object.assign(pctC(o), { id: o.nome, nome: nomeEd[o.nome] }))
    };

    // ----- todos os eventos, já com o edital de cada um -----
    const evs = await db.execute({
      sql: `SELECT tipo, assunto, verbo, detalhe, criado_em, edital_id FROM eventos WHERE aluno_id = ? ORDER BY criado_em DESC LIMIT 20000`,
      args: [aluno.id]
    });
    const eventos = [];
    for (const r of evs.rows) {
      let d = {}; try { d = JSON.parse(r.detalhe || '{}') || {}; } catch (_) {}
      const a = String(r.assunto || ''), corte = a.lastIndexOf(' — ');
      const topico = r.tipo === 'questao_revisao' ? d.topico : (corte > 0 ? a.slice(0, corte) : a);
      const disciplina = r.tipo === 'questao_revisao' ? d.disciplina : (corte > 0 ? a.slice(corte + 3) : '');
      const ed = editalDe(r.edital_id, topico, disciplina, r.criado_em);
      if (!conta(ed)) continue;
      eventos.push({ tipo: r.tipo, verbo: r.verbo, d, criado_em: r.criado_em, topico: semParte(topico) ? topico.replace(/ \(parte \d+\)$/, '') : '', disciplina });
    }
    // eventos[] está do mais novo para o mais antigo

    const contVerbo = {};
    for (const e of eventos) if (e.verbo && e.tipo !== 'verbo_desfeito') contVerbo[e.verbo] = (contVerbo[e.verbo] || 0) + 1;

    // Acerto por disciplina e por assunto: questões da aula, da revisão e dos simulados.
    const acertoDisc = {}, acertoTema = {};
    const somar = (disciplina, topico, certa) => {
      if (!disciplina) return;
      // "Direito Penal" e "DIREITO PENAL" são uma linha só
      const kd = norma(disciplina), kt = norma(topico);
      const a = acertoDisc[kd] = acertoDisc[kd] || { nome: disciplina, total: 0, certas: 0 };
      a.total++; if (certa) a.certas++;
      if (topico) {
        const t = acertoTema[kt] = acertoTema[kt] || { topico, disciplina, total: 0, certas: 0 };
        t.total++; if (certa) t.certas++;
      }
    };
    // Uma lista só de respostas (aula, revisão e simulado): o acerto geral, por disciplina,
    // por semana e por dia saem dela. Antes o total contava só a aula e não batia com as disciplinas.
    const respostas = [];
    for (const e of eventos) {
      if ((e.tipo !== 'questao' && e.tipo !== 'questao_revisao') || typeof e.d.respondeu_certo !== 'boolean') continue;
      respostas.push({ quando: e.criado_em, disciplina: e.disciplina || 'Sem disciplina', topico: e.topico, certa: e.d.respondeu_certo });
    }
    const sims = await db.execute({ sql: 'SELECT edital_id, detalhe, criado_em FROM simulados WHERE aluno_id = ? ORDER BY criado_em DESC LIMIT 50', args: [aluno.id] });
    for (const s of sims.rows) {
      if (!conta(s.edital_id || porData(s.criado_em))) continue;
      try { for (const i of JSON.parse(s.detalhe || '[]')) if (i.respondeu) respostas.push({ quando: s.criado_em, disciplina: i.disciplina || 'Sem disciplina', topico: i.topico, certa: !!i.certa }); } catch (_) {}
    }
    respostas.sort((a, b) => (a.quando < b.quando ? 1 : a.quando > b.quando ? -1 : 0));
    respostas.splice(3000);
    respostas.forEach(r => somar(r.disciplina, r.topico, r.certa));
    const qTotal = respostas.length, qCertas = respostas.filter(r => r.certa).length;
    const comPct = o => Object.assign({}, o, { pct: Math.round(100 * o.certas / o.total) });

    // ----- constância (dias com estudo neste edital) -----
    const diasSet = [];
    for (const e of eventos) { const dia = diaLocal(e.criado_em); if (diasSet[diasSet.length - 1] !== dia && !diasSet.includes(dia)) diasSet.push(dia); }
    const diasAtivos = diasSet.sort().reverse().slice(0, 60);
    const streak = seguidos(diasAtivos, hojeISO);

    // os mesmos números da tela Hoje, do baralho e da notificação
    const { numeros, cartoes } = await numerosDoAluno(db, aluno.id, ativo ? ativo.id : null);
    const fila = cartoes.devidos;

    // série semanal de acerto (8 semanas)
    const semanas = [];
    const hojeMs = Date.now();
    for (let w = 7; w >= 0; w--) {
      const ini = hojeMs - (w + 1) * 7 * 86400000, fim = hojeMs - w * 7 * 86400000;
      let t = 0, c = 0;
      for (const e of respostas) {
        const ts = Date.parse(e.quando);
        if (ts > ini && ts <= fim) { t++; if (e.certa) c++; }
      }
      semanas.push({ semana: 8 - w, total: t, pct: t ? Math.round(100 * c / t) : null });
    }

    // ----- evolução dia a dia (últimos 30 dias) -----
    const desde = new Date(Date.now() - 30 * 86400000).toISOString();
    const mapaDia = {};
    for (const e of eventos) {
      if (e.criado_em < desde) continue;
      const dia = diaLocal(e.criado_em);
      const d = mapaDia[dia] || (mapaDia[dia] = { dia, eventos: 0, verbos: {}, questoes: 0, certas: 0, sessoes: 0 });
      d.eventos++;
      if (e.verbo && e.tipo !== 'verbo_desfeito') d.verbos[e.verbo] = (d.verbos[e.verbo] || 0) + 1;
      if (e.tipo === 'sessao_concluida' || e.tipo === 'topico_concluido') d.sessoes++;
    }
    for (const r of respostas) {
      if (r.quando < desde) break;
      const dia = diaLocal(r.quando), d = mapaDia[dia] || (mapaDia[dia] = { dia, eventos: 0, verbos: {}, questoes: 0, certas: 0, sessoes: 0 });
      d.questoes++; if (r.certa) d.certas++;
    }
    const porDia = [];
    for (let i = 29; i >= 0; i--) {
      const iso = diaLocal(Date.now() - i * 86400000);
      const d = mapaDia[iso];
      porDia.push({
        dia: iso,
        eventos: d ? d.eventos : 0,
        verbos: d ? Object.keys(d.verbos).sort() : [],
        questoes: d ? d.questoes : 0,
        certas: d ? d.certas : 0,
        pct: d && d.questoes ? Math.round(100 * d.certas / d.questoes) : null,
        sessoes: d ? d.sessoes : 0
      });
    }

    // dia da jornada: a jornada é da pessoa, não do edital
    const primeiro = await db.execute({
      sql: 'SELECT MIN(criado_em) AS d FROM eventos WHERE aluno_id = ?', args: [aluno.id]
    });
    const inicio = primeiro.rows[0].d || agora();
    const diaJornada = Math.max(1, Math.floor((Date.now() - Date.parse(inicio)) / 86400000) + 1);

    return res.status(200).json({
      editais: eds.rows.map(e => ({ id: e.id, titulo: e.titulo, copia: !!copias[e.id], ativo: !!(ativo && ativo.id === e.id) })).reverse(),
      edital_mostrado: todos ? 'todos' : alvo,
      cobertura: { total, concluidos: concl, assuntos: tot.assuntos, assuntos_concluidos: tot.assuntos_concluidos, pct: total ? Math.round(100 * concl / total) : 0 },
      cumprimento,
      por_disciplina: Object.keys(porDisc).map(nome => ({
        nome, total: porDisc[nome].total, concluidos: porDisc[nome].concluidos,
        pct: Math.round(100 * porDisc[nome].concluidos / porDisc[nome].total)
      })),
      por_verbo: [...new Set(Object.keys(contVerbo).concat(Object.keys(aulasPorVerbo)))].map(v => ({ verbo: v, eventos: contVerbo[v] || 0, aulas: aulasPorVerbo[v] || 0 })),
      questoes: { total: qTotal, certas: qCertas, pct: qTotal ? Math.round(100 * qCertas / qTotal) : null },
      acerto_disciplinas: Object.values(acertoDisc).map(comPct).sort((a, b) => a.pct - b.pct),
      temas_fracos: Object.values(acertoTema).filter(t => t.total >= 3).map(comPct).filter(t => t.pct < 70).sort((a, b) => a.pct - b.pct).slice(0, 5),
      constancia_dias: streak,
      constancia_geral: numeros.sequencia,
      flashcards_devidos: numeros.cartoes.total,
      numeros,
      dias_ativos: diasAtivos,
      por_dia: porDia,
      semanas,
      dia_jornada: diaJornada,
      revisoes: fila.slice(0, 6).map(r => ({ frente: r.frente, origem: r.origem }))
    });
  } catch (e) {
    return res.status(500).json({ erro: 'Erro interno', detalhe: String(e).slice(0, 200) });
  }
};
