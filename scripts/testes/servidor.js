// Site inteiro no computador, sem internet, sem IA e sem nada de produção:
//   BANCO_TESTE=teste.local.db PORT=4173 node --no-warnings scripts/testes/servidor.js
// Banco em arquivo (ignorado pelo git). Na primeira vez cria a conta de exemplo
// ana@exemplo.test (senha segredo1): 2 h por dia, prova em 15 dias, sessões atrasadas
// e o mesmo edital cadastrado duas vezes.
const http = require('http'), fs = require('fs'), path = require('path');
process.env.BANCO_TESTE = process.env.BANCO_TESTE || 'teste.local.db';
const { banco, chamar } = require('./_apoio');
const RAIZ = path.join(__dirname, '..', '..'), PORTA = Number(process.env.PORT) || 4173;
const TIPOS = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', png: 'image/png', jpg: 'image/jpeg', svg: 'image/svg+xml', webmanifest: 'application/manifest+json', mp3: 'audio/mpeg', mp4: 'video/mp4', webp: 'image/webp' };

async function semente() {
  const { hojeLocal } = require('../../api/_lib');
  const mais = n => { const d = new Date(hojeLocal() + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const r = await chamar('auth', { corpo: { acao: 'cadastro', nome: 'Ana', email: 'ana@exemplo.test', senha: 'segredo1' } });
  if (r.s !== 200) return;
  const token = r.d.token; global.window = {}; require('../../js/programas.js');
  const P = global.window.PERSIS_PROGRAMAS.pericia;
  const disciplinas = P.materias.map(m => ({ nome: m[0], topicos: m[1].map(t => ({ nome: t[0], horas: t[1], incidencia: t[2] })) }));
  const corpo = { etapa: 'salvar', titulo: 'Concurso de exemplo', cargo: 'Perito', data_prova: mais(15), disciplinas };
  await chamar('edital', { token, corpo });
  await chamar('edital', { token, corpo: Object.assign({ outro_mesmo_assim: true }, corpo) });
  await chamar('cronograma', { token, corpo: { gerar: true, horas_dia: 2, dias_semana: 6 } });
  const id = banco.prepare('SELECT id FROM alunos WHERE email = ?').get('ana@exemplo.test').id;
  banco.prepare('UPDATE cronograma SET data = ? WHERE aluno_id = ? AND ordem < 8').run(mais(-6), id);
}

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const api = u.pathname.match(/^\/api\/([a-z]\w*)$/);
  if (!api) {
    const pedido = decodeURIComponent(u.pathname === '/' || u.pathname === '/editais' ? '/index.html' : u.pathname);
    const arq = path.join(RAIZ, path.normalize(pedido));
    if (!arq.startsWith(RAIZ + path.sep) || /[\\/]\.|\.db/.test(arq.slice(RAIZ.length)) || !fs.existsSync(arq) || !fs.statSync(arq).isFile()) { res.writeHead(404); return res.end('não encontrado'); }
    res.writeHead(200, { 'content-type': TIPOS[arq.split('.').pop()] || 'application/octet-stream', 'cache-control': 'no-store' });
    return fs.createReadStream(arq).pipe(res);
  }
  if (!fs.existsSync(path.join(RAIZ, 'api', api[1] + '.js'))) { res.writeHead(404); return res.end('{}'); }
  let corpo = '';
  req.on('data', c => { corpo += c; }).on('end', async () => {
    res.status = c => { res.statusCode = c; return res; };
    res.json = d => { res.setHeader('content-type', 'application/json; charset=utf-8'); res.end(JSON.stringify(d)); return res; };
    res.send = d => { res.end(d); return res; };
    req.query = Object.fromEntries(u.searchParams);
    try { req.body = corpo ? JSON.parse(corpo) : undefined; } catch (_) { req.body = corpo; }
    try { await require('../../api/' + api[1])(req, res); }
    catch (e) { console.error(e); if (!res.writableEnded) res.status(500).json({ erro: 'Erro local' }); }
  });
}).listen(PORTA, '127.0.0.1', async () => { await semente(); console.log('http://localhost:' + PORTA); });
