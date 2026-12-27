// Apoio dos testes: banco em memória no lugar do Turso, IA de mentira e chamada às
// rotas sem servidor. Nenhuma dependência: usa o SQLite que já vem no Node 22.5+.
// Rodar tudo: node scripts/testes/rodar.js
const Module = require('module');
const { DatabaseSync } = require('node:sqlite');

process.env.ADMIN_EMAILS = ''; process.env.CENTRAL_URL = ''; process.env.RESEND_API_KEY = ''; process.env.GEMINI_API_KEY = '';
const banco = new DatabaseSync(process.env.BANCO_TESTE || ':memory:');
function executar(q, args) {
  const sql = typeof q === 'string' ? q : q.sql, a = (typeof q === 'string' ? args : q.args) || [];
  for (const x of a) if (x !== null && typeof x === 'object') throw new TypeError('argumento inválido: ' + sql);
  const st = banco.prepare(sql);
  if (/^\s*(select|with|pragma)/i.test(sql)) return { rows: st.all(...a), rowsAffected: 0 };
  return { rows: [], rowsAffected: Number(st.run(...a.map(x => x === undefined ? null : typeof x === 'boolean' ? Number(x) : x)).changes) };
}
const cliente = {
  execute: async q => executar(q),
  batch: async lista => {
    banco.exec('BEGIN');
    try { const r = lista.map(q => executar(q)); banco.exec('COMMIT'); return r; }
    catch (e) { banco.exec('ROLLBACK'); throw e; }
  }
};
const falsos = {
  '@libsql/client': { createClient: () => cliente }, '@vercel/blob': {}, '@breezystack/lamejs': {},
  'web-push': { setVapidDetails() {}, sendNotification: async (_, corpo) => { enviadas.push(JSON.parse(corpo)); } }
};
const enviadas = [];
const original = Module._load;
Module._load = function (nome, ...r) { return falsos[nome] || original.call(this, nome, ...r); };

function chamar(rota, { metodo, corpo, token, url } = {}) {
  const fn = require('../../api/' + rota);
  return new Promise((ok, erro) => {
    const res = {
      codigo: 200, cab: {}, setHeader(k, v) { this.cab[k] = v; }, status(c) { this.codigo = c; return this; },
      json(d) { ok({ s: this.codigo, d }); return this; }, send(d) { ok({ s: this.codigo, d }); return this; }, end(d) { ok({ s: this.codigo, d }); return this; }
    };
    const u = url || '/api/' + rota;
    Promise.resolve(fn({ method: metodo || (corpo ? 'POST' : 'GET'), url: u, body: corpo, query: Object.fromEntries(new URL(u, 'http://x').searchParams),
      headers: token ? { authorization: 'Bearer ' + token } : {} }, res)).catch(erro);
  });
}
let feitos = 0, falhas = 0;
async function teste(nome, fn) {
  try { await fn(); feitos++; console.log('  ok  ' + nome); }
  catch (e) { falhas++; process.exitCode = 1; console.log('FALHA ' + nome + '\n      ' + (e && e.stack || e)); }
}
const fim = () => console.log(`${feitos} certos, ${falhas} com falha`);
let n = 0;
async function novoAluno() {
  n++;
  const r = await chamar('auth', { corpo: { acao: 'cadastro', nome: 'Pessoa Teste', email: `t${n}@exemplo.test`, senha: 'segredo-' + n } });
  if (r.s !== 200) throw new Error(JSON.stringify(r));
  return r.d.token;
}
module.exports = { banco, cliente, chamar, teste, fim, novoAluno, enviadas };
