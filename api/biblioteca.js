// Biblioteca do aluno: tudo o que já foi criado para ele, num lugar só.
// GET → { assuntos: [...], gravacoes: [...] }
//
// Os assuntos saem do cruzamento entre o cronograma dele e o catálogo de
// conteúdos já gerados — por isso mapa mental, infográfico e vídeo aparecem em
// qualquer aparelho: eles são desenhados na hora a partir do conteúdo.
// As gravações de voz ficam no aparelho onde foram feitas; aqui vem só a ficha
// (assunto, data, duração, fluência), para o aluno saber o que gravou e onde.
const { getDb, ensureSchema, alunoDoToken, cors, acessoDoAluno, editalAtivo, hojeLocal } = require('./_lib');
const { topicosSuspensos } = require('./_normas');
const { semRepetidas } = require('./_plano');
const { distinguir } = require('./_partes');
const { repetidos, assuntosRepetidos } = require('./_repetidos');
const { semRepetidosNaAula, chaveDoAssunto, primeiros, norma } = require('./_semelhanca');

const nomeDoAssunto = r => r.topico + (Number(r.partes) > 1 ? ' (parte ' + r.parte + ')' : '') + ' — ' + r.disciplina;
// a mesma leitura mandada duas vezes, e as leituras do mesmo assunto, ficam numa linha só, com a mais nova
function juntarGravacoes(lista) {
  const grupos = new Map();
  for (const g of lista) {
    const [t, d] = String(g.assunto).split(' — '), k = chaveDoAssunto(d || '', t) + '|' + ((t.match(/\(parte \d+\)/) || [''])[0]);
    const ja = grupos.get(k);
    if (!ja) { grupos.set(k, Object.assign({ vezes: 1, _q: [g] }, g)); continue; }
    const igual = x => Math.abs(Date.parse(x.quando) - Date.parse(g.quando)) < 120000 || (x.segundos && x.segundos === g.segundos && x.trecho && x.trecho === g.trecho);
    if (!ja._q.some(igual)) { ja._q.push(g); ja.vezes++; }
  }
  return [...grupos.values()].map(({ _q, ...g }) => g);
}

