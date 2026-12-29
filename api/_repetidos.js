// Edital repetido (26/12/2026): duplo clique e reenvio criavam o mesmo edital duas
// vezes, e as horas apareciam em dobro. Aqui se reconhece o mesmo edital:
// - ao salvar, para não criar outro;
// - na leitura, para a cópia que já existe não entrar nas somas. Nada é apagado:
//   quem apaga é a pessoa, em Meus editais.
const crypto = require('crypto');

const { norma, chaveDoAssunto, semNumero, tituloDoEdital } = require('./_semelhanca');

function semelhanca(a, b) {
  if (!a.size || !b.size) return 0;
  let iguais = 0; for (const x of a) if (b.has(x)) iguais++;
  return iguais / (a.size + b.size - iguais);
}

// a e b: { titulo, cargo, data_prova, topicos:Set de nomes normalizados }
function mesmoEdital(a, b) {
  const da = a.data_prova || null, dt = b.data_prova || null;
  return !(da && dt && da !== dt) && mesmoConcurso(a, b);       // outra prova
}
// A IA lê o mesmo PDF duas vezes e reparte o programa de jeitos diferentes (43 assuntos numa vez, 90 na outra):
// só pelo nome dos tópicos o segundo cadastro parecia outro concurso. Vale também quanto das PALAVRAS do programa coincide.
const palavras = t => new Set([...t].flatMap(x => x.split(' ')).filter(x => x.length > 3));
const dentro = (a, b) => { let n = 0; for (const x of a) if (b.has(x)) n++; return n / (Math.min(a.size, b.size) || 1); };
const SEM_PESO = new Set('concurso publico edital abertura retificado retificacao numero de do da dos das para o a e no na n'.split(' '));
// "SEDUC AM" e "Concurso Público SEDUC/AM 2026": um nome inteiro dentro do outro, sem ano nem número que contradiga
function nomeParecido(ta, tb) {
  const l = t => t.split(' ').filter(x => x && !SEM_PESO.has(x)), A = new Set(l(ta).filter(x => !/^\d+$/.test(x))), B = new Set(l(tb).filter(x => !/^\d+$/.test(x)));
  const na = l(ta).filter(x => /^\d+$/.test(x)), nb = l(tb).filter(x => /^\d+$/.test(x));
  if (na.length && nb.length && !na.every(x => nb.includes(x)) && !nb.every(x => na.includes(x))) return false;
  return Math.min(A.size, B.size) >= 2 && dentro(A, B) === 1;
}
function mesmoConcurso(a, b, outraData) {
  const ca = norma(a.cargo), cb = norma(b.cargo);
  if (ca && cb && ca !== cb) return false;                     // outro cargo
  const s = semelhanca(a.topicos, b.topicos);
  if (s >= 0.9) return true;
  const ta = norma(tituloDoEdital(a.titulo)), tb = norma(tituloDoEdital(b.titulo));
  if (!ta || !tb) return false;
  const pa = palavras(a.topicos), pb = palavras(b.topicos), p = Math.min(pa.size, pb.size) >= 12 ? dentro(pa, pb) : 0;
  // o mesmo nome aceita leitura diferente do PDF (sem o cargo nos dois, pede mais: a parte comum dos cargos é grande);
  // nome só parecido pede mais e a mesma data; nome diferente exige o mesmo programa
  return ta === tb ? s >= 0.4 || p >= (ca && cb ? 0.6 : 0.8) : !outraData && nomeParecido(ta, tb) && (s >= 0.6 || p >= 0.8);
}

// O mesmo concurso com datas de prova diferentes: pode ser data lida errado ou prova
// remarcada. Não dá para saber qual vale: Meus editais avisa e nada é apagado, mas as horas não somam em dobro.
function mesmoConcursoOutraData(a, b) {
  if (!a.data_prova || !b.data_prova || a.data_prova === b.data_prova) return false;
  return mesmoConcurso(a, b, true);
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
  .map(t => norma(semNumero(typeof t === 'string' ? t : t && t.nome)))).filter(Boolean));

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
  for (const t of tops.rows) { const n = norma(semNumero(t.nome)); if (n && porId.has(t.eid)) porId.get(t.eid).topicos.add(n); }
  return eds;
}

/**
 * { id da cópia → id do que vale }. Vale o que está em estudo; senão, o que tem mais
 * sessões concluídas; senão, o mais antigo.
 */
