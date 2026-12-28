// Edital repetido (26/12/2026): duplo clique e reenvio criavam o mesmo edital duas
// vezes, e as horas apareciam em dobro. Aqui se reconhece o mesmo edital:
// - ao salvar, para não criar outro;
// - na leitura, para a cópia que já existe não entrar nas somas. Nada é apagado:
//   quem apaga é a pessoa, em Meus editais.
const crypto = require('crypto');

const { norma, chaveDoAssunto } = require('./_semelhanca');

function semelhanca(a, b) {
  if (!a.size || !b.size) return 0;
  let iguais = 0; for (const x of a) if (b.has(x)) iguais++;
  return iguais / (a.size + b.size - iguais);
}

// a e b: { titulo, cargo, data_prova, topicos:Set de nomes normalizados }
function mesmoEdital(a, b) {
  const da = a.data_prova || null, dt = b.data_prova || null;
  if (da && dt && da !== dt) return false;                     // outra prova
  const ca = norma(a.cargo), cb = norma(b.cargo);
  if (ca && cb && ca !== cb) return false;                     // outro cargo
  const s = semelhanca(a.topicos, b.topicos);
  const ta = norma(a.titulo), tb = norma(b.titulo);
  // o mesmo nome aceita leitura um pouco diferente do PDF; nome diferente exige o mesmo programa
  return ta && ta === tb ? s >= 0.4 : s >= 0.9;
}

// O mesmo concurso com datas de prova diferentes: pode ser data lida errado ou prova
// remarcada. Não dá para saber qual vale, então só se avisa; nada sai da soma.
function mesmoConcursoOutraData(a, b) {
  if (!a.data_prova || !b.data_prova || a.data_prova === b.data_prova) return false;
  const ca = norma(a.cargo), cb = norma(b.cargo);
  if (ca && cb && ca !== cb) return false;
  return semelhanca(a.topicos, b.topicos) >= (norma(a.titulo) && norma(a.titulo) === norma(b.titulo) ? 0.4 : 0.9);
}
// { id do edital → [outras datas de prova do que parece ser o mesmo concurso] }
async function datasEmConflito(db, alunoId) {
  const eds = await editaisComTopicos(db, alunoId), mapa = {};
  for (const e of eds) {
    const outras = eds.filter(x => x !== e && mesmoConcursoOutraData(x, e)).map(x => x.data_prova);
    if (outras.length) mapa[e.id] = [...new Set(outras)].sort();
  }
  return mapa;
}

const conjunto = disciplinas => new Set((disciplinas || []).flatMap(d => ((d && d.topicos) || [])
  .map(t => norma(typeof t === 'string' ? t : t && t.nome))).filter(Boolean));

// id que nasce igual para o mesmo pedido: dois cliques ao mesmo tempo disputam a mesma
// linha e o banco só aceita uma. "vez" separa a cópia que a pessoa pediu de propósito.
function idDoEdital(alunoId, { titulo, cargo, data_prova, topicos }, vez) {
  const base = [alunoId, norma(titulo), norma(cargo), data_prova || '', [...topicos].sort().join('|'), vez || 0].join('#');
  const h = crypto.createHash('sha256').update(base).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

// Os editais da conta, já com os tópicos de cada um.
async function editaisComTopicos(db, alunoId) {
  const eds = (await db.execute({
    sql: 'SELECT id, titulo, cargo, data_prova, criado_em FROM editais WHERE aluno_id = ? ORDER BY criado_em', args: [alunoId]
  })).rows.map(e => Object.assign({}, e, { topicos: new Set() }));
  if (!eds.length) return eds;
  const porId = new Map(eds.map(e => [e.id, e]));
  const tops = await db.execute({
    sql: `SELECT d.edital_id AS eid, t.nome FROM topicos t JOIN disciplinas d ON d.id = t.disciplina_id
          WHERE d.edital_id IN (SELECT id FROM editais WHERE aluno_id = ?)`, args: [alunoId]
  });
  for (const t of tops.rows) { const n = norma(t.nome); if (n && porId.has(t.eid)) porId.get(t.eid).topicos.add(n); }
  return eds;
}

/**
 * { id da cópia → id do que vale }. Vale o que está em estudo; senão, o que tem mais
 * sessões concluídas; senão, o mais antigo.
 */
// outraData: também junta o mesmo concurso com outra data de prova (prova remarcada ou data lida
// errado). Serve para não cobrar nem somar em dobro; em Meus editais os dois seguem à vista, com aviso.
async function repetidos(db, alunoId, ativoId, { outraData = false } = {}) {
  const n = (await db.execute({ sql: 'SELECT COUNT(*) AS n FROM editais WHERE aluno_id = ?', args: [alunoId] })).rows[0];
  if (Number(n.n) < 2) return {};
  const eds = await editaisComTopicos(db, alunoId);
  const feitas = {};
  for (const r of (await db.execute({
    sql: "SELECT edital_id AS eid, COUNT(*) AS n FROM cronograma WHERE aluno_id = ? AND status = 'concluido' GROUP BY edital_id", args: [alunoId]
  })).rows) feitas[r.eid] = Number(r.n) || 0;
  eds.sort((a, b) => (b.id === ativoId) - (a.id === ativoId) || (feitas[b.id] || 0) - (feitas[a.id] || 0) || (a.criado_em < b.criado_em ? -1 : 1));
  const principais = [], mapa = {};
  for (const e of eds) {
    const p = principais.find(x => mesmoEdital(x, e) || (outraData && mesmoConcursoOutraData(x, e)));
    if (p) mapa[e.id] = p.id; else principais.push(e);
  }
  return mapa;
}

/**
 * Assunto que o edital traz duas vezes (o mesmo nome, sem contar a numeração): os ids que não se
 * mostram nem se contam. Fica o que já tem estudo; senão, o primeiro. Nada é apagado.
 */
async function assuntosRepetidos(db, alunoId) {
  const r = await db.execute({
    sql: `SELECT t.id, t.nome, d.nome AS disciplina, d.edital_id,
                 (SELECT COUNT(*) FROM cronograma c WHERE c.topico_id = t.id AND c.aluno_id = e.aluno_id AND c.status = 'concluido') AS feitas
          FROM topicos t JOIN disciplinas d ON d.id = t.disciplina_id JOIN editais e ON e.id = d.edital_id
          WHERE e.aluno_id = ? ORDER BY d.ordem, t.ordem`, args: [alunoId]
  });
  const vale = new Map(), fora = new Set();
  for (const t of r.rows) {
    const n = norma(t.nome); if (!n) continue;
    const k = t.edital_id + '|' + chaveDoAssunto(t.disciplina, t.nome), ja = vale.get(k);
    if (!ja) vale.set(k, t);
    else if (Number(t.feitas) > Number(ja.feitas)) { fora.add(ja.id); vale.set(k, t); }
    else fora.add(t.id);
  }
  return fora;
}

module.exports = { assuntosRepetidos, norma, mesmoEdital, datasEmConflito, conjunto, idDoEdital, editaisComTopicos, repetidos };
