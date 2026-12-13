// Registra um evento de estudo e atualiza o progresso do verbo.
// POST {tipo, assunto, verbo, status?, detalhe?}
const { registrar } = require('./_acompanha');
const { getDb, ensureSchema, agora, id, alunoDoToken, cors, iniciarTeste, editalAtivo, avisarGestora, ehAdmin } = require('./_lib');

// Traduz os eventos que o site já manda para o catálogo da Central.
// Só vai o nome do que aconteceu; do "detalhe" passam apenas campos curtos e seguros.
function paraCentral(tipo, verbo, status, detalhe) {
  const d = detalhe || {};
  if (tipo === 'edital_iniciou') return { tipo: 'passo', passo: 'edital_enviado', status: 'iniciado', detalhe: { origem: d.origem } };
  if (tipo === 'edital_pronto') return { tipo: 'passo', passo: 'edital_enviado', status: 'concluido', detalhe: { disciplinas: d.disciplinas } };
  // o aviso na hora deste já sai pela PersisteIA (avisarGestora abaixo): chave_passo fica falso para não repetir
  if (tipo === 'edital_falhou') return { tipo: 'passo', passo: 'edital_enviado', status: 'falhou', detalhe: { erro: d.erro, passo: d.passo } };
  if (tipo === 'cadastro_passo') return { tipo: 'passo', passo: 'boas_vindas_' + String(d.passo || ''), status: 'concluido' };
  if (tipo === 'abriu_hoje') return { tipo: 'acesso', pagina: '/#hoje' };
  if (tipo === 'saiu_esperando') return { tipo: 'passo', passo: 'esperar_aula', status: 'iniciado', detalhe: { segundos: Math.round((Number(d.ms) || 0) / 1000) } };
  if (tipo === 'clicou_pagar') return { tipo: 'acao', detalhe: { acao: 'clicou_pagar', plano: d.plano } };
  if (verbo) {
    const st = status === 'concluido' ? 'concluido' : status === 'desfeito' ? 'falhou' : 'iniciado';
    return { tipo: 'passo', passo: 'verbo_' + verbo, status: st, detalhe: { atividade: tipo } };
  }
  return { tipo: 'acao', detalhe: { acao: tipo } };
}

module.exports = async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ erro: 'Use POST' });
  await ensureSchema();
  const aluno = await alunoDoToken(req);
  if (!aluno) return res.status(401).json({ erro: 'Entre na sua conta' });

  const { tipo, assunto, verbo, status, detalhe } = req.body || {};
  if (!tipo) return res.status(400).json({ erro: 'tipo é obrigatório' });

  const db = getDb();
  try {
    // o edital em que a aluna está estudando agora: a Evolução mostra cada edital separado
    let edital = null;
    try { edital = await editalAtivo(db, aluno.id); } catch (_) {}
    await db.execute({
      sql: 'INSERT INTO eventos (id, aluno_id, tipo, assunto, verbo, detalhe, criado_em, edital_id) VALUES (?,?,?,?,?,?,?,?)',
      args: [id(), aluno.id, String(tipo), assunto || null, verbo || null,
             detalhe ? JSON.stringify(detalhe).slice(0, 2000) : null, agora(), edital ? edital.id : null]
    });
    // Central de clientes: o que a aluna faz vira passo/ação no acompanhamento (sem conteúdo do estudo)
    await registrar({ ...paraCentral(String(tipo), verbo, status, detalhe), cliente_id: aluno.id, email: aluno.email, req });
    // edital que não saiu: a gestora fica sabendo na hora, com o motivo, para socorrer o aluno
    if (String(tipo) === 'edital_falhou' && !ehAdmin(aluno.email)) {
      const d = detalhe || {}, e = s => String(s == null ? '' : s).replace(/[<>&]/g, '');
      await avisarGestora({
        assunto: '⚠ Edital não foi analisado: ' + e(aluno.nome || aluno.email),
        titulo: 'Um aluno não conseguiu analisar o edital',
        corpo: '<p style="margin:0 0 10px"><b>' + e(aluno.nome) + '</b> (' + e(aluno.email) + ')</p>' +
               '<p style="margin:0 0 10px">Erro: <b>' + e(d.erro) + '</b>' + (d.detalhe ? '<br><small>' + e(d.detalhe) + '</small>' : '') + '</p>' +
               '<p style="margin:0">Passo: ' + e(d.passo) + ' · origem: ' + e(d.origem) + ' · disciplinas lidas: ' + e(d.feitas) + ' de ' + e(d.disciplinas) + ' · tentativa nº ' + e(d.tentativa) + '</p>'
      });
    }
    // apertou "concluído" sem querer: desfaz o verbo (13/12/2026)
    if (String(tipo) === 'verbo_desfeito' && assunto && verbo) {
      await db.execute({ sql: 'DELETE FROM progresso WHERE aluno_id = ? AND assunto = ? AND verbo = ?', args: [aluno.id, String(assunto), String(verbo)] });
      return res.status(200).json({ ok: true });
    }
    if (assunto && verbo) {
      await db.execute({
        sql: `INSERT INTO progresso (aluno_id, assunto, verbo, status, atualizado_em) VALUES (?,?,?,?,?)
              ON CONFLICT(aluno_id, assunto, verbo) DO UPDATE SET
                -- verbo concluído não volta para "em andamento" (rever um cartão
                -- ou responder mais uma questão depois de terminar desfazia o feito)
                status = CASE WHEN progresso.status = 'concluido' THEN 'concluido' ELSE excluded.status END,
                atualizado_em=excluded.atualizado_em`,
        args: [aluno.id, String(assunto), String(verbo), status || 'concluido', agora()]
      });
      // primeira atividade de estudo concluída: é aqui que os dias de teste começam a contar
      if ((status || 'concluido') === 'concluido') await iniciarTeste(aluno.id);
    }
    return res.status(200).json({ ok: true });
  } catch (e) {
    return res.status(500).json({ erro: 'Erro interno', detalhe: String(e).slice(0, 200) });
  }
};
