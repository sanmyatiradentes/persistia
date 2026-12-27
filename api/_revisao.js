// Revisão espaçada e caderno de erros — regras compartilhadas.
//
// Cada sessão estudada (um assunto, ou uma parte dele) entra na revisão:
// volta em 1 dia; se a aluna acerta 70% ou mais, o intervalo cresce
// (7, 30, 60 dias; na revisão, 2 de 3 certas bastam); se fica abaixo, volta para 1 dia marcada como reforço.
// Questão errada vai para o caderno de erros e volta até ser acertada duas
// vezes seguidas.

const INTERVALOS = [1, 7, 30, 60];
const META = 0.7;          // questões da aula (6 a 14): 70%
const META_REVISAO = 0.65; // revisão (3 por assunto): 2 de 3 já é firme

const hojeISO = require('./_lib').hojeLocal;
function maisDias(n) {
  const d = new Date(hojeISO() + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// sessão concluída: agenda a primeira revisão (ou reagenda, se refez)
async function agendarRevisao(db, alunoId, editalId, topicoId, parte, partes, nota) {
  const n = (nota == null || !isFinite(Number(nota))) ? null : Number(nota);
  const reforco = n != null && n < META ? 1 : 0;
  await db.execute({
    sql: `INSERT INTO revisoes (aluno_id, edital_id, topico_id, parte, partes, etapa, proxima, nota, reforco, atualizado_em)
          VALUES (?,?,?,?,?,0,?,?,?,?)
          ON CONFLICT(aluno_id, topico_id, parte) DO UPDATE SET
            nota = excluded.nota, reforco = excluded.reforco, atualizado_em = excluded.atualizado_em`,
    args: [alunoId, editalId || null, topicoId, Number(parte) || 1, Number(partes) || 1,
           maisDias(INTERVALOS[0]), n, reforco, new Date().toISOString()]
  });
}

// resultado de uma revisão: sobe ou recomeça a escada
async function registrarRevisao(db, alunoId, topicoId, parte, acertos, total) {
  const r = await db.execute({
    sql: 'SELECT etapa FROM revisoes WHERE aluno_id = ? AND topico_id = ? AND parte = ?',
    args: [alunoId, topicoId, Number(parte) || 1]
  });
  if (!r.rows.length || !total) return null;
  const nota = acertos / total;
  const passou = nota >= META_REVISAO;
  const etapa = passou ? Math.min(INTERVALOS.length - 1, Number(r.rows[0].etapa) + 1) : 0;
  const proxima = maisDias(INTERVALOS[etapa]);
  await db.execute({
    sql: `UPDATE revisoes SET etapa = ?, proxima = ?, nota = ?, reforco = ?, feitas = feitas + 1, atualizado_em = ?
          WHERE aluno_id = ? AND topico_id = ? AND parte = ?`,
    args: [etapa, proxima, nota, passou ? 0 : 1, new Date().toISOString(), alunoId, topicoId, Number(parte) || 1]
  });
  return { passou, proxima, nota };
}

// questão errada entra no caderno (a mesma questão não se duplica)
function chaveDaQuestao(q) {
  return require('crypto').createHash('sha1').update(String(q.enunciado || '')).digest('hex').slice(0, 20);
}
async function anotarErro(db, alunoId, editalId, topicoId, parte, partes, q) {
  const agoraTxt = new Date().toISOString();
  const limpa = {
    tipo: Array.isArray(q.alternativas) ? 'me' : 'ce',
    enunciado: String(q.enunciado || '').slice(0, 2000),
    alternativas: Array.isArray(q.alternativas) ? q.alternativas.map(String).slice(0, 6) : undefined,
    correta: Array.isArray(q.alternativas) ? Number(q.correta) : undefined,
    gabarito: Array.isArray(q.alternativas) ? undefined : !!q.gabarito,
    comentario: String(q.comentario || '').slice(0, 1200)
  };
  if (!limpa.enunciado) return;
  await db.execute({
    sql: `INSERT INTO erros (id, aluno_id, edital_id, topico_id, parte, partes, chave, questao, proxima, criado_em, atualizado_em)
          VALUES (?,?,?,?,?,?,?,?,?,?,?)
          ON CONFLICT(aluno_id, chave) DO UPDATE SET
            acertos_seguidos = 0, dominado = 0, vezes_errada = erros.vezes_errada + 1,
            proxima = excluded.proxima, atualizado_em = excluded.atualizado_em`,
    args: [require('crypto').randomUUID(), alunoId, editalId || null, topicoId || null,
           Number(parte) || 1, Number(partes) || 1, chaveDaQuestao(limpa), JSON.stringify(limpa),
           maisDias(1), agoraTxt, agoraTxt]
  });
}

// erro revisto: duas vezes certo seguidas = dominado
async function registrarErro(db, alunoId, erroId, acertou) {
  const r = await db.execute({ sql: 'SELECT acertos_seguidos FROM erros WHERE id = ? AND aluno_id = ?', args: [erroId, alunoId] });
  if (!r.rows.length) return;
  const seguidos = acertou ? Number(r.rows[0].acertos_seguidos) + 1 : 0;
  const dominado = seguidos >= 2 ? 1 : 0;
  await db.execute({
    sql: `UPDATE erros SET acertos_seguidos = ?, dominado = ?, proxima = ?, atualizado_em = ?,
            vezes_errada = vezes_errada + ? WHERE id = ? AND aluno_id = ?`,
    args: [seguidos, dominado, maisDias(acertou ? 3 : 1), new Date().toISOString(), acertou ? 0 : 1, erroId, alunoId]
  });
}

// Cartão entra na fila quando o assunto dele foi concluído, quando a pessoa já revisou
// aquele cartão ou quando ela mesma o criou. Abrir a aula grava os cartões dela, e sem
// este filtro a fila cobrava centenas de cartões de assunto ainda não estudado.
const CARTAO_ESTUDADO = `(COALESCE(flashcards.origem, '') NOT LIKE 'topico:%' OR flashcards.intervalo_dias > 0 OR EXISTS (
  SELECT 1 FROM cronograma ce WHERE ce.aluno_id = flashcards.aluno_id AND ce.topico_id = substr(flashcards.origem, 8) AND ce.status = 'concluido'))`;

// Fila de cartões, uma só para todas as telas e para o lembrete (27/12/2026). Antes cada
// tela contava de um jeito, e a fila trazia o mesmo cartão duas vezes e assuntos de outro
// concurso no meio. Regras: só o edital em estudo (e a cópia dele) mais os cartões que a
// pessoa criou; cartão repetido aparece uma vez; os do mesmo assunto vêm juntos.
const DOSE_CARTOES = 20;
// negrito, aspas e a pontuação do fim não fazem outro cartão (na tela são idênticos); acento e sinais do meio, sim
const igualar = s => String(s || '').toLowerCase().replace(/\*\*|\*|`|["“”«»]/g, '').replace(/\s+/g, ' ').trim().replace(/[ .,;:!?…]+$/, '');

// iguais: mesma pergunta com a mesma resposta, ou mesma pergunta no mesmo assunto
function chavesDoCartao(c) {
  const frente = igualar(c.frente), chaves = [frente + '|v|' + igualar(c.verso)];
  if (String(c.origem || '').startsWith('topico:')) chaves.push(frente + '|o|' + c.origem);
  return chaves;
}

// O mesmo cartão gravado mais de uma vez: fica a cópia que a pessoa já revisou.
function semCartoesRepetidos(linhas) {
  const ordem = linhas.slice().sort((a, b) =>
    (Number(b.intervalo_dias) > 0) - (Number(a.intervalo_dias) > 0) || String(b.proxima_revisao).localeCompare(String(a.proxima_revisao)));
  const vistos = new Set(), fica = new Set();
  for (const c of ordem) {
    const chaves = chavesDoCartao(c);
    if (!chaves.some(k => vistos.has(k))) fica.add(c);
    chaves.forEach(k => vistos.add(k));
  }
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

/** { todos: baralho sem repetição, devidos: a fila de agora, na ordem de revisar }. */
async function filaDeCartoes(db, alunoId, editalId, { baralho = false } = {}) {
  const r = await db.execute({
    sql: `SELECT f.id, f.frente, f.verso, f.origem, f.intervalo_dias, f.proxima_revisao, t.nome AS topico, d.nome AS disciplina, d.edital_id,
                 ${CARTAO_ESTUDADO.replace(/flashcards\./g, 'f.')} AS estudado
          FROM flashcards f
          LEFT JOIN topicos t ON t.id = CASE WHEN f.origem LIKE 'topico:%' THEN substr(f.origem, 8) END
          LEFT JOIN disciplinas d ON d.id = t.disciplina_id
          WHERE f.aluno_id = ?${baralho ? '' : ' AND ' + CARTAO_ESTUDADO.replace(/flashcards\./g, 'f.')}
          ORDER BY f.proxima_revisao, f.id`,
    args: [alunoId]
  });
  const suspensos = await require('./_normas').topicosSuspensos(db, alunoId);
  const copias = editalId ? await require('./_repetidos').repetidos(db, alunoId, editalId) : {};
  const doTopico = c => String(c.origem || '').startsWith('topico:');
  const doEdital = c => !editalId || !doTopico(c) || c.edital_id === editalId || copias[c.edital_id] === editalId;
  const vale = r.rows.map(c => Object.assign({}, c)).filter(c => !(doTopico(c) && suspensos.has(c.origem.slice(7))));
  const agoraIso = new Date().toISOString();
  const devidos = porAssunto(semCartoesRepetidos(vale.filter(c => Number(c.estudado) && doEdital(c))).filter(c => String(c.proxima_revisao) <= agoraIso));
  if (!baralho) return { todos: [], devidos };
  // no baralho a marca "para revisar" é a mesma da fila, ainda que a cópia mostrada seja outra
  const naFila = new Set(devidos.flatMap(chavesDoCartao));
  const todos = porAssunto(semCartoesRepetidos(vale)).map(c => Object.assign(c, { estudado: !!Number(c.estudado), devido: chavesDoCartao(c).some(k => naFila.has(k)) }));
  return { todos, devidos };
}

module.exports = {
  DOSE_CARTOES, igualar, chavesDoCartao, semCartoesRepetidos, filaDeCartoes, CARTAO_ESTUDADO, INTERVALOS, META, hojeISO, maisDias, agendarRevisao, registrarRevisao, anotarErro, registrarErro, chaveDaQuestao };
