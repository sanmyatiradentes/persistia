// Canal direto do aluno com a desenvolvedora: uma conversa por sugestão ou dúvida, com print opcional.
// POST {texto, print?, pagina?}           → o aluno abre uma conversa
// GET                                     → o aluno vê as suas conversas, com as mensagens
// GET  ?todas=1                           → (gestora) fila completa
// GET  ?print=<id>                        → o print de uma sugestão ou de uma mensagem
// POST {mensagem: id, texto, print?}      → resposta na conversa (do aluno dono ou da gestora)
// POST {responder: id, resposta}          → (gestora) o mesmo, nome antigo
// POST {arquivar: id}                     → (gestora) encerra a conversa
// Avisos: sugestão nova ou resposta do aluno → sininho + e-mail da gestora;
//         resposta da gestora → sininho + e-mail do aluno.
const { getDb, ensureSchema, agora, id, alunoDoToken, cors, ehAdmin, avisarGestora } = require('./_lib');
const { enviarEmail } = require('./_email');
const { notificar, notificarGestoras } = require('./_notificacoes');
const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>');
const site = () => (process.env.SITE_URL || 'https://www.persisteia.com.br').replace(/\/$/, '');

const LIMITE_PRINT = 2800000;   // ~2 MB de imagem em data URL, abaixo do teto de 4,5 MB de corpo da Vercel

function lerPrint(p) {
  if (!p) return null;
  p = String(p);
  return /^data:image\/(png|jpeg|jpg|webp);base64,/.test(p) ? p : null;
}

// Junta as mensagens de cada conversa: a abertura (texto da sugestão), a resposta
// antiga (coluna resposta) e as falas da tabela sugestao_mensagens. Sem os prints.
async function comMensagens(db, sugestoes) {
  if (!sugestoes.length) return [];
  const ids = sugestoes.map(s => s.id);
  const r = await db.execute({
    sql: `SELECT id, sugestao_id, autor, autor_nome, texto, criado_em,
                 CASE WHEN print IS NULL THEN 0 ELSE 1 END AS tem_print
          FROM sugestao_mensagens WHERE sugestao_id IN (${ids.map(() => '?').join(',')})
          ORDER BY criado_em ASC`,
    args: ids
  });
  const por = {};
  for (const m of r.rows) (por[m.sugestao_id] = por[m.sugestao_id] || []).push(m);
  return sugestoes.map(s => {
    const msgs = [{ id: s.id, autor: 'aluno', autor_nome: s.nome, texto: s.texto, criado_em: s.criado_em, tem_print: s.tem_print }];
    if (s.resposta) msgs.push({ id: s.id + '-r', autor: 'gestora', texto: s.resposta, criado_em: s.respondido_em || s.criado_em, tem_print: 0 });
    for (const m of (por[s.id] || [])) msgs.push(m);
    msgs.sort((a, b) => String(a.criado_em).localeCompare(String(b.criado_em)));
    const ult = msgs[msgs.length - 1];
    return { ...s, mensagens: msgs, ultima_em: ult.criado_em };
  });
}

