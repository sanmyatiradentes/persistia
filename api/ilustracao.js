// Página ilustrada do assunto (modelo Desenhaula, 13/12/2026): uma imagem didática e colorida,
// gerada pelo gpt-image-2 da OpenAI UMA vez por assunto (e parte) e guardada no Vercel Blob
// para todos os alunos. O Cinema mental continua; isto é um cartão a mais no Ler.
//   GET  /api/ilustracao?topico_id=..&parte=..&partes=..  → { status: 'pronta'|'gerando'|'nao_tem'|'sem_chave', url }
//   POST /api/ilustracao { topico_id, parte, partes }      → gera se ainda não existe (leva ~1 min)
const { getDb, ensureSchema, agora, alunoDoToken, cors, acessoDoAluno, ehAdmin, chamarGeminiPartes } = require('./_lib');
const { marcaDoTexto } = require('./_fala');

const MODELO = process.env.OPENAI_IMAGE_MODEL || 'gpt-image-2';
const QUALIDADE = process.env.OPENAI_IMAGE_QUALITY || 'low';   // ~US$ 0,007 por página; 'medium' custa US$ 0,044 e o texto sai igual (teste de 28/12/2026)

let tabela = false;
async function garantirTabela(db) {
  if (tabela) return;
  await db.execute(`CREATE TABLE IF NOT EXISTS ilustracoes (
    chave TEXT PRIMARY KEY, url TEXT, status TEXT NOT NULL, erro TEXT, criado_em TEXT, atualizado_em TEXT)`);
  try { await db.execute('ALTER TABLE ilustracoes ADD COLUMN marca TEXT'); } catch (_) { /* já existe */ }
  try { await db.execute('ALTER TABLE ilustracoes ADD COLUMN revisada_em TEXT'); } catch (_) { /* já existe */ }
  tabela = true;
}
const chaveDe = (t, parte, partes) => (Number(partes) > 1 && parte) ? String(t) + ':' + parte + '/' + partes : String(t);
const curto = (t, n) => { t = String(t || '').replace(/\s+/g, ' ').trim(); if (t.length <= n) return t;
  // nunca corta palavra nem deixa "…" para a página desenhar: termina na última pausa que couber
  const c = t.slice(0, n + 1), pausa = Math.max(c.lastIndexOf('. '), c.lastIndexOf('; '), c.lastIndexOf(', '), c.lastIndexOf(' — '));
  return (pausa > n * 0.5 ? c.slice(0, pausa) : c.slice(0, Math.max(c.lastIndexOf(' '), 1))).replace(/[\s,;:—–-]+$/, '').replace(/(\s+(a|o|as|os|e|de|do|da|dos|das|em|no|na|nos|nas|por|com|para))+$/i, ''); };

// junta o pacote do assunto, esteja ele consolidado ou ainda em blocos (texto, apoio, midia, pratica)
async function pacoteDo(db, chave) {
  const r = await db.execute({ sql: 'SELECT topico_id, json FROM conteudos WHERE topico_id = ? OR topico_id LIKE ?', args: [chave, chave + '::%'] });
  const p = {};
  for (const row of r.rows) { try { Object.assign(p, JSON.parse(row.json) || {}); } catch (_) {} }
  return Object.keys(p).length ? p : null;
}

// Os cartões da página saem do mapa da aula, que fica pronto depois do texto. Sem ele a IA inventaria os cartões.
const completa = p => !!(p && p.mapa && Array.isArray(p.mapa.ramos) && p.mapa.ramos.filter(r => r && r.titulo).length);
async function pacotePronto(db, chave) {
  const fim = Date.now() + Number(process.env.ILUSTRACAO_ESPERA_MS || 70000);
  for (;;) {
    const p = await pacoteDo(db, chave);
    if (!p || completa(p) || Date.now() > fim) return p;
    await new Promise(ok => setTimeout(ok, 3000));
  }
}

