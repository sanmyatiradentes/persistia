// Os números do estudo, numa função só (27/12/2026): Hoje, Evolução, conta, baralho, caderno,
// janela de cartões e notificação recebem daqui e só mostram. Antes cada rota contava com o
// seu SQL, e a notificação dizia "9 erros" onde a tela mostrava 5.
// Regras: o edital em estudo e as cópias dele; o dia vira à meia-noite de Manaus; norma local
// sem texto e questão contestada ficam fora; o que se repete conta uma vez.
const { hojeLocal } = require('./_lib');
const { topicosSuspensos } = require('./_normas');
const { denunciadas, chaveDaQuestao, soConferidas } = require('./_questoes');
const { repetidos } = require('./_repetidos');
const { chaveDoAssunto, gruposDeCartoes, gruposDeQuestoes, primeiros } = require('./_semelhanca');

const DOSE_CARTOES = 20;     // cartões por vez
const MAX_ASSUNTOS = 4;      // assuntos por revisão (os outros ficam para amanhã)
const POR_ASSUNTO = 3;       // questões de cada assunto
const MAX_ERROS = 5;         // erros do caderno por revisão

// "20 de 45 cartões": a dose de agora e o total, do mesmo jeito em toda tela
const dito = (hoje, total, um, varios) => (total > hoje ? hoje + ' de ' + total : String(total)) + ' ' + (total === 1 ? um : varios);

/** O edital em estudo e os que são o mesmo concurso (inclusive com outra data). null = conta sem edital. */
async function editaisDoEstudo(db, alunoId, editalId) {
  if (!editalId) return null;
  const mapa = await repetidos(db, alunoId, editalId, { outraData: true });
  return new Set([editalId].concat(Object.keys(mapa).filter(k => mapa[k] === editalId)));
}

// ---------- cartões ----------
// Cartão entra na fila quando o assunto dele foi concluído, quando a pessoa já revisou
// aquele cartão ou quando ela mesma o criou. Abrir a aula grava os cartões dela, e sem
// este filtro a fila cobrava centenas de cartões de assunto ainda não estudado.
const ESTUDADO = `(COALESCE(f.origem, '') NOT LIKE 'topico:%' OR f.intervalo_dias > 0 OR EXISTS (
  SELECT 1 FROM cronograma ce WHERE ce.aluno_id = f.aluno_id AND ce.topico_id = substr(f.origem, 8) AND ce.status = 'concluido'))`;
const doTopico = c => String(c.origem || '').startsWith('topico:');

async function cartoesDoAluno(db, alunoId) {
  const linhas = (await db.execute({
    sql: `SELECT f.id, f.frente, f.verso, f.origem, f.intervalo_dias, f.proxima_revisao, t.nome AS topico, d.nome AS disciplina, d.edital_id, ${ESTUDADO} AS estudado
          FROM flashcards f
          LEFT JOIN topicos t ON t.id = CASE WHEN f.origem LIKE 'topico:%' THEN substr(f.origem, 8) END
          LEFT JOIN disciplinas d ON d.id = t.disciplina_id
          WHERE f.aluno_id = ? ORDER BY f.proxima_revisao, f.id`, args: [alunoId]
  })).rows.map(c => Object.assign({}, c));
  const g = gruposDeCartoes(linhas);
  return linhas.map((c, i) => Object.assign(c, { grupo: g[i] }));
}
/** Os ids do mesmo cartão, contando ele: a nota vale para todos, senão a cópia voltava no mesmo dia. */
async function copiasDoCartao(db, alunoId, id) {
  const l = await cartoesDoAluno(db, alunoId), c = l.find(x => x.id === id);
  return c ? l.filter(x => x.grupo === c.grupo).map(x => x.id) : [id];
}
// Fica a cópia que a pessoa já revisou.
function umPorGrupo(linhas) {
  const ordem = linhas.slice().sort((a, b) =>
    (Number(b.intervalo_dias) > 0) - (Number(a.intervalo_dias) > 0) || String(b.proxima_revisao).localeCompare(String(a.proxima_revisao)));
  const fica = new Set(primeiros(ordem, ordem.map(c => c.grupo)));
  return linhas.filter(c => fica.has(c));
}
// Uma disciplina de cada vez e, dentro dela, um assunto de cada vez; o mais atrasado abre.
function porAssunto(lista) {
  const disc = c => c.disciplina || '', ass = c => disc(c) + '|' + (c.topico || '');
  const inicio = {};
  for (const c of lista) for (const k of ['d' + disc(c), 'a' + ass(c)]) if (!inicio[k] || c.proxima_revisao < inicio[k]) inicio[k] = c.proxima_revisao;
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  return lista.slice().sort((a, b) => cmp(inicio['d' + disc(a)], inicio['d' + disc(b)]) || cmp(disc(a), disc(b)) ||
    cmp(inicio['a' + ass(a)], inicio['a' + ass(b)]) || cmp(ass(a), ass(b)) || cmp(a.proxima_revisao, b.proxima_revisao));
}
async function lerCartoes(db, alunoId, editais, suspensos) {
  const vale = (await cartoesDoAluno(db, alunoId)).filter(c => !(doTopico(c) && suspensos.has(c.origem.slice(7))));
  const doEstudo = c => !editais || !doTopico(c) || editais.has(c.edital_id);
  const agoraIso = new Date().toISOString();
  const devidos = porAssunto(umPorGrupo(vale.filter(c => Number(c.estudado) && doEstudo(c))).filter(c => String(c.proxima_revisao) <= agoraIso));
  // no baralho a marca "para revisar" é a mesma da fila, ainda que a cópia mostrada seja outra
  const naFila = new Set(devidos.map(c => c.grupo));
  const todos = porAssunto(umPorGrupo(vale)).map(c => Object.assign({}, c, { estudado: !!Number(c.estudado), devido: naFila.has(c.grupo) }));
  return { todos, devidos };
}

