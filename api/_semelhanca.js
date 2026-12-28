// O que é "a mesma pergunta" (27/12/2026), num lugar só, para cartões e questões.
// Três níveis: texto igual; o mesmo assunto com a mesma pergunta; e a pergunta reescrita
// com outras palavras. No último só junta quando a RESPOSTA também combina e não há número,
// negação ou par oposto (federal × estadual) de diferença: na dúvida, ficam as duas.
const norma = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// negrito, aspas e a pontuação do fim não fazem outro cartão (na tela são idênticos); acento e sinais do meio, sim
const igualar = s => String(s || '').toLowerCase().replace(/\*\*|\*|`|["“”«»]/g, '').replace(/\s+/g, ' ').trim().replace(/[ .,;:!?…]+$/, '');
const semParte = s => String(s || '').replace(/ \(parte \d+\)$/, '');
// o assunto pelo nome: o mesmo tópico em dois editais, ou repetido no edital, tem ids diferentes
const chaveDoAssunto = (disciplina, topico) => topico ? norma(disciplina) + '|' + norma(semParte(topico)) : '';

const VAZIAS = new Set(('a o as os um uma uns umas de do da dos das em no na nos nas por pelo pela pelos pelas para com e ou que se ao aos ate sobre entre ' +
  'qual quais e sao ser foi seja como isso esse essa este esta seu sua seus suas ha segundo conforme acordo ' +
  'conceito definicao define defina definido significa significado entende entendido explique cite diga considera considerado chama chamado consiste').split(' '));
const NEGA = new Set('nao nunca jamais nem sem exceto salvo vedado vedada proibido proibida incorreto incorreta errado errada inexiste'.split(' '));
const NUMEROS = { dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, doze: 12, quinze: 15, vinte: 20, trinta: 30, sessenta: 60, noventa: 90, cento: 100 };
const OPOSTOS = new Set(('federal estadual municipal distrital uniao estado municipio publico privado objetivo subjetivo ativo passivo doloso culposo dolo culpa maior menor ' +
  'maximo minimo antes depois direto indireto primeiro segundo terceiro relativo absoluto anulacao revogacao formal material interno externo ' +
  'originario derivado concreto abstrato vinculado discricionario comum especial simples composto').split(' ').map(tronco));
function tronco(p) { return p.replace(/(oes|aes)$/, 'ao').replace(/s$/, '').replace(/[aeo]$/, '').slice(0, 7); }

function ler(texto) {
  const nums = new Set(), nega = new Set(), termos = new Set();
  for (const p of norma(texto).split(' ')) {
    if (!p) continue;
    if (/\d/.test(p)) nums.add(p.replace(/^0+(?=\d)/, '')); else if (NUMEROS[p]) nums.add(String(NUMEROS[p]));
    else if (NEGA.has(p)) nega.add(tronco(p));
    else if (!VAZIAS.has(p)) termos.add(tronco(p));
  }
  return { nums, nega, termos };
}
const iguais = (a, b) => a.size === b.size && [...a].every(x => b.has(x));
const comuns = (a, b) => { let n = 0; for (const x of a) if (b.has(x)) n++; return n; };

/** A resposta diz a mesma coisa? minimo: parte das palavras da mais curta que está na outra. */
function mesmaResposta(a, b, minimo) {
  if (a.nums.size && b.nums.size && !iguais(a.nums, b.nums)) return false;
  if (a.nega.size !== b.nega.size) return false;
  const n = Math.min(a.termos.size, b.termos.size);
  if (!n) return iguais(a.nums, b.nums) && a.termos.size === b.termos.size && !!a.nums.size;
  return comuns(a.termos, b.termos) / n >= minimo;
}
/** 1 = as mesmas palavras; 0 = outra pergunta; no meio, quanto se parecem. */
function perguntaParecida(a, b) {
  if (!iguais(a.nums, b.nums) || !iguais(a.nega, b.nega) || !a.termos.size || !b.termos.size) return 0;
  const n = comuns(a.termos, b.termos), soA = [...a.termos].filter(x => !b.termos.has(x)), soB = [...b.termos].filter(x => !a.termos.has(x));
  if (soA.concat(soB).some(x => OPOSTOS.has(x))) return 0;
  return n / (n + soA.length + soB.length);
}

// cada item vira { exatas: [chaves que, iguais, bastam], frente, assunto, p, r } — p e r já lidos
function cartao(c) {
  const f = igualar(c.frente), assunto = chaveDoAssunto(c.disciplina, c.topico) || String(c.origem || '');
  const exatas = [f + '|v|' + igualar(c.verso)];
  if (String(c.origem || '').startsWith('topico:')) exatas.push(f + '|o|' + assunto);
  return { exatas, frente: f, assunto, p: ler(c.frente), r: ler(c.verso) };
}
const mesmoCartao = (a, b) => {
  if (a.frente === b.frente) return mesmaResposta(a.r, b.r, 0.6);       // em assuntos diferentes, só com a mesma resposta
  const s = perguntaParecida(a.p, b.p);
  // resposta curta ("5 dias") serve a perguntas diferentes: aí só com a pergunta igual
  return s === 1 ? mesmaResposta(a.r, b.r, 0.4) : s >= 0.6 && Math.min(a.r.termos.size, b.r.termos.size) >= 3 && mesmaResposta(a.r, b.r, 0.7);
};
function questao(q, assunto) {
  const me = Array.isArray(q.alternativas), certa = me ? String(q.alternativas[Number(q.correta)] || '') : String(!!q.gabarito);
  const e = igualar(q.enunciado);
  // "Assinale a alternativa correta" abre questões diferentes: a certa entra na chave
  return { exatas: [me ? e + '|' + igualar(certa) : e], frente: null, assunto: (assunto || '') + (me ? '|me' : '|ce'), p: ler(q.enunciado), r: ler(certa), certa, me };
}
const mesmaQuestao = (a, b) => {
  const s = perguntaParecida(a.p, b.p);
  if (a.me) return s >= (Math.min(a.r.termos.size, b.r.termos.size) >= 3 ? 0.7 : 0.85) && a.p.termos.size > 3 && mesmaResposta(a.r, b.r, 0.7);
  // Certo/Errado: uma palavra muda o gabarito; só junta afirmação longa, quase idêntica e de mesmo gabarito
  return a.certa === b.certa && a.p.termos.size >= 4 && s >= 0.85;
};

/** Número do grupo de cada item: os do mesmo grupo são a mesma pergunta. */
function agrupar(itens, igual) {
  const pai = itens.map((_, i) => i), raiz = i => { while (pai[i] !== i) i = pai[i] = pai[pai[i]]; return i; };
  const une = (i, j) => { const a = raiz(i), b = raiz(j); if (a !== b) pai[Math.max(a, b)] = Math.min(a, b); };
  const dono = new Map(), baldes = new Map();
  itens.forEach((x, i) => {
    for (const k of x.exatas) { if (dono.has(k)) une(i, dono.get(k)); else dono.set(k, i); }
    for (const k of [x.frente && 'f|' + x.frente, 'a|' + x.assunto]) if (k) { if (!baldes.has(k)) baldes.set(k, []); baldes.get(k).push(i); }
  });
  for (const l of baldes.values()) for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) if (raiz(l[i]) !== raiz(l[j]) && igual(itens[l[i]], itens[l[j]])) une(l[i], l[j]);
  return itens.map((_, i) => raiz(i));
}
const gruposDeCartoes = linhas => agrupar(linhas.map(cartao), mesmoCartao);
const gruposDeQuestoes = (qs, assuntoDe) => agrupar(qs.map(q => questao(q, assuntoDe && assuntoDe(q))), mesmaQuestao);
const primeiros = (lista, grupos) => { const v = new Set(); return lista.filter((_, i) => !v.has(grupos[i]) && v.add(grupos[i])); };

/** O pacote da aula sem questão nem cartão repetido. Só para mostrar: o gravado não muda. */
function semRepetidosNaAula(p) {
  if (!p || typeof p !== 'object') return p;
  const s = Object.assign({}, p);
  for (const k of ['questoes', 'questoes_me']) if (Array.isArray(p[k])) { const l = p[k].filter(q => q && q.enunciado); s[k] = primeiros(l, gruposDeQuestoes(l)); }
  if (Array.isArray(p.flashcards)) { const l = p.flashcards.filter(c => c && c.frente); s.flashcards = primeiros(l, gruposDeCartoes(l)); }
  return s;
}
/** Dos novos, só o que ainda não existe na aula. */
function soIneditos(novos, existentes, tipo) {
  const todos = existentes.concat(novos).filter(Boolean), g = tipo === 'flashcards' ? gruposDeCartoes(todos) : gruposDeQuestoes(todos);
  const ficam = new Set(primeiros(todos, g));
  return novos.filter(x => ficam.has(x));
}

module.exports = { norma, igualar, chaveDoAssunto, gruposDeCartoes, gruposDeQuestoes, primeiros, semRepetidosNaAula, soIneditos };
