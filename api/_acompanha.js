// Para sistemas em JS simples na Vercel (PersisteIA, InspireIA, DesburocratizaIA, QueimadIA).
// Copie para api/_acompanha.js. Variáveis: CENTRAL_URL, CENTRAL_CHAVE, CENTRAL_SISTEMA (só documentação).
//
// No servidor:
//   const { registrar } = require('./_acompanha');
//   registrar({ cliente_id: alunoId, tipo: 'cadastro', detalhe: { nome, email: mail, origem }, req });
//   registrar({ cliente_id: a.id, tipo: 'login', req });
//   registrar({ cliente_id: mail, tipo: 'login_falhou', detalhe: { motivo: 'senha' }, req });   // sem conta: use o e-mail
//   registrar({ cliente_id: aluno.id, tipo: 'passo', passo: 'edital_enviado', status: 'falhou', chave_passo: true, detalhe: { erro } });
// Nunca precisa de await: é melhor esforço e nunca derruba a resposta ao cliente.

function aparelho(req) {
  const ua = String((req && req.headers && req.headers['user-agent']) || '');
  return /iPhone|iPad/.test(ua) ? 'iphone' : /Android/.test(ua) ? 'android' : ua ? 'computador' : null;
}

function enviar(corpo) {
  const url = process.env.CENTRAL_URL, chave = process.env.CENTRAL_CHAVE;
  if (!url || !chave) return Promise.resolve({ ok: false, motivo: 'sem_central' });
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 4000);
  return fetch(url.replace(/\/$/, '') + '/api/evento', {
    method: 'POST', signal: ctl.signal,
    headers: { 'Content-Type': 'application/json', 'x-chave': chave },
    body: JSON.stringify(corpo)
  }).then(r => ({ ok: r.ok })).catch(e => ({ ok: false, motivo: String(e).slice(0, 80) })).finally(() => clearTimeout(t));
}

// Na Vercel a função pode congelar logo depois da resposta: nos pontos críticos
// (cadastro) prefira `await registrar(...)` — leva no máximo 4 s e nunca lança erro.
function registrar({ req, email, ...ev }) {
  if (!ev.cliente_id || !ev.tipo) return Promise.resolve({ ok: false });
  // a gestora e as contas de teste não entram no acompanhamento
  if (email && String(process.env.ADMIN_EMAILS || '').toLowerCase().split(',').map(s => s.trim()).includes(String(email).toLowerCase())) return Promise.resolve({ ok: false });
  return enviar({ ...ev, cliente_id: String(ev.cliente_id), aparelho: ev.aparelho || aparelho(req) });
}

// Rota do navegador → Central. Crie api/acompanhar.js com:
//   const { alunoDoToken } = require('./_lib');
//   module.exports = require('./_acompanha').rotaAcompanhar(async req => { const a = await alunoDoToken(req); return a && a.id; });
// Sem login (InspireIA): rotaAcompanhar(null) usa o id anônimo que o rastreio.js manda.
const TIPOS_NAVEGADOR = new Set(['acesso', 'passo', 'acao', 'erro', 'ajuda', 'saida']);
function rotaAcompanhar(quemE) {
  return async (req, res) => {
    if (req.method !== 'POST') return res.status(405).end();
    let corpo = req.body;
    if (typeof corpo === 'string') { try { corpo = JSON.parse(corpo); } catch (_) { corpo = {}; } } // sendBeacon chega como texto
    corpo = corpo || {};
    let cliente = null;
    try { cliente = quemE ? await quemE(req) : null; } catch (_) {}
    if (!cliente) cliente = corpo.anonimo ? 'anon-' + String(corpo.anonimo).replace(/[^\w-]/g, '').slice(0, 40) : null;
    if (!cliente) return res.status(204).end(); // visitante sem conta: não acompanha
    const eventos = (Array.isArray(corpo.eventos) ? corpo.eventos : []).slice(0, 50)
      .filter(e => e && TIPOS_NAVEGADOR.has(e.tipo))
      .map(e => ({ tipo: e.tipo, passo: e.passo, status: e.status, detalhe: e.detalhe, pagina: e.pagina,
                   sessao: e.sessao, em: e.em, chave_passo: !!e.chave_passo, cliente_id: String(cliente), aparelho: aparelho(req) }));
    if (eventos.length) await enviar({ eventos });
    return res.status(204).end();
  };
}

module.exports = { registrar, rotaAcompanhar };
