// Revisão do dia e caderno de erros.
// GET                       → revisão de hoje: assuntos vencidos + erros vencidos,
//                             questões misturadas entre disciplinas (intercaladas)
// GET ?caderno=1            → caderno de erros completo
// POST {erro: {topico_id, parte, partes, questao}}           → anota uma questão errada
// POST {resultado: {topicos: [{topico_id, parte, acertos, total}], erros: [{id, acertou}]}}
const { getDb, ensureSchema, alunoDoToken, cors, editalAtivo } = require('./_lib');
const R = require('./_revisao');
const { numerosDoAluno, chavePacote } = require('./_numeros');
const { chaveDaQuestao, soConferidas } = require('./_questoes');
const { distinguir } = require('./_partes');
const { fontesDaQuestao } = require('./_escrita');
const fontes = (q, x) => fontesDaQuestao(q, x.disciplina + '\n' + x.topico);

function embaralhar(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// Quais questões do caderno passaram pela conferência: a guardada no caderno não leva a
// marca, então o selo sumia nela. Olha a aula de onde ela veio.
async function comSelo(db, erros) {
  const aulas = {};
  for (const e of erros) if (e.topico_id) aulas[chavePacote(e)] = e;
  const ks = Object.keys(aulas), ok = new Set();
  for (let i = 0; i < ks.length; i += 40) {
    const lote = ks.slice(i, i + 40);
    const r = await db.execute({
      sql: `SELECT topico_id, json_extract(json, '$.questoes') AS ce, json_extract(json, '$.questoes_me') AS me,
                   json_extract(json, '$.conferido_em') AS conferido_em, json_extract(json, '$.gabarito_v') AS gabarito_v
            FROM conteudos WHERE topico_id IN (${lote.map(() => '?').join(',')})`, args: lote
    });
    for (const x of r.rows) {
      const a = aulas[x.topico_id]; let p;
      try { p = { questoes: JSON.parse(x.ce || '[]'), questoes_me: JSON.parse(x.me || '[]'), conferido_em: x.conferido_em, gabarito_v: x.gabarito_v }; } catch (_) { continue; }
      p = soConferidas(p, a.disciplina + '\n' + a.topico);
      for (const q of (p.questoes || []).concat(p.questoes_me || [])) if (q && q.enunciado) ok.add(chaveDaQuestao(q));
    }
  }
  return ok;
}

module.exports = async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  await ensureSchema();
  const aluno = await alunoDoToken(req);
  if (!aluno) return res.status(401).json({ erro: 'Entre na sua conta' });
  const db = getDb();
  const edital = await editalAtivo(db, aluno.id);
  const editalId = edital ? edital.id : null;

  try {
    if (req.method === 'POST') {
      const b = req.body || {};
      // "esta questão está errada": sai para todos até a gestora restaurar
      if (b.denunciar && b.denunciar.questao && b.denunciar.questao.enunciado) {
        const q = b.denunciar.questao;
        await db.execute({
          sql: `INSERT INTO questoes_denunciadas (chave, topico_id, enunciado, motivo, aluno_id, criado_em) VALUES (?,?,?,?,?,?)
                ON CONFLICT(chave) DO UPDATE SET vezes = vezes + 1, restaurada = 0, motivo = COALESCE(excluded.motivo, motivo)`,
          args: [chaveDaQuestao(q), b.denunciar.topico_id || null, String(q.enunciado).slice(0, 2000),
                 b.denunciar.motivo ? String(b.denunciar.motivo).slice(0, 500) : null, aluno.id, new Date().toISOString()]
        });
        return res.status(200).json({ ok: true });
      }
      if (b.erro && b.erro.questao) {
        await R.anotarErro(db, aluno.id, editalId, b.erro.topico_id, b.erro.parte, b.erro.partes, b.erro.questao);
        return res.status(200).json({ ok: true });
      }
      if (b.resultado) {
        const saida = [];
        for (const t of (b.resultado.topicos || [])) {
          const r = await R.registrarRevisao(db, aluno.id, String(t.topico_id), t.parte, Number(t.acertos) || 0, Number(t.total) || 0);
          if (r) saida.push(Object.assign({ topico_id: t.topico_id, parte: t.parte }, r));
        }
        for (const e of (b.resultado.erros || [])) await R.registrarErro(db, aluno.id, String(e.id), !!e.acertou);
        return res.status(200).json({ ok: true, topicos: saida });
      }
      return res.status(400).json({ erro: 'Pedido inválido' });
    }

    const n = await numerosDoAluno(db, aluno.id, editalId), hoje = n.numeros.dia;
    const url = new URL(req.url, 'http://x');
    if (url.searchParams.get('caderno')) {
      await distinguir(db, n.caderno);
      const selo = await comSelo(db, n.caderno);
      return res.status(200).json({
        numeros: n.numeros,
        erros: n.caderno.map(x => ({
          id: x.id, questao: x.questao, topico: x.topico, disciplina: x.disciplina,
          parte: x.parte, partes: x.partes, subtitulo: x.subtitulo, homonimo: x.homonimo, vezes_errada: x.vezes_errada, fontes: fontes(x.questao, x), conferida: selo.has(chaveDaQuestao(x.questao)),
          dominado: !!x.dominado, acertos_seguidos: x.acertos_seguidos, devido: !x.dominado && x.proxima <= hoje
        }))
      });
    }

    const assuntos = [], questoes = [];
    await distinguir(db, n.assuntos.concat(n.errosHoje));
    for (const v of n.assuntos) {
      const cron = await db.execute({
        sql: 'SELECT id FROM cronograma WHERE aluno_id = ? AND topico_id = ? AND COALESCE(parte, 1) = ? LIMIT 1',
        args: [aluno.id, v.topico_id, Number(v.parte) || 1]
      });
      assuntos.push({
        topico_id: v.topico_id, parte: v.parte, partes: v.partes, subtitulo: v.subtitulo, homonimo: v.homonimo, topico: v.topico, disciplina: v.disciplina,
        etapa: v.etapa, reforco: !!v.reforco, cron_id: (cron.rows[0] || {}).id || null, questoes: v.nCe + v.nMe
      });
      for (const q of embaralhar(v.ce).slice(0, v.nCe).concat(embaralhar(v.me).slice(0, v.nMe))) {
        questoes.push({
          origem: 'revisao', conferida: true, topico_id: v.topico_id, parte: v.parte, partes: v.partes, subtitulo: v.subtitulo, homonimo: v.homonimo, topico: v.topico, disciplina: v.disciplina,
          tipo: Array.isArray(q.alternativas) ? 'me' : 'ce', enunciado: q.enunciado, alternativas: q.alternativas,
          correta: q.correta, gabarito: q.gabarito, comentario: q.comentario, fontes: fontes(q, v)
        });
      }
    }
    const selo = await comSelo(db, n.errosHoje);
    for (const e of n.errosHoje) {
      questoes.push(Object.assign({}, e.questao, { origem: 'erro', erro_id: e.id, fontes: fontes(e.questao, e), conferida: selo.has(chaveDaQuestao(e.questao)), topico_id: e.topico_id, parte: e.parte,
        partes: e.partes, subtitulo: e.subtitulo, homonimo: e.homonimo, topico: e.topico, disciplina: e.disciplina }));
    }

    const N = n.numeros;
    return res.status(200).json({
      numeros: N,
      assuntos,
      assuntos_vencidos: N.assuntos.total,
      // intercaladas: disciplinas misturadas, como na prova
      questoes: embaralhar(questoes),
      erros_vencidos: N.erros.hoje,
      fc_vencidos: N.cartoes.total,
      caderno: N.caderno,
      fc_hoje: N.cartoes.dose,
      minutos: N.minutos
    });
  } catch (e) {
    return res.status(500).json({ erro: 'Erro interno', detalhe: String(e).slice(0, 200) });
  }
};