module.exports = async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  await ensureSchema();
  const aluno = await alunoDoToken(req);
  if (!aluno) return res.status(401).json({ erro: 'Entre na sua conta' });
  const db = getDb();
  const admin = ehAdmin(aluno.email);

  try {
    if (req.method === 'GET') {
      const url = new URL(req.url, 'http://x');
      if (url.searchParams.get('todas')) {
        if (!admin) return res.status(403).json({ erro: 'Área restrita' });
        // a lista da fila não carrega os prints: eles são pesados e vêm um a um
        const r = await db.execute({
          sql: `SELECT id, aluno_id, nome, email, texto, pagina, status, resposta, criado_em, respondido_em,
                       CASE WHEN print IS NULL THEN 0 ELSE 1 END AS tem_print
                FROM sugestoes ORDER BY (status = 'nova') DESC, criado_em DESC LIMIT 300`,
          args: []
        });
        return res.status(200).json({ sugestoes: await comMensagens(db, r.rows), admin: true });
      }
      if (url.searchParams.get('print')) {
        const pid = String(url.searchParams.get('print'));
        let r = await db.execute({ sql: 'SELECT aluno_id, print FROM sugestoes WHERE id = ?', args: [pid] });
        if (!r.rows.length) {
          r = await db.execute({
            sql: `SELECT s.aluno_id, m.print FROM sugestao_mensagens m JOIN sugestoes s ON s.id = m.sugestao_id WHERE m.id = ?`,
            args: [pid]
          });
        }
        if (!r.rows.length) return res.status(404).json({ erro: 'Não encontrada' });
        if (!admin && r.rows[0].aluno_id !== aluno.id) return res.status(403).json({ erro: 'Sem acesso' });
        return res.status(200).json({ print: r.rows[0].print || null });
      }
      const r = await db.execute({
        sql: `SELECT id, nome, texto, pagina, status, resposta, criado_em, respondido_em,
                     CASE WHEN print IS NULL THEN 0 ELSE 1 END AS tem_print
              FROM sugestoes WHERE aluno_id = ? ORDER BY criado_em DESC LIMIT 50`,
        args: [aluno.id]
      });
      return res.status(200).json({ sugestoes: await comMensagens(db, r.rows), admin });
    }

    if (req.method === 'POST') {
      const b = req.body || {};

      // ---------- resposta dentro de uma conversa ----------
      const conversa = b.mensagem || b.responder;
      if (conversa) {
        const sid = String(conversa);
        const s = (await db.execute({ sql: 'SELECT id, aluno_id, nome, email, texto, status FROM sugestoes WHERE id = ?', args: [sid] })).rows[0];
        if (!s) return res.status(404).json({ erro: 'Conversa não encontrada' });
        const dono = s.aluno_id === aluno.id;
        if (!dono && !admin) return res.status(403).json({ erro: 'Sem acesso' });
        if (b.responder && !admin) return res.status(403).json({ erro: 'Área restrita' });
        // quem fala como gestora é a gestora respondendo a conversa de outra pessoa
        const comoGestora = admin && !dono;
        const txt = String((b.texto != null ? b.texto : b.resposta) || '').trim();
        const print = lerPrint(b.print);
        if (!txt && !print) return res.status(400).json({ erro: 'Escreva a mensagem' });
        if (print && print.length > LIMITE_PRINT) return res.status(413).json({ erro: 'A imagem ficou grande demais — tente um recorte menor' });

        await db.execute({
          sql: `INSERT INTO sugestao_mensagens (id, sugestao_id, autor, autor_id, autor_nome, texto, print, criado_em)
                VALUES (?,?,?,?,?,?,?,?)`,
          args: [id(), sid, comoGestora ? 'gestora' : 'aluno', aluno.id, aluno.nome || null,
                 txt.slice(0, 4000), print, agora()]
        });
        const resumo = txt ? txt.slice(0, 140) : '(enviou um print)';

        if (comoGestora) {
          await db.execute({ sql: `UPDATE sugestoes SET status = 'respondida', respondido_em = ? WHERE id = ?`, args: [agora(), sid] });
          await notificar(db, s.aluno_id, { tipo: 'sugestao', titulo: 'A Sanmya respondeu sua mensagem', texto: resumo, link: '#sugestoes' });
          // o aluno recebe a resposta também por e-mail
          let avisado = false;
          try {
            if (s.email) {
              const nome = String(s.nome || '').trim().split(' ')[0];
              const r = await enviarEmail({
                para: s.email, assunto: 'Resposta à sua mensagem na PersisteIA',
                titulo: 'Sua mensagem foi respondida',
                corpo: '<p style="margin:0 0 12px">Oi' + (nome ? ', ' + esc(nome) : '') + '! Você escreveu:</p>' +
                       '<p style="margin:0 0 14px; padding:10px 12px; background:#F1F5F3; border-radius:10px; color:#555">' + esc(String(s.texto).slice(0, 800)) + '</p>' +
                       '<p style="margin:0 0 6px"><b>Resposta:</b></p><p style="margin:0">' + (txt ? esc(txt) : '(um print — abra o app para ver)') + '</p>' +
                       '<p style="margin:14px 0 0; color:#555">Para responder de volta, abra a conversa no app.</p>',
                botao: { texto: 'Abrir a conversa', url: site() + '/#sugestoes' },
                rodape: 'Você recebeu este e-mail porque enviou uma sugestão ou dúvida pelo app.'
              });
              avisado = !!(r && r.enviado);
            }
          } catch (e) { console.warn('resposta por e-mail falhou', String(e).slice(0, 200)); }
          return res.status(200).json({ ok: true, email: avisado });
        }

        // o aluno respondeu: a conversa volta para a fila da gestora (mesmo se estava encerrada)
        await db.execute({ sql: `UPDATE sugestoes SET status = 'nova' WHERE id = ?`, args: [sid] });
        if (!admin) {
          const quem = String(aluno.nome || aluno.email);
          await notificarGestoras(db, { tipo: 'sugestao', titulo: 'Nova resposta de ' + quem.slice(0, 60), texto: resumo, link: '#painel-sugestoes' });
          await avisarGestora({
            assunto: '💬 ' + quem.replace(/[<>&]/g, '') + ' respondeu na conversa',
            titulo: 'Nova resposta numa sugestão',
            corpo: '<p style="margin:0 0 10px"><b>' + esc(aluno.nome) + '</b> (' + esc(aluno.email) + ')' + (print ? ' · com print' : '') + '</p>' +
                   '<p style="margin:0 0 6px; color:#555">Sobre: ' + esc(String(s.texto).slice(0, 200)) + '</p>' +
                   '<p style="margin:0; padding:10px 12px; background:#F1F5F3; border-radius:10px">' + (txt ? esc(txt.slice(0, 2000)) : '(enviou um print)') + '</p>',
            botao: { texto: 'Responder no Painel', url: site() + '/#painel' }
          });
        }
        return res.status(200).json({ ok: true });
      }

      if (b.arquivar) {
        if (!admin) return res.status(403).json({ erro: 'Área restrita' });
        await db.execute({
          sql: `UPDATE sugestoes SET status = 'arquivada' WHERE id = ?`,
          args: [String(b.arquivar)]
        });
        return res.status(200).json({ ok: true });
      }

      // ---------- conversa nova ----------
      const texto = String(b.texto || '').trim();
      if (texto.length < 5) return res.status(400).json({ erro: 'Escreva um pouco mais para eu entender' });
      const print = lerPrint(b.print);
      if (print && print.length > LIMITE_PRINT) {
        return res.status(413).json({ erro: 'A imagem ficou grande demais — tente um recorte menor' });
      }

      const sid = id();
      await db.execute({
        sql: `INSERT INTO sugestoes (id, aluno_id, nome, email, texto, print, pagina, status, criado_em)
              VALUES (?,?,?,?,?,?,?,'nova',?)`,
        args: [sid, aluno.id, aluno.nome || null, aluno.email || null,
               texto.slice(0, 4000), print, String(b.pagina || '').slice(0, 120), agora()]
      });
      if (!admin) {
        await notificarGestoras(db, {
          tipo: 'sugestao', titulo: 'Nova mensagem de ' + String(aluno.nome || aluno.email).slice(0, 60),
          texto: texto.slice(0, 140), link: '#painel-sugestoes'
        });
        await avisarGestora({
          assunto: '💬 Nova mensagem de ' + String(aluno.nome || aluno.email).replace(/[<>&]/g, ''),
          titulo: 'Chegou uma sugestão ou dúvida',
          corpo: '<p style="margin:0 0 10px"><b>' + esc(aluno.nome) + '</b> (' + esc(aluno.email) + ')' + (b.pagina ? ' · na tela ' + esc(String(b.pagina).slice(0, 40)) : '') + (print ? ' · com print' : '') + '</p>' +
                 '<p style="margin:0; padding:10px 12px; background:#F1F5F3; border-radius:10px">' + esc(texto.slice(0, 2000)) + '</p>',
          botao: { texto: 'Responder no Painel', url: site() + '/#painel' }
        });
      }
      return res.status(200).json({ ok: true, id: sid });
    }

    return res.status(405).json({ erro: 'Método não suportado' });
  } catch (e) {
    return res.status(500).json({ erro: 'Erro interno', detalhe: String(e).slice(0, 200) });
  }
};
