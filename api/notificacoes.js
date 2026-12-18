// Sininho do app.
// GET                    → { nao_lidas, itens: [...] } (as 30 mais recentes)
// POST {lida: id}        → marca uma como lida
// POST {todas: true}     → marca todas como lidas
const { getDb, ensureSchema, alunoDoToken, cors } = require('./_lib');

module.exports = async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  await ensureSchema();
  const aluno = await alunoDoToken(req);
  if (!aluno) return res.status(401).json({ erro: 'Entre na sua conta' });
  const db = getDb();
  try {
    if (req.method === 'GET') {
      const r = await db.execute({
        sql: `SELECT id, tipo, titulo, texto, link, lida, criado_em FROM notificacoes
              WHERE aluno_id = ? ORDER BY criado_em DESC LIMIT 30`,
        args: [aluno.id]
      });
      const n = await db.execute({
        sql: 'SELECT COUNT(*) AS n FROM notificacoes WHERE aluno_id = ? AND lida = 0',
        args: [aluno.id]
      });
      return res.status(200).json({ nao_lidas: Number(n.rows[0].n) || 0, itens: r.rows });
    }
    if (req.method === 'POST') {
      const b = req.body || {};
      if (b.lida) {
        await db.execute({ sql: 'UPDATE notificacoes SET lida = 1 WHERE id = ? AND aluno_id = ?', args: [String(b.lida), aluno.id] });
      } else if (b.todas) {
        await db.execute({ sql: 'UPDATE notificacoes SET lida = 1 WHERE aluno_id = ? AND lida = 0', args: [aluno.id] });
      } else return res.status(400).json({ erro: 'Diga qual aviso marcar como lido' });
      return res.status(200).json({ ok: true });
    }
    return res.status(405).json({ erro: 'Método não suportado' });
  } catch (e) {
    return res.status(500).json({ erro: 'Erro interno', detalhe: String(e).slice(0, 200) });
  }
};