function montarPrompt(p, info) {
  const ramos = ((p.mapa || {}).ramos || []).slice(0, 6).map(r =>
    `- título "${curto(r.titulo, 40)}"${(r.itens || []).slice(0, 2).map(i => '\n    • ' + curto(i, 60)).join('')}`).join('\n');
  const ac = p.acronimo && p.acronimo.sigla ? `${p.acronimo.sigla} — ${(p.acronimo.itens || []).slice(0, 12).map(i => { const m = String(i).match(/^\s*([^\s—–:-]{1,4})\s*[—–:-]\s*([^:.;]+)/); return m ? m[1] + ' = ' + curto(m[2], 80) : curto(i, 80); }).join(' · ') + ' (escreva cada letra com o seu significado)'}` : '';
  const peg = (p.pegadinhas || []).slice(0, 2).map(x => '- ' + curto(x, 170)).join('\n');
  const cena = (p.cenas || [])[0];
  const metafora = cena ? `${curto(cena.legenda, 120)} (elementos: ${(cena.rotulos || []).slice(0, 4).join(', ')})` : '';
  const titulo = curto(info.topico || p.topico, 110) + (Number(p.partes) > 1 && p.subtitulo ? ' — ' + curto(p.subtitulo, 100) : '');
  return `Crie UMA página de livro didático premium, em formato retrato, que ensine o assunto abaixo para quem estuda para concurso público no Brasil.

ESTILO: ilustração editorial colorida, rica e alegre, fundo branco, com cara de apostila didática de alta qualidade. Nada monocromático: paleta de 6 cores vivas de famílias diferentes (verde #0B9F74, violeta #6D5BF5, laranja #E0681F, azul #1E88E5, rosa #E0457B, amarelo-sol #F2B705); cada conceito em um cartão de cor diferente, com ícone desenhado. Tipografia grande, limpa e legível. Sem logotipos, sem marcas d'água, sem pessoas reais.

TEXTO: todo em português do Brasil, com acentuação correta (á, ã, ç, é, ê, í, ó, õ, ú). Escreva EXATAMENTE as palavras fornecidas, sem inventar texto, sem frases longas. Pouco texto e grande.

LAYOUT:
1. Topo: título "${titulo}" e, menor, "${curto(info.disciplina || p.disciplina, 60)}".
2. Centro: uma cena ilustrada grande que conte a ideia central como metáfora visual${metafora ? ': ' + metafora : ''}.
3. Cartões coloridos, um por conceito (título curto e, embaixo, cada frase em sua própria linha com um pontinho •; sem ponto e vírgula nem dois-pontos sobrando):
${ramos}
${ac ? `4. Faixa do macete: ${ac}` : ''}
${peg ? `5. Caixa vermelha "Pegadinhas da banca":\n${peg}` : ''}
Rodapé discreto: "persisteia.com.br".`;
}

