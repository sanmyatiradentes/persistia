// Os editais do aluno — todos, com a evolução de cada um.
//
// Uma conta guarda quantos editais o aluno quiser: o concurso que ele estuda
// hoje, o que ficou para depois, o do ano passado. Cada um tem cronograma,
// progresso e histórico próprios; trocar de edital não apaga nada, só muda
// qual deles está em estudo.
//
// GET                     → {editais:[...], ativo}
// POST {ativar: id}       → passa a estudar aquele edital (e adota a data de prova dele)
// POST {apagar: id}       → remove o edital e tudo que é dele (pede confirmação no app)
// POST {renomear: id, titulo}
const { getDb, ensureSchema, agora, alunoDoToken, cors, editalAtivo, marcarEditalAtivo, definirDataProva, dataValida, diasAte } = require('./_lib');
const { semRepetidas } = require('./_plano');
const { repetidos, datasEmConflito, assuntosRepetidos } = require('./_repetidos');

function pct(feito, total) {
  return total > 0 ? Math.round((feito / total) * 100) : 0;
}

module.exports = async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  await ensureSchema();
  const aluno = await alunoDoToken(req);
  if (!aluno) return res.status(401).json({ erro: 'Entre na sua conta' });
  const db = getDb();

  try {
    const ativo = await editalAtivo(db, aluno.id);

    /* ---------------- POST ---------------- */
    if (req.method === 'POST') {
      const body = req.body || {};

      if (body.ativar) {
        const alvo = await db.execute({
          sql: 'SELECT id, titulo, data_prova FROM editais WHERE id = ? AND aluno_id = ?',
          args: [String(body.ativar), aluno.id]
        });
        if (!alvo.rows.length) return res.status(404).json({ erro: 'Edital não encontrado' });
        await marcarEditalAtivo(db, aluno.id, alvo.rows[0].id);
        // a data da prova acompanha o edital escolhido (mesmo quando ele não tem data),
        // senão o plano fica sendo medido contra a prova de outro concurso
        await definirDataProva(db, aluno.id, alvo.rows[0].id, alvo.rows[0].data_prova);
        const temPlano = await db.execute({
          sql: 'SELECT COUNT(*) AS n FROM cronograma WHERE aluno_id = ? AND edital_id = ?',
          args: [aluno.id, alvo.rows[0].id]
        });
        return res.status(200).json({
          ok: true, edital_id: alvo.rows[0].id, titulo: alvo.rows[0].titulo,
          // quando o edital nunca chegou a ter cronograma, o app manda gerar
          tem_cronograma: Number(temPlano.rows[0].n) > 0
        });
      }

      if (body.renomear) {
        const novo = String(body.titulo || '').trim().slice(0, 220);
        if (!novo) return res.status(400).json({ erro: 'Dê um nome ao edital' });
        await db.execute({
          sql: 'UPDATE editais SET titulo = ? WHERE id = ? AND aluno_id = ?',
          args: [novo, String(body.renomear), aluno.id]
        });
        return res.status(200).json({ ok: true });
      }

      // A banca é o que define o ESTILO das questões. A IA nem sempre acha o
      // nome no PDF, e há quem esteja estudando por um edital antigo sabendo
      // qual banca vai aplicar a prova nova. Então o aluno pode dizer.
      if (body.banca !== undefined) {
        const alvoId = String(body.edital_id || '').trim();
        const nova = String(body.banca || '').trim().slice(0, 80) || null;
        const r = await db.execute({
          sql: alvoId
            ? 'UPDATE editais SET banca = ? WHERE id = ? AND aluno_id = ?'
            : 'UPDATE editais SET banca = ? WHERE id = (SELECT edital_ativo FROM config WHERE aluno_id = ?) AND aluno_id = ?',
          args: alvoId ? [nova, alvoId, aluno.id] : [nova, aluno.id, aluno.id]
        });
        if (!r.rowsAffected) return res.status(404).json({ erro: 'Edital não encontrado' });
        return res.status(200).json({ ok: true, banca: nova });
      }

      if (body.apagar) {
        const alvoId = String(body.apagar);
        const existe = await db.execute({
          sql: 'SELECT id FROM editais WHERE id = ? AND aluno_id = ?', args: [alvoId, aluno.id]
        });
        if (!existe.rows.length) return res.status(404).json({ erro: 'Edital não encontrado' });

        await db.execute({ sql: 'DELETE FROM cronograma WHERE aluno_id = ? AND edital_id = ?', args: [aluno.id, alvoId] });
        await db.execute({
          sql: 'DELETE FROM topicos WHERE disciplina_id IN (SELECT id FROM disciplinas WHERE edital_id = ?)',
          args: [alvoId]
        });
        await db.execute({ sql: 'DELETE FROM disciplinas WHERE edital_id = ?', args: [alvoId] });
        await db.execute({ sql: 'DELETE FROM editais WHERE id = ? AND aluno_id = ?', args: [alvoId, aluno.id] });

        // se o apagado era o que estava em estudo, adota o mais recente que sobrou
        let novoAtivo = null;
        if (ativo && ativo.id === alvoId) {
          const resta = await db.execute({
            sql: 'SELECT id, data_prova FROM editais WHERE aluno_id = ? ORDER BY criado_em DESC LIMIT 1', args: [aluno.id]
          });
          if (resta.rows.length) {
            await marcarEditalAtivo(db, aluno.id, resta.rows[0].id);
            await definirDataProva(db, aluno.id, resta.rows[0].id, resta.rows[0].data_prova);
            novoAtivo = resta.rows[0].id;
          }
        }
        return res.status(200).json({ ok: true, ativo: novoAtivo });
      }

      return res.status(400).json({ erro: 'Diga o que fazer: ativar, renomear, apagar ou banca' });
    }

    /* ---------------- GET: a lista com a evolução ---------------- */
    const eds = await db.execute({
      sql: 'SELECT id, titulo, data_prova, banca, cargo, criado_em FROM editais WHERE aluno_id = ? ORDER BY criado_em DESC',
      args: [aluno.id]
    });
    if (!eds.rows.length) return res.status(200).json({ editais: [], ativo: null });

    // números de todos os editais de uma vez só: uma consulta por métrica,
    // em vez de uma por edital (a conta pode ter muitos)
    const ocultos = await assuntosRepetidos(db, aluno.id);
    const conteudo = await db.execute({
      sql: `SELECT d.edital_id AS eid, d.id AS disc, t.id AS topico_id, t.peso
            FROM disciplinas d LEFT JOIN topicos t ON t.disciplina_id = d.id
            WHERE d.edital_id IN (SELECT id FROM editais WHERE aluno_id = ?)`,
      args: [aluno.id]
    });
    const plano = await db.execute({
      sql: `SELECT id, edital_id, topico_id, parte, status, horas, data
            FROM cronograma WHERE aluno_id = ? AND edital_id IS NOT NULL ORDER BY ordem`,
      args: [aluno.id]
    });

    const porId = {};
    for (const r of conteudo.rows) {
      const p = porId[r.eid] = porId[r.eid] || { vistas: new Set(), discs: 0, tops: 0, horas: 0 };
      p.vistas.add(r.disc); p.discs = p.vistas.size;
      if (r.topico_id && !ocultos.has(r.topico_id)) { p.tops++; p.horas += Number(r.peso) || 0; }
    }
    const planoPorId = {};
    // a mesma sessão gravada duas vezes conta uma vez só
    for (const r of semRepetidas(plano.rows, ocultos)) {
      const p = planoPorId[r.edital_id] = planoPorId[r.edital_id] || { sessoes: 0, feitas: 0, horas_plano: 0, horas_feitas: 0, datas: new Set(), termina_em: null };
      const h = Number(r.horas) || 0;
      p.sessoes++; p.horas_plano += h; p.datas.add(r.data);
      if (r.status === 'concluido') { p.feitas++; p.horas_feitas += h; }
      if (!p.termina_em || r.data > p.termina_em) p.termina_em = r.data;
    }
    Object.values(planoPorId).forEach(p => { p.dias = p.datas.size; });
    // o mesmo edital cadastrado duas vezes: a cópia aparece marcada e não entra na soma
    const copias = await repetidos(db, aluno.id, ativo ? ativo.id : null);
    // o mesmo concurso com outra data também sai da frente: um plano só na tela
    const doConcurso = await repetidos(db, aluno.id, ativo ? ativo.id : null, { outraData: true });
    const outrasDatas = eds.rows.length > 1 ? await datasEmConflito(db, aluno.id) : {};

    const lista = eds.rows.map(e => {
      const c = porId[e.id] || { discs: 0, tops: 0, horas: 0 };
      const p = planoPorId[e.id] || { sessoes: 0, feitas: 0, horas_plano: 0, horas_feitas: 0, dias: 0, termina_em: null };
      return {
        id: e.id, titulo: e.titulo, banca: e.banca || null, cargo: e.cargo || null,
        data_prova: dataValida(e.data_prova), dias_para_prova: diasAte(e.data_prova),
        repetido: !!copias[e.id], copia_de: doConcurso[e.id] || null, outras_datas: outrasDatas[e.id] || [],
        criado_em: e.criado_em,
        ativo: !!(ativo && ativo.id === e.id),
        n_disciplinas: c.discs, n_topicos: c.tops,
        horas_edital: Math.round(c.horas * 10) / 10,
        tem_cronograma: p.sessoes > 0,
        sessoes: p.sessoes, concluidas: p.feitas,
        percentual: pct(p.feitas, p.sessoes),
        horas_feitas: Math.round(p.horas_feitas * 10) / 10,
        horas_plano: Math.round(p.horas_plano * 10) / 10,
        dias_de_estudo: p.dias, termina_em: p.termina_em
      };
    });

    const valem = lista.filter(e => !e.repetido);
    const soma = k => Math.round(valem.reduce((n, e) => n + e[k], 0) * 10) / 10;
    return res.status(200).json({
      editais: lista, ativo: ativo ? ativo.id : null, repetidos: lista.length - valem.length,
      soma: { editais: valem.length, horas_edital: soma('horas_edital'), horas_plano: soma('horas_plano'), horas_feitas: soma('horas_feitas') }
    });
  } catch (e) {
    return res.status(500).json({ erro: 'Erro ao ler seus editais', detalhe: String(e).slice(0, 200) });
  }
};
