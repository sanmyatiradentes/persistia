// O que é "a mesma pergunta" (27/12/2026), num lugar só, para cartões e questões.
// Três níveis: texto igual; o mesmo assunto com a mesma pergunta; e a pergunta reescrita
// com outras palavras. No último só junta quando a RESPOSTA também combina e não há número,
// negação ou par oposto (federal × estadual) de diferença: na dúvida, ficam as duas.
const norma = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// negrito, aspas e a pontuação do fim não fazem outro cartão (na tela são idênticos); acento e sinais do meio, sim
const igualar = s => String(s || '').toLowerCase().replace(/\*\*|\*|`|["“”«»]/g, '').replace(/\s+/g, ' ').trim().replace(/[ .,;:!?…]+$/, '');
const semParte = s => String(s || '').replace(/ \(parte \d+\)$/, '');
// o assunto pelo nome: o mesmo tópico em dois editais, ou repetido no edital, tem ids diferentes
// "2.3 Redação oficial" em "Língua Portuguesa" e "Redação oficial" em "Redação Oficial" são o mesmo assunto:
// tira a numeração do edital e trata as disciplinas de português como uma só. As outras ficam separadas
// ("Responsabilidade civil" em Civil e em Administrativo são aulas diferentes).
// também sem espaço ("2-Crase", "1.Crase"), por letra ("a) Crase"), em romano ("IV - Crase") ou por extenso ("Item 3: Crase")
const semNumero = s => String(s || '').replace(/^\s*(?:(?:[Ii]tem|[Tt][óo]pico)\s+\d{1,2}(?:\.\d{1,2})*\s*[.)–—:-]\s*|\d{1,2}(?:\.\d{1,2})*\s*(?:[.)–—:-]?\s+(?=\S)|[.)–—:-](?=[A-ZÀ-Ú][a-zà-ú]))|[a-z]\)\s*(?=\S)|[IVX]{1,5}\s*[.)–—-]\s*(?=[A-ZÀ-Ú][a-zà-ú]))/, '');
// "Noções de Direito Administrativo" e "Direito Administrativo" são a mesma matéria
const semNocoes = n => n.replace(/^(?:nocoes(?: basicas| gerais)?|conhecimentos(?: basicos| gerais)?) (?:de|do|da|dos|das|em|sobre) /, '');
const familia = d => { const n = semNocoes(norma(d)); return /portugu|^redacao|gramatica|comunicacao (oficial|escrita)/.test(n) && !/ingles|espanhol/.test(n) ? 'portugues' : n; };
const chaveDoAssunto = (disciplina, topico) => topico ? familia(disciplina) + '|' + semNocoes(norma(semNumero(semParte(topico)))) : '';

/** Corta no fim de uma palavra e diz que cortou, em vez de parar no meio dela. */
function cortar(t, max) {
  t = String(t || '').replace(/\s+/g, ' ').trim();
  return t.length <= max ? t : t.slice(0, max - 1).replace(/\s+\S*$/, '').replace(/[\s,;:–—-]+$/, '') + '…';
}
/** Título do edital sem o cargo repetido ("SEDUC — Professor — Professor"). Vale também para o que já está gravado: só na exibição. */
function tituloDoEdital(titulo) {
  const bruto = String(titulo || '').replace(/\s+/g, ' ').trim(), partes = [];
  for (const p of bruto.split(/\s+[—–|]\s+|\s+-\s+/)) { const n = norma(p); if (n && !(' ' + norma(partes.join(' ')) + ' ').includes(' ' + n + ' ')) partes.push(p.trim()); }
  const t = partes.length < bruto.split(/\s+[—–|]\s+|\s+-\s+/).length ? partes.join(' — ') : bruto;
  // gravado antes com corte seco nos 220 caracteres: a última palavra pode estar pela metade
  return String(titulo || '').length === 220 && partes.length && !/[.!?…]$/.test(t) && norma(t).endsWith(norma(bruto.slice(-12))) ? t.replace(/\s+\S*$/, '').replace(/[\s,;:–—-]+$/, '') + '…' : t;
}

const VAZIAS = new Set(('a o as os um uma uns umas de do da dos das em no na nos nas por pelo pela pelos pelas para com e ou que se ao aos ate sobre entre ' +
  'qual quais e sao ser foi seja como isso esse essa este esta seu sua seus suas ha segundo conforme acordo ' +
  'conceito definicao define defina definido significa significado entende entendido explique cite diga considera considerado chama chamado consiste').split(' '));
const NEGA = new Set('nao nunca jamais nem sem exceto salvo vedado vedada proibido proibida incorreto incorreta errado errada inexiste'.split(' '));
const NUMEROS = { dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, doze: 12, quinze: 15, vinte: 20, trinta: 30, sessenta: 60, noventa: 90, cento: 100 };
const OPOSTOS = new Set(('federal estadual municipal distrital uniao estado municipio publico privado objetivo subjetivo ativo passivo doloso culposo dolo culpa maior menor ' +
  'maximo minimo antes depois direto indireto primeiro segundo terceiro relativo absoluto anulacao revogacao formal material interno externo ' +
  'originario derivado concreto abstrato vinculado discricionario comum especial simples composto').split(' ').map(tronco));
// palavras que não dizem de que assunto é a pergunta
const GENERICAS = new Set(('prazo dispositivo dispositivos legal legais lei leis norma normas artigo tema assunto topico materia principal principais caracteristica caracteristicas exemplo exemplos ' +
  'regra regras funcao funcoes objetivo objetivos finalidade diferenca requisito requisitos elemento elementos tipo tipos especie especies autoridade competente competencia base fundamento previsao ' +
  'aplicavel aplicaveis relacionado relacionados relacionada relacionadas trata tratam regulam regula disciplinam importancia pena sancao principio principios classificacao quem quando onde quanto quantos quantas').split(' ').map(tronco));
const DEFINICAO = /^(o que (e|sao|significa)|quem (e|sao)|qual (e )?(o |a )?(conceito|definicao|significado)|defina|conceitue|conceito de|definicao de)\b/;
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
  const p = ler(c.frente), n = norma(c.frente), daAula = String(c.origem || '').startsWith('topico:');
  return { exatas, frente: f, assunto, p, r: ler(c.verso), daAula,
    tema: norma(semParte(c.topico)).replace(/^[\d ]+/, ''),               // "3.1 Povos indígenas" e "Povos indígenas" são o mesmo
    definicao: DEFINICAO.test(n), proprios: [...p.termos].filter(x => !GENERICAS.has(x)).length };
}
// A mesma pergunta, palavra por palavra, em assuntos com nomes ou editais diferentes (27/12/2026):
// "Quem são os povos indígenas?" aparecia três vezes, cada uma com a resposta escrita de um jeito.
// Só fica separada quando a pergunta depende do assunto ("Qual é o prazo?") ou a resposta contradiz.
function mesmaFrente(a, b) {
  if (mesmaResposta(a.r, b.r, 0.6)) return true;
  if (!a.daAula || !b.daAula) return false;                              // cartão que a pessoa escreveu é dela
  const n = comuns(a.r.termos, b.r.termos) / (Math.min(a.r.termos.size, b.r.termos.size) || 1);
  const contradiz = (a.r.nums.size && b.r.nums.size && !comuns(a.r.nums, b.r.nums)) || !a.r.nega.size !== !b.r.nega.size;
  if (a.definicao && a.proprios >= 2) return true;                       // a pergunta já diz do que trata
  if (contradiz) return false;
  if (a.tema && a.tema === b.tema) return a.definicao || n >= 0.2;
  if (!a.tema || !b.tema) return a.proprios >= 1;                        // o edital de um deles foi apagado
  return a.proprios >= 2 && n >= 0.3;
}
const mesmoCartao = (a, b) => {
  if (a.frente === b.frente) return mesmaFrente(a, b);
  const s = perguntaParecida(a.p, b.p);
  // resposta curta ("5 dias") serve a perguntas diferentes: aí só com a pergunta igual
  return s === 1 ? mesmaResposta(a.r, b.r, 0.4) : s >= 0.6 && Math.min(a.r.termos.size, b.r.termos.size) >= 3 && mesmaResposta(a.r, b.r, 0.7);
};
// "Questão 3:", "(FGV - 2023)" e "a)" não fazem outra questão
const semRotulo = s => String(s || '').replace(/^\s*(?:(?:quest[ãa]o|item)\s*(?:n[º°.]*\s*)?\d+\s*[.:)–—-]+\s*|\d{1,3}\s*[.)]\s+(?=\S)|\((?![^()]*\b(?:lei|lc|cf|cp|cpc|cpp|art|decreto|constitui|s[úu]mula|resolu|portaria|emenda))[^()]{2,60}\b(?:19|20)\d\d[^()]{0,30}\)\s*[-–—:]?\s*)+/i, '');
// Interpretação de texto: "Texto: …" + linha em branco + a pergunta. O mesmo texto serve a várias questões, como na prova:
// a comparação olha a pergunta, e o texto à parte (juntos, duas perguntas sobre um texto longo pareciam a mesma).
function textoBase(enunciado) {
  const s = String(enunciado || ''), m = s.match(/^Texto:\s*([\s\S]+?)\n\s*\n(?:Item|Quest[ãa]o):\s*([\s\S]+)$/) || s.match(/^Texto:\s*([\s\S]{60,})\n\s*\n([\s\S]+)$/);
  return m ? { base: m[1].trim(), item: m[2].trim() } : { base: '', item: s };
}
/** Para mostrar em lista: o texto-base inteiro só na primeira questão que o usa. */
const umTextoPorVez = qs => qs.map((q, i) => {
  const { base, item } = textoBase(q.enunciado), j = base ? qs.findIndex(x => textoBase(x.enunciado).base === base) : i;
  return j < i ? Object.assign({}, q, { enunciado: `(Mesmo texto da questão ${j + 1}.) ${item}` }) : q;
});
const palavrasDoTexto = t => new Set(norma(t).split(' ').filter(p => p.length > 3));
/** O mesmo texto-base, ainda que com uma palavra ou outra trocada. */
function mesmoTexto(a, b) {
  if (norma(a) === norma(b)) return true;
  const x = palavrasDoTexto(a), y = palavrasDoTexto(b), n = Math.min(x.size, y.size);
  return n >= 12 && comuns(x, y) / Math.max(x.size, y.size) >= 0.8;
}
/** Os textos-base das questões, um de cada. */
function textosUsados(qs) {
  return qs.map(q => textoBase(q && q.enunciado).base).filter(Boolean).reduce((l, t) => l.some(x => mesmoTexto(x, t)) ? l : l.concat(t), []);
}
const semLetra = s => String(s || '').replace(/^\s*\(?[a-eA-E]\s*[).:]\s+/, '');
// as mesmas alternativas, em qualquer ordem e com qualquer letra. Acento fica: "à" e "a" são alternativas diferentes
const opcoes = l => [...new Set(l.map(a => igualar(semLetra(a))))].sort().join('|');
function questao(q, assunto) {
  const me = Array.isArray(q.alternativas), certa = me ? semLetra(q.alternativas[Number(q.correta)] || '') : String(!!q.gabarito);
  const e = igualar(semRotulo(q.enunciado)), { base, item } = textoBase(q.enunciado);
  // "Assinale a alternativa correta" abre questões diferentes: a certa entra na chave
  return { exatas: me ? [e + '|' + igualar(certa), e + '|o|' + opcoes(q.alternativas)] : [e], frente: null, opcoes: me && q.alternativas.length > 2 ? opcoes(q.alternativas) : null, assunto: (assunto || '') + (me ? '|me' : '|ce'), p: ler(semRotulo(item)), r: ler(certa), certa: igualar(certa), me, base };
}
const mesmaQuestao = (a, b) => {
  if ((a.base || b.base) && !mesmoTexto(a.base, b.base)) return false;                                 // a mesma pergunta sobre outro texto é outra questão
  const s = perguntaParecida(a.p, b.p);
  if (a.me && a.opcoes && a.opcoes === b.opcoes && a.certa === b.certa && s >= 0.5) return true; // só o enunciado foi reescrito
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

// na aula todos os cartões são do mesmo assunto: a mesma pergunta aparece uma vez
const daMesmaAula = c => ({ frente: c.frente, verso: c.verso, origem: 'topico:aula' });

/** O pacote da aula sem questão nem cartão repetido. Só para mostrar: o gravado não muda. */
function semRepetidosNaAula(p) {
  if (!p || typeof p !== 'object') return p;
  const s = Object.assign({}, p);
  for (const k of ['questoes', 'questoes_me']) if (Array.isArray(p[k])) { const l = p[k].filter(q => q && q.enunciado); s[k] = primeiros(l, gruposDeQuestoes(l)); }
  if (Array.isArray(p.flashcards)) { const l = p.flashcards.filter(c => c && c.frente); s.flashcards = primeiros(l, gruposDeCartoes(l.map(daMesmaAula))); }
  return s;
}
/** Dos novos, só o que ainda não existe na aula. */
function soIneditos(novos, existentes, tipo) {
  const todos = existentes.concat(novos).filter(Boolean), g = tipo === 'flashcards' ? gruposDeCartoes(todos.map(daMesmaAula)) : gruposDeQuestoes(todos);
  const ficam = new Set(primeiros(todos, g));
  return novos.filter(x => ficam.has(x));
}

/** Tira da aula as questões que outra parte do mesmo assunto já traz. Se não sobrar nenhuma, a aula fica como está. */
function semAsDeOutraParte(p, outras) {
  if (!p || !outras.length) return p;
  const s = Object.assign({}, p);
  for (const k of ['questoes', 'questoes_me']) if (Array.isArray(p[k])) {
    const meus = p[k].filter(q => q && q.enunciado), delas = outras.flatMap(o => (o && Array.isArray(o[k]) ? o[k] : [])).filter(q => q && q.enunciado);
    const g = gruposDeQuestoes(delas.concat(meus)), ja = new Set(g.slice(0, delas.length));
    s[k] = meus.filter((_, i) => !ja.has(g[delas.length + i]));
  }
  return (s.questoes || []).length + (s.questoes_me || []).length ? s : p;
}

/** Quase iguais que não se juntam por certeza: a segunda leva parecida = número da primeira na lista.
 *  É só um aviso, então basta a maior parte das palavras em comum, ainda que uma delas mude o gabarito. */
function marcarParecidas(qs) {
  const l = qs.map(q => questao(q)), parte = (a, b) => comuns(a, b) / (Math.min(a.size, b.size) || 1);
  return qs.map((q, i) => {
    const y = l[i], j = l.findIndex((x, k) => k < i && x.me === y.me && (x.base === y.base || mesmoTexto(x.base, y.base)) && Math.min(x.p.termos.size, y.p.termos.size) >= 3 &&
      parte(x.p.termos, y.p.termos) >= 0.75 && (!x.me || parte(x.r.termos, y.r.termos) >= 0.5));   // "Assinale a correta": decide a resposta
    return j < 0 ? q : Object.assign({}, q, { parecida: j + 1 });
  });
}

module.exports = { textoBase, umTextoPorVez, mesmoTexto, textosUsados, cortar, tituloDoEdital, semAsDeOutraParte, semNumero, marcarParecidas, norma, igualar, chaveDoAssunto, gruposDeCartoes, gruposDeQuestoes, primeiros, semRepetidosNaAula, soIneditos };