// A versão econômica às vezes troca ou borra uma letra ("fronece", 28/12/2026). Cada página é lida
// antes de ir ao ar: com erro, desenha de novo; na terceira vez, na qualidade maior.
const S_LEITURA = { type: 'object', properties: { erros: { type: 'array', items: { type: 'object', properties: { na_imagem: { type: 'string' }, certo: { type: 'string' } }, required: ['na_imagem', 'certo'] } } }, required: ['erros'] };
// Quem já sabe o texto "lê" francês onde está desenhado "francés". Por isso uma segunda leitura é às
// cegas, e o código compara: mesma palavra com outro acento, ou com as letras fora de ordem.
const S_COPIA = { type: 'object', properties: { linhas: { type: 'array', items: { type: 'string' } } }, required: ['linhas'] };
const semAcento = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const palavras = t => String(t || '').normalize('NFC').toLowerCase().match(/[a-zà-ÿ]{4,}/g) || [];
function letrasTrocadas(copia, pedido) {
  const certas = new Set(palavras(pedido)), porBase = {}, porLetras = {};
  for (const w of certas) { const b = semAcento(w); porBase[b] = w; porLetras[[...b].sort().join('')] = w; }
  return [...new Set(palavras(copia))].filter(w => !certas.has(w)).map(w => {
    const b = semAcento(w), certo = porBase[b] || (b.length > 5 && porLetras[[...b].sort().join('')]) ||
      // começo e fim iguais, miolo trocado: "dissipação" onde a aula diz "dissertação"
      (b.length > 8 && !porBase[b + 's'] && Object.keys(porBase).filter(k => k.length > 8 && k.slice(0, 4) === b.slice(0, 4) && k.slice(-4) === b.slice(-4)).map(k => porBase[k])[0]);
    return certo && { na_imagem: w, certo };
  }).filter(Boolean);
}
// Em três faixas ampliadas: na página inteira a letra é miúda e o revisor não distingue é de ê.
async function faixas(buf, mime) {
  const inteira = [{ inlineData: { mimeType: mime, data: buf.toString('base64') } }];
  try {
    const sharp = require('sharp'), { width, height } = await sharp(buf).metadata(), h = Math.ceil(height * 0.37);
    return await Promise.all([0, 0.315, 0.63].map(async y => ({ inlineData: { mimeType: 'image/jpeg', data: (await sharp(buf)
      .extract({ left: 0, top: Math.floor(height * y), width, height: Math.min(h, height - Math.floor(height * y)) }).resize({ width: 2048 }).jpeg({ quality: 88 }).toBuffer()).toString('base64') } })));
  } catch (e) { console.error('[ilustracao] faixas', String(e && e.message).slice(0, 160)); return inteira; }
}
// Menos da metade dos títulos dos cartões na página: ela foi desenhada de outra versão da aula.
function cartoesDeOutraAula(copia, prompt) {
  const titulos = [...prompt.matchAll(/^- título "([^"]+)"/gm)].map(m => palavras(semAcento(m[1]))).filter(l => l.length), tem = new Set(palavras(semAcento(copia)));
  return titulos.length > 1 && titulos.filter(l => l.every(w => tem.has(w))).length < titulos.length / 2;
}
async function errosNaPagina(buf, mime, prompt) {
  const imagem = { inlineData: { mimeType: mime, data: buf.toString('base64') } }, modelo = process.env.GEMINI_REVISOR_MODEL || 'gemini-3.6-flash';
  const copiar = async f => (JSON.parse(await chamarGeminiPartes('Você transcreve imagens caractere por caractere, sem corrigir nada.', [f, { text: 'Copie todo o texto desenhado, uma linha por item, exatamente como está. Há erros de grafia e de acento de propósito: repare na direção de cada acento (é ou ê, á ou à, ó ou ô) e mantenha os erros. Palavra cortada na borda da imagem: pule.' }], S_COPIA, modelo)).linhas || []).join('\n');
  const [a, ...bs] = await Promise.all([comparar(imagem, prompt, modelo), ...(await faixas(buf, mime)).map(f => copiar(f).catch(e => { console.error('[ilustracao] cópia', String(e && e.message).slice(0, 160)); return null; }))]);
  const copia = bs.filter(Boolean).join('\n'), b = letrasTrocadas(copia, prompt);
  if (copia && !bs.includes(null) && cartoesDeOutraAula(copia, prompt)) return [{ na_imagem: 'cartões de outra versão da aula', certo: 'os cartões do mapa atual' }].concat(a, b);
  return a.concat(b.filter(x => !a.some(y => String(y.na_imagem).toLowerCase().includes(x.na_imagem))));
}
async function comparar(imagem, prompt, modelo) {
  const pedido = 'Você é revisor de provas gráficas. Compare a IMAGEM, letra por letra, com o TEXTO PEDIDO. Olhe uma palavra de cada vez e transcreva o que está DESENHADO, não o que deveria estar. ' +
    'Liste em "erros" só palavras com letra trocada, faltando, sobrando, invertida, borrada a ponto de não se ler, ou acento errado, com "na_imagem" exatamente como aparece e "certo" como deveria ser. ' +
    'Não é erro: maiúsculas, negrito, quebra de linha, ordem, item omitido, palavra repetida na ilustração, singular no lugar de plural ou pontuação. Sem erro, lista vazia.\n\nTEXTO PEDIDO\n' + prompt.slice(prompt.indexOf('LAYOUT:'));
  const bruto = await chamarGeminiPartes('Você revisa imagens de material didático em português do Brasil.', [imagem, { text: pedido }], S_LEITURA, modelo);
  // só pontuação ou maiúscula de diferença não vale; reticências sim, porque é texto cortado
  const so = t => String(t || '').toLowerCase().replace(/\.{3}/g, '…').replace(/[^a-zà-ÿ0-9…]+/g, ' ').trim();
  return (JSON.parse(bruto).erros || []).filter(e => e && so(e.na_imagem) !== so(e.certo));
}
// Página com muito texto sai com letra miúda, e a versão econômica borra os acentos (ê vira ẽ): vai na maior.
const muitoTexto = prompt => prompt.slice(prompt.indexOf('3. Cartões')).length > 1250;
async function gerar(db, chave, p, info, melhor) {
  const prompt = montarPrompt(p, info), nome = 'ilustracoes/' + chave.replace(/[^a-zA-Z0-9_-]+/g, '_') + '-' + Date.now();
  const inicio = Date.now(); let boa = null;
  for (let n = 0; ; n++) {
    let img;
    try { img = await pedirImagem(prompt, n < 2 && !melhor && !muitoTexto(prompt) ? QUALIDADE : 'medium'); }
    catch (e) { if (boa) return guardarImagem(boa.img, nome); throw e; }
    let erros = [];
    try { erros = await errosNaPagina(img.buf, img.mime, prompt); } catch (e) { console.error('[ilustracao] revisão', String(e && e.message).slice(0, 160)); }
    if (!boa || erros.length <= boa.erros.length) boa = { img, erros };
    // até três tentativas, sem passar do tempo da função (180 s): fica a que teve menos erros
    if (!erros.length || n >= 2 || Date.now() - inicio > 60000) return guardarImagem(boa.img, nome);
    console.log('[ilustracao] redesenhando', chave, JSON.stringify(erros).slice(0, 300));
  }
}