// ---------- caderno de erros ----------
async function errosDoAluno(db, alunoId) {
  const linhas = (await db.execute({
    sql: `SELECT e.id, e.edital_id, e.topico_id, e.chave, e.questao, e.acertos_seguidos, e.vezes_errada, e.dominado, e.proxima, e.criado_em, e.atualizado_em,
                 e.parte, e.partes, t.nome AS topico, d.nome AS disciplina
          FROM erros e LEFT JOIN topicos t ON t.id = e.topico_id LEFT JOIN disciplinas d ON d.id = t.disciplina_id
          WHERE e.aluno_id = ? ORDER BY e.atualizado_em DESC, e.id LIMIT 3000`, args: [alunoId]
  })).rows.map(x => { let q = null; try { q = JSON.parse(x.questao); } catch (_) { /* linha estragada */ } return Object.assign({}, x, { questao: q }); })
    .filter(x => x.questao && x.questao.enunciado);
  const g = gruposDeQuestoes(linhas.map(x => Object.assign({ _a: chaveDoAssunto(x.disciplina, x.topico) }, x.questao)), q => q._a);
  return linhas.map((x, i) => Object.assign(x, { grupo: g[i] }));
}
async function copiasDoErro(db, alunoId, id) {
  const l = await errosDoAluno(db, alunoId), e = l.find(x => x.id === id);
  return e ? l.filter(x => x.grupo === e.grupo).map(x => x.id) : [id];
}
async function lerErros(db, alunoId, editais, suspensos, fora, hoje) {
  const linhas = (await errosDoAluno(db, alunoId)).filter(x => (!editais || !x.edital_id || editais.has(x.edital_id)) &&
    !suspensos.has(x.topico_id) && !fora.has(x.chave) && !fora.has(chaveDaQuestao(x.questao)));
  // das cópias vale a mexida por último
  const caderno = primeiros(linhas, linhas.map(x => x.grupo)).sort((a, b) => Number(a.dominado) - Number(b.dominado));
  const devidos = caderno.filter(x => !Number(x.dominado) && String(x.proxima) <= hoje).sort((a, b) => (a.proxima < b.proxima ? -1 : a.proxima > b.proxima ? 1 : 0));
  return { caderno, devidos };
}

