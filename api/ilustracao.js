// Página ilustrada do assunto (modelo Desenhaula, 13/12/2026): uma imagem didática e colorida,
// gerada pelo gpt-image-2 da OpenAI UMA vez por assunto (e parte) e guardada no Vercel Blob
// para todos os alunos. O Cinema mental continua; isto é um cartão a mais no Ler.
//   GET  /api/ilustracao?topico_id=..&parte=..&partes=..  → { status: 'pronta'|'gerando'|'nao_tem'|'sem_chave', url }
//   POST /api/ilustracao { topico_id, parte, partes }      → gera se ainda não existe (leva ~1 min)
const { getDb, ensureSchema, agora, alunoDoToken, cors, acessoDoAluno } = require('./_lib');

const MODELO = process.env.OPENAI_IMAGE_MODEL || 'gpt-image-2';
const QUALIDADE = process.env.OPENAI_IMAGE_QUALITY || 'medium';   // ~US$ 0,05 por página (teste da Desenhaula)

let tabela = false;
async function garantirTabela(db) {
  if (tabela) return;
  await db.execute(`CREATE TABLE IF NOT EXISTS ilustracoes (
    chave TEXT PRIMARY KEY, url TEXT, status TEXT NOT NULL, erro TEXT, criado_em TEXT, atualizado_em TEXT)`);
  tabela = true;
}
const chaveDe = (t, parte, partes) => (Number(partes) > 1 && parte) ? String(t) + ':' + parte + '/' + partes : String(t);
const curto = (t, n) => { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };

// junta o pacote do assunto, esteja ele consolidado ou ainda em blocos (texto, apoio, midia, pratica)
async function pacoteDo(db, chave) {
  const r = await db.execute({ sql: 'SELECT topico_id, json FROM conteudos WHERE topico_id = ? OR topico_id LIKE ?', args: [chave, chave + '::%'] });
  const p = {};
  for (const row of r.rows) { try { Object.assign(p, JSON.parse(row.json) || {}); } catch (_) {} }
  return Object.keys(p).length ? p : null;
}

function montarPrompt(p, info) {
  const ramos = ((p.mapa || {}).ramos || []).slice(0, 6).map(r =>
    `- ${curto(r.titulo, 40)}: ${(r.itens || []).slice(0, 2).map(i => curto(i, 60)).join('; ')}`).join('\n');
  const ac = p.acronimo && p.acronimo.sigla ? `${p.acronimo.sigla} — ${(p.acronimo.itens || []).slice(0, 6).map(i => { const m = String(i).match(/^\s*([^\s—–:-]{1,3})\s*[—–:-]\s*([^:.;]+)/); return m ? m[1] + ' = ' + curto(m[2], 34) : curto(i, 40); }).join(' · ') + ' (escreva cada letra com o seu significado)'}` : '';
  const peg = (p.pegadinhas || []).slice(0, 2).map(x => '- ' + curto(x, 110)).join('\n');
  const cena = (p.cenas || [])[0];
  const metafora = cena ? `${curto(cena.legenda, 120)} (elementos: ${(cena.rotulos || []).slice(0, 4).join(', ')})` : '';
  const titulo = curto(info.topico || p.topico, 80) + (Number(p.partes) > 1 && p.subtitulo ? ' — ' + curto(p.subtitulo, 60) : '');
  return `Crie UMA página de livro didático premium, em formato retrato, que ensine o assunto abaixo para quem estuda para concurso público no Brasil.

ESTILO: ilustração editorial colorida, rica e alegre, fundo branco, com cara de apostila didática de alta qualidade. Nada monocromático: paleta de 6 cores vivas de famílias diferentes (verde #0B9F74, violeta #6D5BF5, laranja #E0681F, azul #1E88E5, rosa #E0457B, amarelo-sol #F2B705); cada conceito em um cartão de cor diferente, com ícone desenhado. Tipografia grande, limpa e legível. Sem logotipos, sem marcas d'água, sem pessoas reais.

TEXTO: todo em português do Brasil, com acentuação correta (á, ã, ç, é, ê, í, ó, õ, ú). Escreva EXATAMENTE as palavras fornecidas, sem inventar texto, sem frases longas. Pouco texto e grande.

LAYOUT:
1. Topo: título "${titulo}" e, menor, "${curto(info.disciplina || p.disciplina, 60)}".
2. Centro: uma cena ilustrada grande que conte a ideia central como metáfora visual${metafora ? ': ' + metafora : ''}.
3. Cartões coloridos, um por conceito (título curto + no máximo uma linha):
${ramos}
${ac ? `4. Faixa do macete: ${ac}` : ''}
${peg ? `5. Caixa vermelha "Pegadinhas da banca":\n${peg}` : ''}
Rodapé discreto: "persisteia.com.br".`;
}

