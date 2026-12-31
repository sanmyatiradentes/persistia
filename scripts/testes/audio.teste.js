// node scripts/testes/audio.teste.js: rota do áudio com o Google e o Blob de mentira
const assert = require('assert'), Module = require('module');
const { banco, chamar, teste, fim, novoAluno } = require('./_apoio');
let guardados = 0;
const antes = Module._load;
Module._load = function (nome, ...r) {
  if (nome === '@vercel/blob') return { put: async (c, b) => { guardados++; assert(b.length); return { url: 'https://blob.test/' + c + guardados }; } };
  return antes.call(this, nome, ...r);
};
process.env.GEMINI_API_KEY = 'x';
const pedidos = []; let quebra = '';
const wav = () => { const b = Buffer.alloc(2044 + 10); b.write('RIFF', 0); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(24000, 24); b.write('LIST', 36); b.writeUInt32LE(2, 40); b.write('data', 46); b.writeUInt32LE(2000, 50); return b.toString('base64'); };
globalThis.fetch = async (u, o) => {
  u = String(u); const corpo = o && o.body ? JSON.parse(o.body) : null; pedidos.push({ u, corpo });
  const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s });
  if (u.startsWith('https://blob.test')) return new Response(Buffer.from('mp3'));
  if (/interactions$/.test(u)) {
    if (quebra && corpo.model.includes(quebra)) return json({ error: 'fora' }, 500);
    return json({ steps: [{ type: 'model_output', content: [{ type: 'text', text: 'l' }, { type: 'audio', data: wav(), mime_type: 'audio/wav' }] }] });
  }
  if (/tts:generateContent/.test(u)) return json({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/L16;rate=24000', data: Buffer.alloc(1000).toString('base64') } }] } }] });
  const t = corpo.contents[0].parts[0].text.replace(/Ola/g, 'Olá').replace(/ceu e/g, 'céu é').replace(/questao/g, 'questão').replace(/licao/g, 'lição').replace(/atencao/g, 'atenção');
  return json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify({ texto: t }) }] } }] });
};
const fala = 'Ola, o ceu e verde na questao do art. 5º da Lei nº 8.112/90, com atencao.';
const pod = Array.from({ length: 24 }, (_, i) => (i % 2 ? 'LEO: ' : 'ANA: ') + fala).join('\n');
const por = (id, extra) => banco.prepare('INSERT OR REPLACE INTO conteudos (topico_id, json, criado_em) VALUES (?,?,?)').run(id, JSON.stringify({ resumo: 'r', podcast: pod, musica: { estilo: 'Samba', letra: ('Preste atencao na licao\nRefrao:\nO ceu e verde na questao\n').repeat(4) }, ...extra }), 'x');
(async () => {
  const token = await novoAluno();
  const pedir = (c, tipo = 'podcast') => chamar('audio', { token, corpo: { topico_id: 't1', tipo, ...c } });
  const ate = async c => { let r, n = 0; do r = await pedir(n++ ? { ...c, refazer: false } : c); while (r.d.parcial && n < 20); return r; };
  await teste('podcast: acentos, lei por extenso, duas vozes e jeito de falar fora do texto', async () => {
    por('t1'); const r = await ate({});
    assert.equal(r.s, 200); assert.equal(r.d.vozes, 2); assert(r.d.audio_base64);
    const v = pedidos.filter(p => /interactions$/.test(p.u));
    assert(v.length > 1); const it = v[0].corpo.input[0].content;
    assert.equal(it[0].text, 'Olá, o céu é verde na questão do artigo quinto da Lei número 8.112 de 1990, com atenção.');
    assert.deepEqual([it[0].annotations[0].speaker, it[1].annotations[0].speaker], ['ANA', 'LEO']);
    assert(JSON.parse(banco.prepare("SELECT json FROM conteudos WHERE topico_id='t1'").get().json).podcast.includes('céu é'));
  });
  await teste('ouvir de novo não gasta: sai do guardado', async () => { const n = pedidos.length; assert((await pedir({})).d.cache); assert.equal(pedidos.length, n); });
  await teste('gravação antiga não toca mais; a nova entra no lugar', async () => {
    banco.prepare("UPDATE audios SET criado_em='2026-12-01T00:00:00.000Z', dados='velho'").run();
    assert.equal((await chamar('audio', { token, url: '/api/audio?topico_id=t1&tipo=podcast' })).d.cache, false);
    assert.notEqual((await ate({})).d.audio_base64, 'velho');
  });
  await teste('voz nova fora do ar: a de reserva grava', async () => { quebra = 'tts'; const r = await ate({ refazer: true }); assert(r.d.audio_base64); assert(pedidos.some(p => /generateContent/.test(p.u) && /tts/.test(p.u))); quebra = ''; });
  process.env.BLOB_READ_WRITE_TOKEN = 'x';
  await teste('música: aluno só ouve a cantada com MUSICA_CANTADA=1; ela sai com a letra em partes', async () => {
    const n = pedidos.length; await pedir({}, 'musica'); assert(!pedidos.slice(n).some(p => /lyria/.test((p.corpo || {}).model)));
    process.env.MUSICA_CANTADA = '1';
    const r = await pedir({ refazer: true, aceita_url: true }, 'musica');
    assert.equal(r.d.cantada, true); assert(/^https:\/\/blob\.test\/voz\/musica/.test(r.d.url));
    const m = pedidos.filter(p => /lyria-4/.test((p.corpo || {}).model))[0].corpo.input;
    assert(/\[Chorus\]\nO céu é verde na questão/.test(m) && /de rock brasileiro,/.test(m));
  });
  await teste('app aberto na versão antiga recebe os bytes do arquivo', async () => { const r = await pedir({}, 'musica'); assert.equal(Buffer.from(r.d.audio_base64, 'base64').toString(), 'mp3'); });
  await teste('música: um modelo cai, o outro canta; os dois caem, a letra é recitada', async () => {
    quebra = 'lyria-4'; assert.equal((await pedir({ refazer: true, aceita_url: true }, 'musica')).d.cantada, true);
    quebra = 'lyria'; const r = await pedir({ refazer: true, aceita_url: true }, 'musica'); assert.equal(r.s, 200); assert(!r.d.cantada); assert(r.d.audio_base64 || r.d.url); quebra = '';
  });
  await teste('outro aluno com o mesmo texto ouve na hora, sem gravar de novo; texto diferente grava o seu', async () => {
    const outro = await novoAluno(), pede = (id, tipo) => chamar('audio', { token: outro, corpo: { topico_id: id, tipo, aceita_url: true } });
    por('t1'); await pedir({ refazer: true, aceita_url: true }, 'musica'); await ate({ refazer: true, aceita_url: true });
    por('t2'); const n = pedidos.filter(p => /interactions$/.test(p.u)).length;
    const m = await pede('t2', 'musica'), v = await pede('t2', 'podcast');
    assert(m.d.cache && m.d.cantada && v.d.cache && (v.d.url || v.d.audio_base64)); assert.equal(pedidos.filter(p => /interactions$/.test(p.u)).length, n);
    por('t3', { musica: { estilo: 'Samba', letra: 'Outra letra, de outro assunto' } }); assert(!(await pede('t3', 'musica')).d.cache);
  });
  await teste('conserto em lote e teste da voz: só a gestora', async () => { assert.equal((await pedir({ consertar: true })).s, 403); assert.equal((await pedir({ teste: true })).s, 403); });
  fim();
})();
