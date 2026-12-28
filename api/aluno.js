// GET: perfil + config do aluno logado (401 sem token — sinaliza que a API existe).
// POST: salva config {data_prova, horas_dia, dias_semana}. Só muda o campo que vier no pedido.
const { getDb, ensureSchema, agora, alunoDoToken, cors, acessoDoAluno, editalAtivo, definirDataProva, dataValida, diasAte } = require('./_lib');
const { numerosDoAluno } = require('./_numeros');
const { assuntosRepetidos } = require('./_repetidos');
const { limitarHoras, limitarDias, replanejar } = require('./_plano');

module.exports = async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  await ensureSchema();
  const aluno = await alunoDoToken(req);
  if (!aluno) return res.status(401).json({ erro: 'Entre na sua conta' });
  const db = getDb();

  try {
    if (req.method === 'GET') {
      const ev = await db.execute({ sql: 'SELECT COUNT(*) AS n FROM eventos WHERE aluno_id = ?', args: [aluno.id] });
      // o edital em estudo é o ATIVO, não simplesmente o último cadastrado:
      // a conta pode guardar vários e o aluno escolhe qual está seguindo
      const editalAtual = await editalAtivo(db, aluno.id);
      const { numeros } = await numerosDoAluno(db, aluno.id, editalAtual ? editalAtual.id : null);
      // lida depois do edital ativo, que acerta a data da prova quando ela estava em dois lugares
      const c = await db.execute({ sql: 'SELECT data_prova, horas_dia, dias_semana FROM config WHERE aluno_id = ?', args: [aluno.id] });
      let nTopicos = 0, horasEdital = 0, editalData = null, editalTitulo = null;
      if (editalAtual) {
        editalData = editalAtual.data_prova || null;
        editalTitulo = editalAtual.titulo || null;
        const nt = await db.execute({
          sql: `SELECT t.id, t.peso FROM topicos t JOIN disciplinas d ON d.id = t.disciplina_id WHERE d.edital_id = ?`,
          args: [editalAtual.id]
        });
        const ocultos = await assuntosRepetidos(db, aluno.id), tops = nt.rows.filter(t => !ocultos.has(t.id));
        nTopicos = tops.length;
        horasEdital = tops.reduce((n, t) => n + (Number(t.peso) || 0), 0);
      }
      const acesso = await acessoDoAluno(aluno);
      return res.status(200).json({
        nome: aluno.nome, email: aluno.email,
        assinatura: acesso, admin: acesso.admin,
        config: c.rows[0] || null,
        tem_edital: !!editalAtual,
        edital_titulo: editalTitulo,
        edital_data_prova: editalData,
        // a data que todas as telas usam, e a contagem feita aqui
        data_prova: editalAtual ? editalData : dataValida((c.rows[0] || {}).data_prova),
        dias_para_prova: diasAte(editalAtual ? editalData : (c.rows[0] || {}).data_prova),
        n_topicos: nTopicos, horas_edital: horasEdital,
        eventos: Number(ev.rows[0].n),
        flashcards_devidos: numeros.cartoes.total, numeros
      });
    }

    if (req.method === 'POST') {
      const b = req.body || {};
      if (b.data_prova && !dataValida(b.data_prova)) return res.status(400).json({ erro: 'Essa data não existe. Confira o dia e o mês.' });
      const horas = Number(b.horas_dia) > 0 ? limitarHoras(b.horas_dia) : null;
      const dias = Number(b.dias_semana) > 0 ? limitarDias(b.dias_semana) : null;
      await db.execute({
        sql: `INSERT INTO config (aluno_id, horas_dia, dias_semana, atualizado_em)
              VALUES (?,?,?,?)
              ON CONFLICT(aluno_id) DO UPDATE SET
                horas_dia=COALESCE(excluded.horas_dia, config.horas_dia), dias_semana=COALESCE(excluded.dias_semana, config.dias_semana),
                atualizado_em=excluded.atualizado_em`,
        args: [aluno.id, horas, dias, agora()]
      });
      if ('data_prova' in b) {
        const edital = await editalAtivo(db, aluno.id);
        const nova = dataValida(b.data_prova);
        if (edital) {
          await definirDataProva(db, aluno.id, edital.id, nova);
          // prova mais perto ou mais longe: o que falta estudar se distribui de novo
          if (nova !== (edital.data_prova || null)) {
            await replanejar(db, aluno.id, Object.assign({}, edital, { data_prova: nova }), { forcar: true })
              .catch(e => console.warn('[plano] data nova', String(e).slice(0, 200)));
          }
        } else {
          await db.execute({ sql: 'UPDATE config SET data_prova = ? WHERE aluno_id = ?', args: [nova, aluno.id] });
        }
        return res.status(200).json({ ok: true, data_prova: nova, dias_para_prova: diasAte(nova) });
      }
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ erro: 'Método não suportado' });
  } catch (e) {
    return res.status(500).json({ erro: 'Erro interno', detalhe: String(e).slice(0, 200) });
  }
};