module.exports = async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET') return res.status(405).json({ erro: 'Use GET' });
  await ensureSchema();
  const aluno = await alunoDoToken(req);
  if (!aluno) return res.status(401).json({ erro: 'Entre na sua conta' });
  const acesso = await acessoDoAluno(aluno);
  if (!acesso.liberado) return res.status(402).json({ erro: 'Seu período de teste terminou', assinatura: acesso });

  const db = getDb();
  try {
    const linhas = await db.execute({
      sql: `SELECT c.id AS cron_id, c.data, c.status, c.parte, c.partes, c.horas,
                   t.id AS topico_id, t.nome AS topico, d.nome AS disciplina, d.ordem AS d_ordem, d.edital_id, e.data_prova
            FROM cronograma c
            JOIN topicos t ON t.id = c.topico_id
            JOIN disciplinas d ON d.id = t.disciplina_id
            JOIN editais e ON e.id = d.edital_id
            WHERE c.aluno_id = ? ORDER BY c.ordem`,
      args: [aluno.id]
    });

    // quais desses já têm pacote gerado (e áudio de estúdio pronto)
    const assuntos = [];
    // aula que já existe sem a pessoa ter aberto: foi escrita em segundo plano (a próxima do plano)
    const abertas = new Set(), abertasId = new Set();
    for (const x of (await db.execute({ sql: `SELECT DISTINCT assunto, CASE WHEN tipo = 'abriu_aula' THEN json_extract(detalhe, '$.cron_id') END AS cron FROM eventos WHERE aluno_id = ? AND assunto IS NOT NULL
        UNION SELECT assunto, NULL FROM progresso WHERE aluno_id = ?`, args: [aluno.id, aluno.id] })).rows) { abertas.add(norma(x.assunto)); if (x.cron) abertasId.add(x.cron); }
    const hoje = hojeLocal(), suspensos = await topicosSuspensos(db, aluno.id);
    // o mesmo concurso cadastrado de novo repetia cada assunto aqui: vale o edital em estudo
    const ativo = await editalAtivo(db, aluno.id);
    const copias = await repetidos(db, aluno.id, ativo ? ativo.id : null);
    const sessoes = await distinguir(db, semRepetidas(linhas.rows, await assuntosRepetidos(db, aluno.id)));
    for (const r of sessoes) {
      if (suspensos.has(r.topico_id)) continue;
      const chave = Number(r.partes) > 1 ? r.topico_id + ':' + r.parte + '/' + r.partes : r.topico_id;
      const c = await db.execute({ sql: 'SELECT json, criado_em FROM conteudos WHERE topico_id = ?', args: [chave] });
      if (!c.rows.length) continue;

      let p = {};
      try { p = semRepetidosNaAula(JSON.parse(c.rows[0].json)); } catch (_) {}

      let audios = [];
      try {
        const a = await db.execute({ sql: 'SELECT tipo FROM audios WHERE topico_id = ?', args: [chave] });
        audios = a.rows.map(x => x.tipo);
      } catch (_) {}

      assuntos.push({
        cron_id: r.cron_id,
        concurso: copias[r.edital_id] || r.edital_id,
        copia: !!copias[r.edital_id],
        topico_id: r.topico_id,
        topico: r.topico,
        disciplina: r.disciplina,
        subtitulo: Number(r.partes) > 1 ? r.subtitulo || null : p.subtitulo && norma(p.subtitulo) !== norma(r.topico) ? p.subtitulo : null,
        parte: Number(r.parte) || 1,
        partes: Number(r.partes) || 1,
        horas: r.horas || null,
        data: r.data,
        fora_da_prova: r.status !== 'concluido' && !!r.data_prova && r.data_prova >= hoje && r.data >= r.data_prova,
        automatico: r.status !== 'concluido' && !abertas.has(norma(nomeDoAssunto(r))) && !abertasId.has(r.cron_id),
        concluido: r.status === 'concluido',
        criado_em: c.rows[0].criado_em,
        tem_mapa: !!(p.mapa && (p.mapa.ramos || []).length),
        tem_numeros: !!(p.numeros || []).length,
        n_questoes: (p.questoes || []).length + (p.questoes_me || []).length,
        n_flashcards: (p.flashcards || []).length,
        audios
      });
    }

    // o mesmo assunto em outro edital também é uma linha só: vale o do edital em estudo, depois o já concluído
    const emEstudo = a => ativo && a.concurso === ativo.id && !a.copia ? 0 : 1;
    const ordem = assuntos.slice().sort((a, b) => emEstudo(a) - emEstudo(b) || a.copia - b.copia || b.concluido - a.concluido);
    // e se o outro plano dividiu o assunto em outro número de partes, valem só as partes do primeiro
    const divisao = {}, chave = a => chaveDoAssunto(a.disciplina, a.topico);
    for (const a of ordem) if (!(chave(a) in divisao)) divisao[chave(a)] = a.partes;
    const valem = ordem.filter(a => divisao[chave(a)] === a.partes);
    const ficam = new Set(primeiros(valem, valem.map(a => chave(a) + '|' + a.parte)));
    const unicos = assuntos.filter(a => ficam.has(a)).map(({ concurso, copia, ...a }) => a);

    // gravações de voz: a ficha fica no servidor, o áudio no aparelho
    const ev = await db.execute({
      sql: `SELECT assunto, detalhe, criado_em FROM eventos
            WHERE aluno_id = ? AND tipo = 'voz_alta' ORDER BY criado_em DESC LIMIT 100`,
      args: [aluno.id]
    });
    const gravacoes = juntarGravacoes(ev.rows.map(r => {
      let d = {};
      try { d = JSON.parse(r.detalhe || '{}'); } catch (_) {}
      return {
        assunto: r.assunto || 'Leitura',
        quando: r.criado_em,
        segundos: Number(d.segundos) || null,
        ppm: Number(d.ppm) || null,
        trecho: (d.transcricao || '').slice(0, 160) || null
      };
    }));
    const autos = unicos.filter(a => a.automatico);

    return res.status(200).json({
      assuntos: unicos,
      gravacoes,
      resumo: {
        assuntos: new Set(unicos.map(chave)).size, aulas: unicos.length,
        com_audio: unicos.filter(a => a.audios.length).length,
        gravacoes: gravacoes.length,
        automaticos: autos.length,
        automatico_em: autos.reduce((m, a) => (a.criado_em > m ? a.criado_em : m), '') || null
      }
    });
  } catch (e) {
    return res.status(500).json({ erro: 'Erro interno', detalhe: String(e).slice(0, 200) });
  }
};
