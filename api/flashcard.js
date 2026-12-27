// Flashcards com repetição espaçada (agenda simplificada estilo SM-2).
// POST {frente, verso, origem?}            → cria
// GET                                       → a dose de agora (até 20) e o total da fila
// POST {revisar: id, nota: 0|1|2}           → 0 errei · 1 quase · 2 fácil
const crypto = require('crypto');
const { getDb, ensureSchema, agora, id, alunoDoToken, cors, editalAtivo } = require('./_lib');
const { filaDeCartoes, igualar, chavesDoCartao, DOSE_CARTOES } = require('./_revisao');

function proxima(intervaloAtual, nota) {
  // dias: errei → 10 min; quase → 1 dia; fácil → dobra (mín. 4 dias)
  if (nota === 0) return { dias: 10 / 1440 };
  if (nota === 1) return { dias: 1 };
  return { dias: Math.max(4, (Number(intervaloAtual) || 2) * 2) };
}

module.exports = async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  await ensureSchema();
  const aluno = await alunoDoToken(req);
  if (!aluno) return res.status(401).json({ erro: 'Entre na sua conta' });
  const db = getDb();

  try {
    if (req.method === 'GET') {
      const url = new URL(req.url, 'http://x');
      // ?tudo=1 → o baralho inteiro (para a tela "abrir todos os cartões"),
      // com o nome do tópico de origem e a marca de quem já está vencido.
      const edital = await editalAtivo(db, aluno.id), editalId = edital ? edital.id : null;
      if (url.searchParams.get('tudo')) {
        const { todos, devidos } = await filaDeCartoes(db, aluno.id, editalId, { baralho: true });
        return res.status(200).json({ todos, devidos, total: devidos.length });
      }
      const { devidos } = await filaDeCartoes(db, aluno.id, editalId);
      return res.status(200).json({ devidos: devidos.slice(0, DOSE_CARTOES), total: devidos.length });
    }

    if (req.method === 'POST') {
      const b = req.body || {};

      // Cartões do assunto de hoje chegam ao app só com frente/verso: acha o id pela frente.
      if (!b.revisar && b.revisar_frente) {
        const achado = await db.execute({
          sql: 'SELECT id FROM flashcards WHERE aluno_id = ? AND frente = ? ORDER BY COALESCE(origem = ?, 0) DESC, criado_em DESC LIMIT 1',
          args: [aluno.id, String(b.revisar_frente).slice(0, 1000), 'topico:' + (b.topico_id || '')]
        });
        if (!achado.rows.length) return res.status(200).json({ ok: true, sem_cartao: true });
        b.revisar = achado.rows[0].id;
      }
      if (b.revisar) {
        const card = await db.execute({
          sql: 'SELECT frente, verso, origem, intervalo_dias FROM flashcards WHERE id = ? AND aluno_id = ?',
          args: [String(b.revisar), aluno.id]
        });
        if (!card.rows.length) return res.status(404).json({ erro: 'Cartão não encontrado' });
        const { dias } = proxima(card.rows[0].intervalo_dias, Number(b.nota) || 0);
        const quando = new Date(Date.now() + dias * 86400000).toISOString();
        // as cópias do mesmo cartão andam juntas, pela mesma regra que tira as repetidas da fila:
        // senão a outra voltava no mesmo dia
        const chaves = new Set(chavesDoCartao(card.rows[0]));
        const copias = (await db.execute({ sql: 'SELECT id, frente, verso, origem FROM flashcards WHERE aluno_id = ?', args: [aluno.id] })).rows
          .filter(c => c.id === String(b.revisar) || chavesDoCartao(c).some(k => chaves.has(k)));
        await db.batch(copias.map(c => ({ sql: 'UPDATE flashcards SET intervalo_dias = ?, proxima_revisao = ? WHERE id = ? AND aluno_id = ?', args: [dias, quando, c.id, aluno.id] })), 'write');
        return res.status(200).json({ ok: true, proxima_revisao: quando });
      }

      if (Array.isArray(b.lote) && b.topico_id) {
        const origem = 'topico:' + b.topico_id;
        const ja = (await db.execute({ sql: 'SELECT frente FROM flashcards WHERE aluno_id = ? AND origem = ?', args: [aluno.id, origem] })).rows;
        const tem = new Set(ja.map(x => igualar(x.frente)));
        const lote = b.lote.filter(c => c && c.frente && c.verso).slice(0, 60)
          .map(c => ({ frente: String(c.frente).slice(0, 1000), verso: String(c.verso).slice(0, 2000) }));
        // Entra só o que falta: a parte 2 do assunto e os cartões extras ficavam de fora da
        // revisão. Aula refeita (nenhum cartão em comum) não soma um segundo baralho.
        const continua = b.mais || Number(b.partes) > 1 || lote.some(c => tem.has(igualar(c.frente)));
        if (ja.length && !continua) return res.status(200).json({ ok: true, criados: 0, ja_existiam: true });
        const comandos = [];
        for (const c of lote) {
          const chave = igualar(c.frente);
          if (tem.has(chave)) continue;
          tem.add(chave);
          // id que nasce igual para o mesmo cartão: dois pedidos ao mesmo tempo não gravam em dobro
          const fid = crypto.createHash('sha256').update([aluno.id, origem, chave].join('#')).digest('hex').slice(0, 32);
          comandos.push({
            sql: `INSERT OR IGNORE INTO flashcards (id, aluno_id, frente, verso, origem, intervalo_dias, proxima_revisao, criado_em)
                  VALUES (?,?,?,?,?,0,?,?)`,
            // o que chega depois acabou de ser visto na aula: começa amanhã
            args: [fid, aluno.id, c.frente, c.verso, origem, ja.length ? new Date(Date.now() + 86400000).toISOString() : agora(), agora()]
          });
        }
        if (comandos.length) await db.batch(comandos, 'write');
        return res.status(200).json({ ok: true, criados: comandos.length, ja_existiam: !comandos.length });
      }

      if (!b.frente || !b.verso) return res.status(400).json({ erro: 'frente e verso são obrigatórios' });
      // o mesmo cartão salvo de novo (dois toques, a mesma dúvida) não vira outro
      const igual = await db.execute({
        sql: 'SELECT id FROM flashcards WHERE aluno_id = ? AND frente = ? AND verso = ? LIMIT 1',
        args: [aluno.id, String(b.frente).slice(0, 1000), String(b.verso).slice(0, 2000)]
      });
      if (igual.rows.length) return res.status(200).json({ ok: true, id: igual.rows[0].id, ja_existia: true });
      const fid = id();
      await db.execute({
        sql: `INSERT INTO flashcards (id, aluno_id, frente, verso, origem, intervalo_dias, proxima_revisao, criado_em)
              VALUES (?,?,?,?,?,0,?,?)`,
        args: [fid, aluno.id, String(b.frente).slice(0, 1000), String(b.verso).slice(0, 2000),
               b.origem || null, agora(), agora()]
      });
      return res.status(200).json({ ok: true, id: fid });
    }

    return res.status(405).json({ erro: 'Método não suportado' });
  } catch (e) {
    return res.status(500).json({ erro: 'Erro interno', detalhe: String(e).slice(0, 200) });
  }
};