// Pede a imagem à OpenAI e guarda no Blob. Também desenha a folha de cenas do vídeo (api/video.js).
const desenhar = async (prompt, nome) => guardarImagem(await pedirImagem(prompt, QUALIDADE), nome);
async function pedirImagem(prompt, quality) {
  const pedir = async (extra) => {
    const r = await fetch('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + process.env.OPENAI_API_KEY },
      body: JSON.stringify(Object.assign({ model: MODELO, prompt, size: '1024x1536', quality, n: 1 }, extra))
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
  if (x.j.usage) console.log('[ilustracao] uso', quality, JSON.stringify(x.j.usage));
  return { buf, jpeg, mime: jpeg ? 'image/jpeg' : 'image/png' };
}
async function guardarImagem({ buf, jpeg }, nome) {
  const { put } = require('@vercel/blob');
  const caminho = nome + (jpeg ? '.jpg' : '.png');
  const b = await put(caminho, buf, { access: 'public', contentType: jpeg ? 'image/jpeg' : 'image/png', addRandomSuffix: false, cacheControlMaxAge: 31536000 });
  return b.url;
}

// Página já desenhada para outro aluno com o mesmo conteúdo. As antigas, sem marca, recebem a sua
// aos poucos (40 por vez), para também servirem.
async function jaDesenhada(db, marca) {
  const buscar = () => db.execute({ sql: "SELECT url FROM ilustracoes WHERE marca = ? AND status = 'pronta' AND url IS NOT NULL LIMIT 1", args: [marca] });
  let r = await buscar();
  if (r.rows.length) return r.rows[0].url;
  const velhas = (await db.execute("SELECT chave FROM ilustracoes WHERE marca IS NULL AND status = 'pronta' LIMIT 40")).rows;
  if (!velhas.length) return null;
  await Promise.all(velhas.map(async v => {
    const [id, pp] = String(v.chave).split(':');
    const p = await pacoteDo(db, v.chave);
    await db.execute({ sql: 'UPDATE ilustracoes SET marca = ? WHERE chave = ?', args: [p ? marcaDoTexto(montarPrompt(p, await infoDo(db, id))) : 'sem aula', v.chave] });
  }));
  r = await buscar();
  return r.rows.length ? r.rows[0].url : null;
}
async function infoDo(db, id) {
  const ctx = await db.execute({
    sql: `SELECT t.nome AS topico, d.nome AS disciplina FROM topicos t JOIN disciplinas d ON d.id = t.disciplina_id WHERE t.id = ?`,
    args: [String(id)]
  });
  return ctx.rows[0] || {};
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
  // a gestora pede a lista das páginas ainda não relidas (uma por desenho, mesmo que sirva a vários alunos)
  if (req.method === 'POST' && b.listar) {
    const quem = await alunoDoToken(req);
    if (!quem || !ehAdmin(quem.email)) return res.status(403).json({ erro: 'Área restrita' });
    const l = (await db.execute("SELECT url, MIN(chave) AS chave, COUNT(*) AS n, MAX(revisada_em) AS rev FROM ilustracoes WHERE status = 'pronta' AND url IS NOT NULL GROUP BY url")).rows;
    return res.status(200).json({ total: l.length, faltam: l.filter(x => b.todas || !x.rev).map(x => { const [id, pp] = String(x.chave).split(':'), [k, n] = (pp || '1/1').split('/'); return { topico_id: id, parte: Number(k), partes: Number(n), url: x.url }; }) });
  }
  if (!topico_id) return res.status(400).json({ erro: 'Informe topico_id' });
  const chave = chaveDe(topico_id, parte, partes);

  const atual = (await db.execute({ sql: 'SELECT * FROM ilustracoes WHERE chave = ?', args: [chave] })).rows[0];
  const gerandoAinda = atual && atual.status === 'gerando' && Date.now() - Date.parse(atual.atualizado_em || 0) < 4 * 60000;
  // a gestora manda reler uma página pronta: com erro de grafia, ela é refeita
  if (req.method === 'POST' && b.reler && atual && atual.status === 'pronta') {
    const quem = await alunoDoToken(req);
    if (!quem || !ehAdmin(quem.email)) return res.status(403).json({ erro: 'Área restrita' });
    const p = await pacoteDo(db, chave), inf = await infoDo(db, topico_id), f = await fetch(atual.url);
    if (!completa(p) || !f.ok) return res.status(200).json({ status: 'pronta', url: atual.url, erro: completa(p) ? 'imagem não abriu' : 'aula incompleta' });
    const erros = await errosNaPagina(Buffer.from(await f.arrayBuffer()), /png$/.test(atual.url) ? 'image/png' : 'image/jpeg', montarPrompt(p, inf));
    if (b.melhor && !erros.length) erros.push({ na_imagem: 'pedido da gestora', certo: 'qualidade maior' });
    if (!erros.length) await db.execute({ sql: 'UPDATE ilustracoes SET revisada_em = ? WHERE url = ?', args: [agora(), atual.url] });
    if (!erros.length || !b.refazer) return res.status(200).json({ status: 'pronta', url: atual.url, erros });
    const url = await gerar(db, chave, p, inf, b.melhor);
    await db.execute({ sql: 'UPDATE ilustracoes SET url = ?, atualizado_em = ?, revisada_em = ? WHERE url = ?', args: [url, agora(), agora(), atual.url] });
    return res.status(200).json({ status: 'pronta', url, erros, refeita: true });
  }
  if (atual && atual.status === 'pronta') return res.status(200).json({ status: 'pronta', url: atual.url });
  if (!process.env.OPENAI_API_KEY || !process.env.BLOB_READ_WRITE_TOKEN) return res.status(200).json({ status: 'sem_chave' });
  if (gerandoAinda) return res.status(200).json({ status: 'gerando' });
  if (req.method === 'GET') return res.status(200).json({ status: atual && atual.status === 'erro' ? 'erro' : 'nao_tem' });
  if (req.method !== 'POST') return res.status(405).json({ erro: 'Use GET ou POST' });

  const aluno = await alunoDoToken(req);
  if (!aluno) return res.status(401).json({ erro: 'Entre na sua conta' });
  const acesso = await acessoDoAluno(aluno);
  if (!acesso.liberado) return res.status(402).json({ erro: 'Seu período de teste terminou' });

  const p = await pacotePronto(db, chave);
  if (!completa(p)) return res.status(p ? 409 : 404).json({ status: 'erro', erro: 'A aula deste assunto ainda está sendo escrita' });
  const info = await infoDo(db, topico_id);
  const marca = marcaDoTexto(montarPrompt(p, info));
  const pronta = await jaDesenhada(db, marca);
  if (pronta) {
    await db.execute({
      sql: `INSERT INTO ilustracoes (chave, url, status, marca, criado_em, atualizado_em) VALUES (?, ?, 'pronta', ?, ?, ?)
            ON CONFLICT(chave) DO UPDATE SET url = excluded.url, status = 'pronta', erro = NULL, marca = excluded.marca, atualizado_em = excluded.atualizado_em`,
      args: [chave, pronta, marca, agora(), agora()]
    });
    return res.status(200).json({ status: 'pronta', url: pronta });
  }

  // trava: um aluno gera, os outros esperam a mesma imagem
  const ts = agora();
  await db.execute({
    sql: `INSERT INTO ilustracoes (chave, status, criado_em, atualizado_em) VALUES (?, 'gerando', ?, ?)
          ON CONFLICT(chave) DO UPDATE SET status = 'gerando', erro = NULL, atualizado_em = excluded.atualizado_em`,
    args: [chave, ts, ts]
  });
  try {
    const url = await gerar(db, chave, p, info);
    await db.execute({ sql: "UPDATE ilustracoes SET status = 'pronta', url = ?, marca = ?, atualizado_em = ?, revisada_em = ? WHERE chave = ?", args: [url, marca, agora(), agora(), chave] });
    return res.status(200).json({ status: 'pronta', url });
  } catch (e) {
    console.error('[ilustracao]', chave, String(e).slice(0, 300));
    await db.execute({ sql: "UPDATE ilustracoes SET status = 'erro', erro = ?, atualizado_em = ? WHERE chave = ?", args: [String(e).slice(0, 300), agora(), chave] });
    return res.status(502).json({ status: 'erro', erro: 'Não consegui desenhar a página agora. Tente de novo em instantes.' });
  }
};
Object.assign(module.exports, { pacoteDo, infoDo, chaveDe, desenhar, muitoTexto, letrasTrocadas, cartoesDeOutraAula });