// Uma regra só em todas as telas (28/12/2026): o mesmo concurso com outra data de prova (remarcada ou lida
// errado) também é cópia. Em Meus editais a cópia segue à vista, com aviso, e quem apaga é a pessoa.
async function repetidos(db, alunoId, ativoId) {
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
    const p = principais.find(x => mesmoEdital(x, e) || mesmoConcursoOutraData(x, e));
    if (p) mapa[e.id] = p.id; else principais.push(e);
  }
  return mapa;
}

/**
 * Assunto que o edital traz duas vezes (o mesmo nome, sem contar a numeração): os ids que não se
 * mostram nem se contam. Fica o que já tem estudo; senão, o primeiro. Nada é apagado.
 * Traz também os ids das sessões repartidas em dobro (pedacosAMais).
 */
async function assuntosRepetidos(db, alunoId) {
  const r = await db.execute({
    sql: `SELECT t.id, t.nome, d.nome AS disciplina, d.edital_id,
                 (SELECT COUNT(*) FROM cronograma c WHERE c.topico_id = t.id AND c.aluno_id = e.aluno_id AND c.status = 'concluido') AS feitas
          FROM topicos t JOIN disciplinas d ON d.id = t.disciplina_id JOIN editais e ON e.id = d.edital_id
          WHERE e.aluno_id = ? ORDER BY d.ordem, t.ordem`, args: [alunoId]
  });
  const fora = assuntosAMais(r.rows);
  const ped = await db.execute({ sql: `SELECT c.id, c.status, c.data, c.horas, c.partes, t.peso FROM cronograma c JOIN topicos t ON t.id = c.topico_id
          WHERE c.aluno_id = ? AND c.topico_id IN (SELECT topico_id FROM cronograma WHERE aluno_id = ? AND instr(id, '~') > 0)`, args: [alunoId, alunoId] });
  for (const x of pedacosAMais(ped.rows)) fora.add(x);
  return fora;
}
// Aula repartida duas vezes por duas telas abertas ao mesmo tempo (até 28/12/2026): os pedaços somavam mais horas que a aula.
// Devolve os ids dos pedaços que passam do tamanho dela; os concluídos ficam sempre.
function pedacosAMais(linhas) {
  const grupos = {}, fora = [];
  for (const r of linhas) { const b = String(r.id).split('~')[0]; (grupos[b] = grupos[b] || []).push(r); }
  for (const g of Object.values(grupos)) {
    if (g.length < 2) continue;
    const aula = tamanhoDoAssunto(g[0].peso) / (Number(g[0].partes) || 1); let soma = 0;
    g.sort((a, b) => (b.status === 'concluido') - (a.status === 'concluido') || String(a.data).localeCompare(String(b.data)));
    for (const r of g) { const h = Number(r.horas) || 0; if (r.status !== 'concluido' && soma + h > aula + h / 2) fora.push(r.id); else soma += h; }
  }
  return fora;
}
// horas de estudo do assunto no plano (a mesma conta de quando o plano é montado)
const tamanhoDoAssunto = peso => Math.min(12, Math.max(0.5, Number(peso) || 1.5));
// "Lei nº 8.112/1990", "Lei 8.112/90" e "Lei Federal n. 8.112/1990" são a mesma lei
const nomeDaLei = n => n.replace(/(\d) (\d{3})\b/g, '$1$2').replace(/\b(lei|decreto|resolucao|portaria)((?: complementar)?)(?: federal)?(?: (?:n|no|numero))?(?= \d)/g, '$1$2')
  .replace(/\b(\d{3,5}) (\d{2})(?!\d)/, (_, a, b) => a + ' ' + (Number(b) > 40 ? '19' : '20') + b);
// linhas: {id, nome, disciplina, edital_id, feitas}, na ordem do edital
function assuntosAMais(linhas) {
  const vale = new Map(), fora = new Set();
  for (const t of linhas) {
    const n = norma(semNumero(t.nome)); if (!n) continue;
    // a mesma lei em duas disciplinas ("Lei 8.112/1990" em Administrativo e em Legislação) é uma aula só
    const l = nomeDaLei(n), lei = /\b(?:lei|decreto|resolucao|portaria)\b.*\d{3}/.test(l);
    const k = t.edital_id + '|' + (lei ? 'lei|' + l : chaveDoAssunto(t.disciplina, t.nome)), ja = vale.get(k);
    if (!ja) vale.set(k, t);
    else if (Number(t.feitas) > Number(ja.feitas)) { fora.add(ja.id); vale.set(k, t); }
    else fora.add(t.id);
  }
  return fora;
}

module.exports = { assuntosAMais, pedacosAMais, tamanhoDoAssunto, assuntosRepetidos, norma, mesmoEdital, datasEmConflito, conjunto, idDoEdital, editaisComTopicos, repetidos };