// ---------- assuntos da revisão ----------
const chavePacote = v => Number(v.partes) > 1 ? v.topico_id + ':' + v.parte + '/' + v.partes : v.topico_id;
async function pacotes(db, chaves) {
  const achados = {}, ks = [...new Set(chaves)].flatMap(k => [k, k + '::pratica']);
  for (let i = 0; i < ks.length; i += 80) {
    const lote = ks.slice(i, i + 80);
    for (const x of (await db.execute({
      sql: `SELECT topico_id, json_extract(json, '$.questoes') AS ce, json_extract(json, '$.questoes_me') AS me,
                   json_extract(json, '$.conferido_em') AS conferido_em, json_extract(json, '$.gabarito_v') AS gabarito_v
            FROM conteudos WHERE topico_id IN (${lote.map(() => '?').join(',')})`, args: lote
    })).rows) {
      try { achados[x.topico_id] = { questoes: JSON.parse(x.ce || '[]') || [], questoes_me: JSON.parse(x.me || '[]') || [], conferido_em: x.conferido_em, gabarito_v: x.gabarito_v }; } catch (_) { /* pacote estragado */ }
    }
  }
  return k => achados[k] || achados[k + '::pratica'] || null;
}
async function lerAssuntos(db, alunoId, editais, suspensos, fora, hoje, errosDeHoje) {
  const ids = editais ? [...editais] : [], noEstudo = c => editais ? ` AND ${c} IN (${ids.map(() => '?').join(',')})` : '';
  // quem já tinha sessões concluídas antes da revisão existir: elas entram na revisão a
  // partir de hoje (uma vez só; depois seguem a escada normal)
  if (editais) await db.execute({
    sql: `INSERT OR IGNORE INTO revisoes (aluno_id, edital_id, topico_id, parte, partes, etapa, proxima, atualizado_em)
          SELECT aluno_id, edital_id, topico_id, COALESCE(parte, 1), COALESCE(partes, 1), 0, ?, ?
          FROM cronograma WHERE aluno_id = ? AND status = 'concluido'${noEstudo('edital_id')}`,
    // data antiga de propósito: se o assunto já foi revisado na cópia do edital, vale aquela revisão
    args: [hoje, '2000-01-01T00:00:00.000Z', alunoId, ...ids]
  });
  const linhas = (await db.execute({
    sql: `SELECT r.topico_id, r.edital_id, r.parte, r.partes, r.etapa, r.reforco, r.proxima, r.atualizado_em, t.nome AS topico, d.nome AS disciplina
          FROM revisoes r JOIN topicos t ON t.id = r.topico_id JOIN disciplinas d ON d.id = t.disciplina_id
          WHERE r.aluno_id = ?${noEstudo('r.edital_id')} ORDER BY r.atualizado_em DESC, r.topico_id`,
    args: [alunoId, ...ids]
  })).rows.filter(v => !suspensos.has(v.topico_id));
  // o mesmo assunto em dois editais, ou duas vezes no edital, é uma revisão: vale a mexida por último
  const vencidos = primeiros(linhas, linhas.map(v => chaveDoAssunto(v.disciplina, v.topico) + '|' + (Number(v.parte) || 1)))
    .filter(v => String(v.proxima) <= hoje)
    .sort((a, b) => Number(b.reforco) - Number(a.reforco) || (a.proxima < b.proxima ? -1 : a.proxima > b.proxima ? 1 : 0) || (a.atualizado_em < b.atualizado_em ? -1 : 1));
  const pacote = await pacotes(db, vencidos.map(chavePacote));
  // questão que já vem pelo caderno, ou por outro assunto de hoje, não se repete
  const lista = [];
  for (const v of vencidos) {
    const p = pacote(chavePacote(v)); if (!p) continue;
    const c = soConferidas(p, v.disciplina + '\n' + v.topico);              // só gabarito já conferido
    const boa = q => q && q.enunciado && !fora.has(chaveDaQuestao(q));
    lista.push({ v, qs: c.questoes.filter(boa).concat(c.questoes_me.filter(q => boa(q) && Array.isArray(q.alternativas))) });
  }
  const todas = errosDeHoje.map(e => ({ q: e.questao, a: chaveDoAssunto(e.disciplina, e.topico) }))
    .concat(lista.flatMap(x => x.qs.map(q => ({ q, a: chaveDoAssunto(x.v.disciplina, x.v.topico) }))));
  const g = gruposDeQuestoes(todas.map(x => Object.assign({ _a: x.a }, x.q)), q => q._a);
  const usados = new Set(g.slice(0, errosDeHoje.length)); let k = errosDeHoje.length;
  const prontos = [];
  for (const x of lista) {
    const pool = x.qs.filter(() => { const n = g[k++]; return !usados.has(n) && usados.add(n); });
    if (!pool.length) continue;
    const ce = pool.filter(q => !Array.isArray(q.alternativas)), me = pool.filter(q => Array.isArray(q.alternativas));
    // de preferência 2 de Certo/Errado e 1 de múltipla escolha
    const nMe = Math.min(1, me.length), nCe = Math.min(ce.length, POR_ASSUNTO - nMe);
    prontos.push(Object.assign({}, x.v, { ce, me, nCe, nMe }));
  }
  return prontos;
}