async function gerar(db, chave, p, info) {
  const prompt = montarPrompt(p, info);
  const pedir = async (extra) => {
    const r = await fetch('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + process.env.OPENAI_API_KEY },
      body: JSON.stringify(Object.assign({ model: MODELO, prompt, size: '1024x1536', quality: QUALIDADE, n: 1 }, extra))
    });
    const j = await r.json().catch(() => ({}));
    return { ok: r.ok, j, status: r.status };
  };
  let x = await pedir({ output_format: 'jpeg', output_compression: 85 });
  if (!x.ok && x.status === 400) x = await pedir({});        // modelo que não aceita jpeg: vai em PNG
  if (!x.ok) throw new Error('openai ' + x.status + ' ' + String((x.j.error || {}).message || '').slice(0, 160));
  const b64 = x.j.data && x.j.data[0] && x.j.data[0].b64_json;
  if (!b64) throw new Error('openai sem imagem');
  const buf = Buffer.from(b64, 'base64');
  const jpeg = buf[0] === 0xFF && buf[1] === 0xD8;
  const { put } = require('@vercel/blob');
  const caminho = 'ilustracoes/' + chave.replace(/[^a-zA-Z0-9_-]+/g, '_') + '-' + Date.now() + (jpeg ? '.jpg' : '.png');
  const b = await put(caminho, buf, { access: 'public', contentType: jpeg ? 'image/jpeg' : 'image/png', addRandomSuffix: false, cacheControlMaxAge: 31536000 });
  if (x.j.usage) console.log('[ilustracao] uso', chave, JSON.stringify(x.j.usage));
  return b.url;
}

module.exports = async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  await ensureSchema();
  const db = getDb();
  await garantirTabela(db);
  const q = new URL(req.url, 'http://x').searchParams;
  let b = req.body || {};
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch (_) { b = {}; } }
  const topico_id = b.topico_id || q.get('topico_id'), parte = b.parte || q.get('parte'), partes = b.partes || q.get('partes');
  if (!topico_id) return res.status(400).json({ erro: 'Informe topico_id' });
  const chave = chaveDe(topico_id, parte, partes);

  const atual = (await db.execute({ sql: 'SELECT * FROM ilustracoes WHERE chave = ?', args: [chave] })).rows[0];
  const gerandoAinda = atual && atual.status === 'gerando' && Date.now() - Date.parse(atual.atualizado_em || 0) < 4 * 60000;
  if (atual && atual.status === 'pronta') return res.status(200).json({ status: 'pronta', url: atual.url });
  if (!process.env.OPENAI_API_KEY || !process.env.BLOB_READ_WRITE_TOKEN) return res.status(200).json({ status: 'sem_chave' });
  if (gerandoAinda) return res.status(200).json({ status: 'gerando' });
  if (req.method === 'GET') return res.status(200).json({ status: atual && atual.status === 'erro' ? 'erro' : 'nao_tem' });
  if (req.method !== 'POST') return res.status(405).json({ erro: 'Use GET ou POST' });

  const aluno = await alunoDoToken(req);
  if (!aluno) return res.status(401).json({ erro: 'Entre na sua conta' });
  const acesso = await acessoDoAluno(aluno);
  if (!acesso.liberado) return res.status(402).json({ erro: 'Seu período de teste terminou' });

  const p = await pacoteDo(db, chave);
  if (!p) return res.status(404).json({ erro: 'A aula deste assunto ainda está sendo escrita' });
  const ctx = await db.execute({
    sql: `SELECT t.nome AS topico, d.nome AS disciplina FROM topicos t JOIN disciplinas d ON d.id = t.disciplina_id WHERE t.id = ?`,
    args: [String(topico_id)]
  });
  const info = ctx.rows[0] || {};

  // trava: um aluno gera, os outros esperam a mesma imagem
  const ts = agora();
  await db.execute({
    sql: `INSERT INTO ilustracoes (chave, status, criado_em, atualizado_em) VALUES (?, 'gerando', ?, ?)
          ON CONFLICT(chave) DO UPDATE SET status = 'gerando', erro = NULL, atualizado_em = excluded.atualizado_em`,
    args: [chave, ts, ts]
  });
  try {
    const url = await gerar(db, chave, p, info);
    await db.execute({ sql: "UPDATE ilustracoes SET status = 'pronta', url = ?, atualizado_em = ? WHERE chave = ?", args: [url, agora(), chave] });
    return res.status(200).json({ status: 'pronta', url });
  } catch (e) {
    console.error('[ilustracao]', chave, String(e).slice(0, 300));
    await db.execute({ sql: "UPDATE ilustracoes SET status = 'erro', erro = ?, atualizado_em = ? WHERE chave = ?", args: [String(e).slice(0, 300), agora(), chave] });
    return res.status(502).json({ status: 'erro', erro: 'Não consegui desenhar a página agora. Tente de novo em instantes.' });
  }
};
