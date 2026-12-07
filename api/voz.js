// Voz natural dos cartões (🎧 Ouvir): na primeira vez que alguém toca, o texto é gravado
// com a voz do Gemini, vira MP3 e fica guardado no Vercel Blob. Da segunda vez em diante
// (para qualquer aluno com o mesmo texto) toca direto, sem gastar nada.
// POST {texto} → {url}. Sem o Blob ligado ou com a voz fora do ar, responde {erro} e o
// app lê com a voz do próprio aparelho.
const crypto = require('crypto');
const { getDb, ensureSchema, alunoDoToken, cors, acessoDoAluno } = require('./_lib');
const { falar } = require('./audio');

const MAX_TEXTO = 2200;          // o app manda o cartão em pedaços deste tamanho
const LIMITE_DIA = Number(process.env.VOZ_LIMITE_DIA) || 120;  // gravações novas por aluno por dia
const VOZ = process.env.GEMINI_VOZ_A || 'Kore';

function limpar(t) {
  return String(t || '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, ' ')
    .replace(/[*_#`>]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function paraMp3(wavBase64) {
  const { Mp3Encoder } = await import('@breezystack/lamejs');
  const wav = Buffer.from(wavBase64, 'base64');
  const taxa = wav.readUInt32LE(24) || 24000;
  const pcm = wav.subarray(44);
  const amostras = new Int16Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.length / 2));
  const enc = new Mp3Encoder(1, taxa, 64);
  const partes = [];
  for (let i = 0; i < amostras.length; i += 1152 * 20) {
    const b = enc.encodeBuffer(amostras.subarray(i, i + 1152 * 20));
    if (b.length) partes.push(Buffer.from(b));
  }
  const fim = enc.flush();
  if (fim.length) partes.push(Buffer.from(fim));
  return Buffer.concat(partes);
}

module.exports = async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ erro: 'Use POST' });
  await ensureSchema();
  const aluno = await alunoDoToken(req);
  if (!aluno) return res.status(401).json({ erro: 'Entre na sua conta' });
  const acesso = await acessoDoAluno(aluno);
  if (!acesso.liberado) return res.status(402).json({ erro: 'Seu período de teste terminou' });
  if (!process.env.BLOB_READ_WRITE_TOKEN) return res.status(503).json({ erro: 'sem_blob' });

  const texto = limpar((req.body || {}).texto).slice(0, MAX_TEXTO);
  if (texto.length < 2) return res.status(400).json({ erro: 'Texto vazio' });

  const h = crypto.createHash('sha1').update('v1|' + VOZ + '|' + texto).digest('hex');
  const caminho = 'voz/' + h + '.mp3';
  const { head, put } = require('@vercel/blob');

  // já gravado (por esta ou outra pessoa): só devolve o endereço
  try { const b = await head(caminho); if (b && b.url) return res.status(200).json({ url: b.url, novo: false }); } catch (_) {}

  // teto por aluno por dia, para ninguém gastar a voz em massa
  const db = getDb(), dia = new Date().toISOString().slice(0, 10);
  try {
    await db.execute({ sql: `INSERT INTO voz_uso (aluno_id, dia, n) VALUES (?, ?, 1)
      ON CONFLICT(aluno_id, dia) DO UPDATE SET n = n + 1`, args: [aluno.id, dia] });
    const r = await db.execute({ sql: 'SELECT n FROM voz_uso WHERE aluno_id = ? AND dia = ?', args: [aluno.id, dia] });
    if (Number((r.rows[0] || {}).n) > LIMITE_DIA) return res.status(429).json({ erro: 'limite_dia' });
  } catch (_) {}

  try {
    const wav = await falar('Leia em voz alta, em português do Brasil, com voz calma e clara de professora, exatamente este texto:\n\n' + texto, false, 50000);
    const mp3 = await paraMp3(wav);
    const b = await put(caminho, mp3, { access: 'public', contentType: 'audio/mpeg', addRandomSuffix: false, allowOverwrite: true, cacheControlMaxAge: 31536000 });
    return res.status(200).json({ url: b.url, novo: true });
  } catch (e) {
    console.error('[voz]', String(e && e.message || e).slice(0, 300));
    return res.status(503).json({ erro: 'voz_indisponivel' });
  }
};
