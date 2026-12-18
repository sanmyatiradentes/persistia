// Sininho do app: grava avisos na tabela notificacoes. Nunca derruba quem chamou.
//   notificar(db, alunoId, { tipo, titulo, texto, link })
//   notificarGestoras(db, { ... })  → um aviso para cada conta de ADMIN_EMAILS
const { agora, id } = require('./_lib');

async function notificar(db, alunoId, { tipo, titulo, texto, link }) {
  if (!alunoId || !titulo) return;
  try {
    await db.execute({
      sql: 'INSERT INTO notificacoes (id, aluno_id, tipo, titulo, texto, link, lida, criado_em) VALUES (?,?,?,?,?,?,0,?)',
      args: [id(), String(alunoId), tipo || null, String(titulo).slice(0, 140),
             texto ? String(texto).slice(0, 300) : null, link || null, agora()]
    });
  } catch (e) { console.warn('notificação falhou', String(e).slice(0, 200)); }
}

async function notificarGestoras(db, aviso, excetoId) {
  const lista = String(process.env.ADMIN_EMAILS || '').split(',').map(e => e.trim().toLowerCase()).filter(Boolean);
  if (!lista.length) return;
  try {
    const r = await db.execute({
      sql: `SELECT id FROM alunos WHERE lower(email) IN (${lista.map(() => '?').join(',')})`,
      args: lista
    });
    for (const a of r.rows) if (a.id !== excetoId) await notificar(db, a.id, aviso);
  } catch (e) { console.warn('notificação às gestoras falhou', String(e).slice(0, 200)); }
}

module.exports = { notificar, notificarGestoras };