// ---------- sequência de dias ----------
/** Dias seguidos com estudo até hoje (ou até ontem, se hoje ainda não estudou). */
function seguidos(dias, hoje) {
  const tem = new Set(dias), menos = n => { const d = new Date(hoje + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
  let n = 0; const ini = tem.has(hoje) ? 0 : 1;
  while (tem.has(menos(ini + n))) n++;
  return n;
}
async function sequenciaDoAluno(db, alunoId) {
  const hoje = hojeLocal();
  const dias = (await db.execute({ sql: "SELECT DISTINCT date(criado_em, '-4 hours') AS dia FROM eventos WHERE aluno_id = ? ORDER BY dia DESC LIMIT 1500", args: [alunoId] })).rows.map(r => r.dia);
  return { dias: seguidos(dias, hoje), estudou_hoje: dias.includes(hoje) };
}

/** Só a fila de cartões (a dose da tela de treino e o baralho). */
async function filaDeCartoes(db, alunoId, editalId) {
  const [editais, suspensos] = await Promise.all([editaisDoEstudo(db, alunoId, editalId), topicosSuspensos(db, alunoId)]);
  return lerCartoes(db, alunoId, editais, suspensos);
}

/**
 * Tudo o que as telas contam. `numeros` vai para a tela como está; as listas são o que
 * esses números contam, para a rota que precisa mostrar os itens.
 */
async function numerosDoAluno(db, alunoId, editalId) {
  const hoje = hojeLocal();
  const [editais, suspensos, fora, sequencia] = await Promise.all([editaisDoEstudo(db, alunoId, editalId), topicosSuspensos(db, alunoId), denunciadas(db), sequenciaDoAluno(db, alunoId)]);
  const [cartoes, erros] = await Promise.all([lerCartoes(db, alunoId, editais, suspensos), lerErros(db, alunoId, editais, suspensos, fora, hoje)]);
  const errosHoje = erros.devidos.slice(0, MAX_ERROS);
  const vencidos = await lerAssuntos(db, alunoId, editais, suspensos, fora, hoje, errosHoje), assuntos = vencidos.slice(0, MAX_ASSUNTOS);
  const nq = errosHoje.length + assuntos.reduce((n, a) => n + a.nCe + a.nMe, 0);
  const total = cartoes.devidos.length, dose = Math.min(DOSE_CARTOES, total);
  const numeros = {
    dia: hoje, questoes: nq,
    cartoes: { total, dose, baralho: cartoes.todos.length },
    assuntos: { total: vencidos.length, hoje: assuntos.length },
    erros: { total: erros.devidos.length, hoje: errosHoje.length },
    caderno: { total: erros.caderno.length, ativos: erros.caderno.filter(x => !Number(x.dominado)).length },
    sequencia: sequencia.dias, estudou_hoje: sequencia.estudou_hoje,
    // dose do dia: mostrar "284 cartões, 76 min" assustava e travava a entrada na aula (13/12/2026)
    minutos: Math.max(1, Math.round(nq * 1.2 + dose * 0.25)),
    textos: {
      cartoes: dito(dose, total, 'cartão', 'cartões'),
      assuntos: dito(assuntos.length, vencidos.length, 'assunto', 'assuntos'),
      erros: dito(errosHoje.length, erros.devidos.length, 'erro do caderno', 'erros do caderno')
    }
  };
  return { numeros, cartoes, assuntos, errosHoje, caderno: erros.caderno };
}

module.exports = { DOSE_CARTOES, numerosDoAluno, filaDeCartoes, copiasDoCartao, copiasDoErro, seguidos, sequenciaDoAluno, chavePacote };
