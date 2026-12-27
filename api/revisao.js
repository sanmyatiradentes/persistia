// Revisão do dia e caderno de erros.
// GET                       → revisão de hoje: assuntos vencidos + erros vencidos,
//                             questões misturadas entre disciplinas (intercaladas)
// GET ?caderno=1            → caderno de erros completo
// POST {erro: {topico_id, parte, partes, questao}}           → anota uma questão errada
// POST {resultado: {topicos: [{topico_id, parte, acertos, total}], erros: [{id, acertou}]}}
const { getDb, ensureSchema, alunoDoToken, cors, editalAtivo } = require('./_lib');
const R = require('./_revisao');
const { topicosSuspensos } = require('./_normas');
const { denunciadas, semDenunciadas, chaveDaQuestao, soConferidas } = require('./_questoes');

const MAX_ASSUNTOS = 4;      // assuntos por revisão (os outros ficam para amanhã)
const POR_ASSUNTO = 3;       // questões de cada assunto
const MAX_ERROS = 5;         // erros do caderno por revisão

function embaralhar(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

async function pacoteDe(db, topicoId, parte, partes) {
  const chave = Number(partes) > 1 ? topicoId + ':' + parte + '/' + partes : topicoId;
  for (const k of [chave, chave + '::pratica']) {
    const r = await db.execute({ sql: 'SELECT json FROM conteudos WHERE topico_id = ?', args: [k] });
    if (r.rows.length) { try { return JSON.parse(r.rows[0].json); } catch (_) { /* segue */ } }
  }
  return null;
}

// Quais questões do caderno passaram pela conferência: a guardada no caderno não leva a
// marca, então o selo sumia nela. Olha a aula de onde ela veio.
async function comSelo(db, erros) {
  const chaveAula = e => Number(e.partes) > 1 ? e.topico_id + ':' + e.parte + '/' + e.partes : e.topico_id;
  const aulas = {};
  for (const e of erros) if (e.topico_id) aulas[chaveAula(e)] = e;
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
  const hoje = R.hojeISO();
  // norma local sem texto oficial: nem revisão, nem caderno, porque veio de memória
  const suspensos = await topicosSuspensos(db, aluno.id);
  const fora = await denunciadas(db);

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

    const url = new URL(req.url, 'http://x');
    if (url.searchParams.get('caderno')) {
      const r = await db.execute({
        sql: `SELECT e.id, e.topico_id, e.questao, e.acertos_seguidos, e.vezes_errada, e.dominado, e.proxima, e.criado_em,
                     e.parte, e.partes, t.nome AS topico, d.nome AS disciplina
              FROM erros e LEFT JOIN topicos t ON t.id = e.topico_id LEFT JOIN disciplinas d ON d.id = t.disciplina_id
              WHERE e.aluno_id = ? AND (e.edital_id = ? OR e.edital_id IS NULL OR ? IS NULL)
              ORDER BY e.dominado, e.atualizado_em DESC LIMIT 400`,
        args: [aluno.id, editalId, editalId]
      });
      const selo = await comSelo(db, r.rows);
      return res.status(200).json({
        erros: r.rows.filter(x => !suspensos.has(x.topico_id) && !fora.has(chaveDaQuestao(JSON.parse(x.questao)))).map(x => ({
          id: x.id, questao: JSON.parse(x.questao), topico: x.topico, disciplina: x.disciplina,
          parte: x.parte, partes: x.partes, vezes_errada: x.vezes_errada, conferida: selo.has(chaveDaQuestao(JSON.parse(x.questao))),
          dominado: !!x.dominado, acertos_seguidos: x.acertos_seguidos, devido: !x.dominado && x.proxima <= hoje
        }))
      });
    }

    // quem já tinha sessões concluídas antes da revisão existir: elas entram
    // na revisão a partir de hoje (uma vez só; depois seguem a escada normal)
    if (editalId) {
      await db.execute({
        sql: `INSERT OR IGNORE INTO revisoes (aluno_id, edital_id, topico_id, parte, partes, etapa, proxima, atualizado_em)
              SELECT aluno_id, edital_id, topico_id, COALESCE(parte, 1), COALESCE(partes, 1), 0, ?, ?
              FROM cronograma WHERE aluno_id = ? AND edital_id = ? AND status = 'concluido'`,
        args: [hoje, new Date().toISOString(), aluno.id, editalId]
      });
    }

    // assuntos vencidos: reforço primeiro, depois o mais atrasado
    const venc = await db.execute({
      sql: `SELECT r.topico_id, r.parte, r.partes, r.etapa, r.reforco, r.proxima, t.nome AS topico, d.nome AS disciplina
            FROM revisoes r JOIN topicos t ON t.id = r.topico_id JOIN disciplinas d ON d.id = t.disciplina_id
            WHERE r.aluno_id = ? AND r.proxima <= ? AND (r.edital_id = ? OR ? IS NULL)
            ORDER BY r.reforco DESC, r.proxima, r.atualizado_em`,
      args: [aluno.id, hoje, editalId, editalId]
    });
    const errosVenc = await db.execute({
      sql: `SELECT e.id, e.questao, e.topico_id, e.parte, e.partes, e.chave, t.nome AS topico, d.nome AS disciplina
            FROM erros e LEFT JOIN topicos t ON t.id = e.topico_id LEFT JOIN disciplinas d ON d.id = t.disciplina_id
            WHERE e.aluno_id = ? AND e.dominado = 0 AND e.proxima <= ? AND (e.edital_id = ? OR e.edital_id IS NULL OR ? IS NULL)
            ORDER BY e.proxima LIMIT ?`,
      args: [aluno.id, hoje, editalId, editalId, MAX_ERROS]
    });
    const usadas = new Set(errosVenc.rows.map(e => e.chave));

    const assuntos = [], questoes = [];
    for (const v of venc.rows) {
      if (assuntos.length >= MAX_ASSUNTOS) break;
      if (suspensos.has(v.topico_id)) continue;
      const guardado = semDenunciadas(await pacoteDe(db, v.topico_id, v.parte, v.partes), fora);
      if (!guardado) continue;
      const p = soConferidas(guardado, v.disciplina + '\n' + v.topico);   // só gabarito já conferido
      const ce = embaralhar((p.questoes || []).filter(q => q && q.enunciado && !usadas.has(R.chaveDaQuestao(q))));
      const me = embaralhar((p.questoes_me || []).filter(q => q && q.enunciado && Array.isArray(q.alternativas) && !usadas.has(R.chaveDaQuestao(q))));
      // de preferência 2 de Certo/Errado e 1 de múltipla escolha
      const escolha = ce.slice(0, me.length ? POR_ASSUNTO - 1 : POR_ASSUNTO).concat(me.slice(0, 1));
      if (escolha.length < POR_ASSUNTO) escolha.push(...ce.slice(escolha.length, POR_ASSUNTO));
      if (!escolha.length) continue;
      const cron = await db.execute({
        sql: 'SELECT id FROM cronograma WHERE aluno_id = ? AND topico_id = ? AND COALESCE(parte, 1) = ? LIMIT 1',
        args: [aluno.id, v.topico_id, Number(v.parte) || 1]
      });
      assuntos.push({
        topico_id: v.topico_id, parte: v.parte, partes: v.partes, topico: v.topico, disciplina: v.disciplina,
        etapa: v.etapa, reforco: !!v.reforco, cron_id: (cron.rows[0] || {}).id || null, questoes: escolha.length
      });
      for (const q of escolha) {
        questoes.push({
          origem: 'revisao', conferida: true, topico_id: v.topico_id, parte: v.parte, partes: v.partes, topico: v.topico, disciplina: v.disciplina,
          tipo: Array.isArray(q.alternativas) ? 'me' : 'ce', enunciado: q.enunciado, alternativas: q.alternativas,
          correta: q.correta, gabarito: q.gabarito, comentario: q.comentario
        });
      }
    }
    const selo = await comSelo(db, errosVenc.rows);
    let errosNaRevisao = 0;
    for (const e of errosVenc.rows) {
      if (suspensos.has(e.topico_id) || fora.has(e.chave)) continue;
      let q; try { q = JSON.parse(e.questao); } catch (_) { continue; }
      errosNaRevisao++;
      questoes.push(Object.assign({}, q, { origem: 'erro', erro_id: e.id, conferida: selo.has(chaveDaQuestao(q)), topico_id: e.topico_id, parte: e.parte,
        partes: e.partes, topico: e.topico, disciplina: e.disciplina }));
    }

    const nfc = (await R.filaDeCartoes(db, aluno.id, editalId)).devidos.length, dose = Math.min(R.DOSE_CARTOES, nfc);
    // o mesmo recorte da lista do caderno (?caderno=1), senão o botão dizia um número e a lista outro
    const cad = (await db.execute({
      sql: `SELECT topico_id, chave, dominado FROM erros WHERE aluno_id = ? AND (edital_id = ? OR edital_id IS NULL OR ? IS NULL)
            ORDER BY dominado, atualizado_em DESC LIMIT 400`,
      args: [aluno.id, editalId, editalId]
    })).rows.filter(x => !suspensos.has(x.topico_id) && !fora.has(x.chave));

    return res.status(200).json({
      assuntos,
      assuntos_vencidos: venc.rows.length,
      // intercaladas: disciplinas misturadas, como na prova
      questoes: embaralhar(questoes),
      erros_vencidos: errosNaRevisao,
      fc_vencidos: nfc,
      caderno: { total: cad.length, ativos: cad.filter(x => !Number(x.dominado)).length },
      // dose do dia: o app traz no máximo 20 cartões por vez. Mostrar "284 cartões, 76 min"
      // assustava e travava a entrada na aula (13/12/2026).
      fc_hoje: dose,
      minutos: Math.max(1, Math.round(questoes.length * 1.2 + dose * 0.25))
    });
  } catch (e) {
    return res.status(500).json({ erro: 'Erro interno', detalhe: String(e).slice(0, 200) });
  }
};
