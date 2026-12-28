// O que o código prova sozinho sobre uma aula já gravada (27/12/2026), sem IA e sem mudar o banco:
// - crase onde ela nunca existe ("à partir", "à ele", "a cidade à que me refiro");
// - regra de crase dita ao contrário, na aula ou no macete, e macete que contradiz a aula;
// - de onde vem cada questão (artigo que está na nossa base) ou que não há fonte indicada;
// - quais questões podem levar o selo. A conferência é do gabarito da questão, nunca da teoria.
// Só casos sem dúvida: exemplo marcado como errado na própria frase não é apontado.
const { artigosCitados, recortarArtigo, nomeDaLei } = require('./_artigos');
const { fonteOficial } = require('./_fontes');
const { marcarParecidas } = require('./_semelhanca');

const I = '(?<![\\p{L}\\p{N}-])', F = '(?![\\p{L}\\p{N}-])';
const re = corpo => new RegExp(I + corpo + F, 'giu');
const VERBOS = 'partir|fazer|estudar|ler|escrever|chover|falar|cantar|correr|trabalhar|sair|dizer|ver|ser|ter|comer|beber|brincar|pensar|dormir|andar|viajar|começar|aprender|ensinar|ajudar|chorar|rir|jogar|comprar|vender|pagar|contar|gritar|responder|perguntar|entender|escolher|resolver|calcular|observar|respeitar|cumprir|seguir|procurar|receber|lutar|conversar|tocar|treinar|discutir|participar|colaborar|voltar|chegar|entrar|subir|descer|crescer|melhorar|construir|buscar|visitar|usar|obedecer|assistir|explicar|praticar|agir|recorrer|julgar|decidir|exigir|apresentar|requerer|denunciar|investigar|prestar|exercer';
const MASCULINAS = 'lápis|pé|pés|cavalo|prazo|gás|vapor|óleo|álcool|bordo|respeito|tempo|convite|pedido|carvão|jato|laser';
const PRONOMES = 'ele|eles|ela|elas|você|vocês|mim|ti|nós|vós|alguém|ninguém|cada|qualquer|todos|tudo|isso|isto|um|esse|esses|este|estes|essa|essas|esta|estas';
const NUMEROS = 'dois|duas|três|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|quinze|vinte|trinta|quarenta|cinquenta|sessenta|cem|(?:[2-9]|\\d{2,})(?![.,]?\\d|\\s?[ªº°])';
const LUGAR = 'metros?|km|quilômetros?|quadras?|quarteirões|passos';
// "à que" está certo quando vale "àquela que" ("igual à que comprei", "refiro-me à que chegou").
// Só é erro certo com nome feminino retomado e verbo que pede "a": "a cidade à que me refiro".
const PEDEM_DEPOIS = 'relação|referência|respeito|alusão|menção|semelhança|igualdade|oposição|preferência|obediência|resposta|adesão|crítica|homenagem|volta|comparação|devido|quanto|igual|semelhante|anterior|posterior|superior|inferior|idêntica|equivalente|parecida|preferível';
const A_QUE = `(?:a|as|uma|umas|essa|esta|aquela|da|na|pela|nessa|nesta|dessa|desta)\\s+(?!(?:${PEDEM_DEPOIS})${F})\\p{L}+\\s+às?\\s+que\\s+(?:(?:se|me|nos|te)\\s+(?:refir|refer)\\p{L}*|(?:se\\s+)?alud\\p{L}*|(?:eu|nós|ele|ela|eles|elas|você|vocês)\\s+(?:se\\s+|me\\s+|nos\\s+)?(?:refir|refer|alud|assist|obedec|aspir|pertenc|recorr|dedic|submet|cheg|foi|foram)\\p{L}*|me\\s+dedi\\p{L}*|cheguei|chegamos|fui|fomos|vou|vamos)`;

const semCrase = t => t.replace(/às/g, 'a').replace(/Às/g, 'A').replace(/à/g, 'a').replace(/À/g, 'A');
const REGRAS = [
  [re('(às|à|aos|ao|de|da|das|do|dos|em|com|na|nas|no|pela|pelas|pelo|pelos)\\s+\\1'), t => t.split(/\s+/)[0], 'palavra repetida'],
  [re(A_QUE), t => t.replace(/às?(?=\s+que)/i, semCrase), 'não há crase antes do “que” que só retoma o nome; “à que” só existe quando vale “àquela que”'],
  [re('às?\\s+que\\s+(?:horas?|ponto|preço|custo|título)'), semCrase, 'não há crase antes de “que” em pergunta ou expressão de tempo'],
  [/^["“'‘—–-]?\s*À que(?!\p{L})(?=[^.!?]*\?)/giu, t => semCrase(t), 'não há crase antes de “que” em pergunta'],
  [re(`daqui\\s+às?\\s+(?:uma|${NUMEROS})\\s*(?:horas?|h|minutos?|min|segundos?|dias?|semanas?|mês|meses|anos?|${LUGAR})`), semCrase, 'não há crase em “daqui a” com tempo ou distância'],
  [re(`às?\\s+(?:${VERBOS})`), semCrase, 'não há crase antes de verbo'],
  [re(`às?\\s+(?:${MASCULINAS})`), semCrase, 'não há crase antes de palavra masculina'],
  [re(`às?\\s+(?:${PRONOMES})`), semCrase, 'não há crase antes desse pronome'],
  [re('(cara|gota|dia|face|frente|passo|boca|lado|ponta) à \\1'), semCrase, 'não há crase entre palavras repetidas'],
  [re(`à\\s+(?:${NUMEROS})\\s*(?:minutos?|segundos?|dias|semanas|meses|anos|${LUGAR})`), semCrase, 'não há crase antes desse numeral']
];
// a frase diz que o exemplo está errado, ou fala da regra ("não se usa crase em “à pé”")
const CONTRAEXEMPLO = /[✗✘❌×]|(?<!\p{L})(?:não|nunca|jamais|sem|nem|errad\p{L}*|incorret\p{L}*|inadequad\p{L}*|erros?|evit\p{L}*|desvios?|proibid\p{L}*|em vez de|no lugar de|troque|trocar|substitu\p{L}*|corrij\p{L}*|corrig\p{L}*|engan\p{L}*|confund\p{L}*|desnecess\p{L}*|indevid\p{L}*|dispensa\p{L}*|pegadinhas?|armadilhas?)(?!\p{L})/iu;
const frases = t => String(t || '').replace(/\*\*|__/g, '').split(/(?<=[.!?;|\n])\s+/).map(f => f.trim()).filter(Boolean);

function errosDeUso(f) {
  if (CONTRAEXEMPLO.test(f)) return [];
  const saida = []; let resto = f;
  for (const [r, certo, motivo] of REGRAS) resto = resto.replace(r, t => { saida.push({ tipo: 'uso', trecho: f, erro: t, certo: certo(t), motivo }); return '§'; });
  return saida;
}

// ---------- a regra dita na frase ----------
// [nome, como aparece depois de "antes de", o certo: há crase? (null = varia, só serve para comparar)]
const CONTEXTOS = [
  ['verbo', /(?<!\p{L})verbos?(?!\p{L})/iu, false],
  ['palavra masculina', /(?:palavras?|substantivos?|nomes?|termos?)\s+(?:do gênero\s+)?masculin/iu, false],
  ['pronome pessoal', /pronomes?\s+pessoa/iu, false],
  ['artigo indefinido', /artigos?\s+indefinid/iu, false],
  ['“que”', /["“'‘«]\s*que\s*["”'’»]|pronomes?\s+relativos?\s+que(?!\p{L})|antes\s+d[eo]\s+que(?!\p{L})|^\s*q\s*[—–:-]\s*que(?!\p{L})/iu, false],
  ['hora exata', /(?<!\p{L})horas?\s+(?:exatas?|determinadas?|do relógio)|indicação\s+de\s+horas?/iu, true],
  ['pronome possessivo', /possessiv/iu, null],
  ['nome de cidade', /nomes?\s+(?:próprios?\s+)?de\s+(?:cidades?|lugar(?:es)?)/iu, null]
];
const RESSALVA = /exce[çt]|salvo|a não ser|facultativ|opcional|depende|àquel|aquel[ae]|equival|demonstrativ|à moda|maneira de|estilo de|até\s|(?:só|somente|apenas)\s+(?:há|se|ocorre|quando|haverá)|não\s+(?:se\s+)?(?:esque|confund|err[ea]|deixe)/iu;
const NEGA = /(?<!\p{L})(?:não|nunca|jamais|nem|sem|proibid\p{L}*|dispensa\p{L}*|inexist\p{L}*|vedad\p{L}*)(?!\p{L})/iu;
const AFIRMA = /(?<!\p{L})(?:usa-se|use|usar|usamos|há|ocorre|existe|obrigatóri\p{L}*|leva|recebe|coloque|coloca-se|emprega-se|empregue|sempre|exige|crase sim|com crase)(?!\p{L})/iu;
// "É errado usar crase antes de verbo" nega com outras palavras: na dúvida, não se lê regra nenhuma
const FALA_DO_ERRO = /errad|incorret|equívoc|engan|confund|mito|achar|pensar que|dizer que|afirma/iu;
/** [{contexto, usa, certo}] — solto: item de macete, que não precisa dizer "crase antes de". */
function regrasNaFrase(f, solto) {
  if (RESSALVA.test(f) || FALA_DO_ERRO.test(f)) return [];
  if (!solto && !/crase|acento grave/i.test(f)) return [];
  const usa = NEGA.test(f) ? false : AFIRMA.test(f) ? true : null;
  if (usa === null) return [];
  const alvo = solto ? f : ((f.match(/(?:antes|diante)\s+d[eao]s?\s.*|com\s+(?:indicação|hora).*/iu) || [''])[0]);
  return alvo ? CONTEXTOS.filter(c => c[1].test(alvo)).map(([contexto, , certo]) => ({ contexto, usa, certo })) : [];
}
const dizer = r => r.certo ? `a regra é o contrário: há crase com ${r.contexto}` : r.contexto === '“que”'
  ? 'antes de “que” só há crase quando “à que” vale “àquela que”; fora disso, não há' : `a regra é o contrário: não há crase antes de ${r.contexto}`;
function errosDeRegra(f, solto) {
  const s = regrasNaFrase(f, solto).filter(r => r.certo !== null && r.usa !== r.certo).map(r => ({ tipo: 'regra', trecho: f, erro: f, certo: null, motivo: dizer(r) }));
  // "Vou a, volto da: crase há. Vou a, volto de: crase pra quê?" — ao contrário, ensina errado
  if (/volt\p{L}*\s+["“']?de["”']?\s*[,:;–—-]?\s*(?:tem\s+|com\s+)?crase\s+(?:há|sim|tem)/iu.test(f) || /volt\p{L}*\s+["“']?da["”']?\s*[,:;–—-]?\s*crase\s+(?:pra|para|não)/iu.test(f))
    s.push({ tipo: 'regra', trecho: f, erro: f, certo: null, motivo: 'o macete está trocado: quem volta “da” leva crase; quem volta “de”, não' });
  return s;
}
const errosDoTexto = (t, solto) => frases(t).flatMap(f => errosDeUso(f).concat(errosDeRegra(f, solto)));
const falaDeCrase = t => /crase|acento grave/i.test(String(t || ''));

/** Tudo o que o código aponta nos textos da aula: [{campo, trecho, erro, certo, motivo, tipo}]. */
function revisarAula(p) {
  if (!p || typeof p !== 'object') return [];
  // trecho que a segunda leitura já julgou certo não volta a ser apontado
  const absolvidos = (p.correcoes_aula || []).filter(c => c && c.resultado === 'estava_certo').map(c => String(c.antes || ''));
  const saida = [], por = (campo, l) => l.forEach(e => { if (!absolvidos.some(a => a.includes(e.trecho))) saida.push(Object.assign({ campo }, e)); });
  const resumo = String(p.resumo || ''), simples = String(p.explicacao_simples || '');
  por('aula', errosDoTexto(resumo)); por('simples', errosDoTexto(simples));
  por('trecho', errosDoTexto(String(p.trecho_chave || '').replace(/\[\[|\]\]/g, '')));
  por('podcast', errosDoTexto(p.podcast)); por('musica', errosDoTexto(p.musica && p.musica.letra));
  const ac = p.acronimo || {}, itens = (Array.isArray(ac.itens) ? ac.itens : []).map(String), deCrase = falaDeCrase([p.topico, p.subtitulo, resumo.slice(0, 3000), ac.sigla].concat(itens).join(' '));
  por('macete', [String(ac.sigla || '')].concat(itens).flatMap(t => errosDeUso(t).concat(deCrase ? errosDeRegra(t, true) : [])));
  if (deCrase) {
    const daAula = frases(resumo + '\n' + simples).flatMap(f => regrasNaFrase(f));
    por('macete', itens.flatMap(t => regrasNaFrase(t, true).filter(r => daAula.some(a => a.contexto === r.contexto && a.usa !== r.usa) && !daAula.some(a => a.contexto === r.contexto && a.usa === r.usa))
      .filter(r => r.certo === null || r.usa !== r.certo).filter(() => !saida.some(e => e.campo === 'macete' && e.trecho === t))
      .map(r => ({ tipo: 'regra', trecho: t, erro: t, certo: null, motivo: `o macete diz o contrário da aula sobre ${r.contexto}` }))));
  }
  return saida;
}

/** O que há de errado na própria questão. Afirmação de gabarito "Errado" pode errar de propósito. */
function errosDaQuestao(q) {
  if (!q) return [];
  const me = Array.isArray(q.alternativas), item = String(q.enunciado || '').replace(/^Texto:[\s\S]*?\n\nItem:\s*/, '');
  const textos = [q.comentario];
  if (!me && q.gabarito === true) textos.push(item);
  if (me && !CONTRAEXEMPLO.test(item)) textos.push(q.alternativas[Number(q.correta)]);
  return textos.flatMap(t => errosDoTexto(t));
}

// ---------- fonte ----------
const BNCC = /\bE[FIM]\d{2}[A-Z]{2,3}\d{2,3}\b/g;
function fontesDosTextos(textos, contexto) {
  const fa = fonteOficial(String(contexto || '')), lei = fa && fa.tipo === 'direto' ? fa.chave : null, saida = [];
  for (const a of artigosCitados(textos, lei)) {
    if (saida.length >= 6 || !recortarArtigo(a.chave, a.numero)) continue;   // só artigo que existe no texto oficial
    const texto = `${nomeDaLei(a.chave)}, art. ${a.numero}`, f = fonteOficial(texto);
    if (!saida.some(x => x.texto === texto)) saida.push({ texto, url: (f && f.url) || null });
  }
  const cod = [...new Set(textos.join(' ').match(BNCC) || [])].slice(0, 4);
  if (cod.length) saida.push({ texto: `BNCC (${cod.join(', ')}): código não conferido, confira no documento oficial`, url: 'http://basenacionalcomum.mec.gov.br/' });
  return saida;
}
function fontesDaQuestao(q, contexto) {
  if (q.fonte) return [].concat(q.fonte).map(f => typeof f === 'string' ? { texto: f, url: null } : f);
  if (/^Texto:/.test(String(q.enunciado || ''))) return [{ texto: 'o texto do próprio enunciado', url: null }];
  return fontesDosTextos([q.enunciado].concat(q.alternativas || [], q.comentario || '').map(String), contexto);
}
function fontesDaAula(p, contexto) {
  const saida = [], por = f => { if (f && f.texto && !saida.some(x => x.texto === f.texto)) saida.push(f); };
  if (p.norma_local && p.norma_local !== 'geral') por({ texto: 'o texto oficial que você enviou', url: null });
  (p.dispositivos || []).forEach(d => { if (d && d.rotulo && (d.conferencia === 'planalto' || (d.fonte && d.fonte.tipo === 'enviado'))) por({ texto: String(d.rotulo), url: (d.fonte && d.fonte.url) || null }); });
  ((p.conferencia && p.conferencia.leis) || []).slice(0, 8).forEach(t => { const f = fonteOficial(t); por({ texto: String(t), url: (f && f.url) || null }); });
  if (!saida.length) fontesDosTextos([p.resumo, p.explicacao_simples].map(x => String(x || '')), contexto).forEach(por);
  return saida.slice(0, 8);
}

/**
 * Cópias das questões com o que a tela precisa dizer: conferida (o gabarito passou de verdade),
 * sem_selo (por que não), fontes e parecida. passou: q => a conferência gravada aprovou a questão?
 */
function marcarQuestoes(lista, { contexto, passou, regraErrada } = {}) {
  return marcarParecidas((lista || []).filter(q => q && q.enunciado).map(q => {
    const erros = errosDaQuestao(q), daRegra = regraErrada && falaDeCrase([q.enunciado, q.comentario].join(' '));
    const sem_selo = !passou(q) ? 'ainda não passou pela conferência' : erros.length ? `possível erro no texto: ${erros[0].motivo}` : daRegra ? 'a aula deste assunto tem uma regra a corrigir' : null;
    return Object.assign({}, q, { conferida: !sem_selo, sem_selo, fontes: fontesDaQuestao(q, contexto) });
  }));
}
// ---------- explicação do cartão: a frase da aula que trata do que ele pergunta ----------
const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const termosDe = s => new Set(norm(s).split(/[^a-z0-9]+/).filter(x => x.length > 3 || /\d/.test(x)).map(x => x.slice(0, 7)));
function preparar(resumo) {
  const erradas = new Set(errosDoTexto(resumo).map(e => e.trecho));           // frase com erro não explica nada
  return frases(resumo).filter(f => f.length > 40 && !erradas.has(f)).map(f => ({ f, t: termosDe(f) }));
}
function explicarCartao(c, prontas) {
  const alvo = termosDe(c.frente + ' ' + c.verso), v = termosDe(c.verso); let melhor = null, nota = 0;
  for (const { f, t } of prontas) {
    let n = 0, r = 0; for (const x of alvo) if (t.has(x)) n++; for (const x of v) if (t.has(x)) r++;
    const s = n / (alvo.size || 1); if (n >= 3 && r >= 1 && s > nota) { nota = s; melhor = f; }
  }
  return nota >= 0.4 ? melhor.slice(0, 600) : null;
}
/** Cartões do baralho com a frase da aula de onde vieram. Uma leitura por assunto. */
async function comExplicacao(db, cartoes) {
  const ids = [...new Set(cartoes.map(c => String(c.origem || '')).filter(o => o.startsWith('topico:')).map(o => o.slice(7)))], por = {};
  for (let i = 0; i < ids.length; i += 40) {
    const l = ids.slice(i, i + 40);
    for (const x of (await db.execute({ sql: `SELECT topico_id, json_extract(json, '$.resumo') AS resumo FROM conteudos WHERE topico_id NOT LIKE '%::%' AND (CASE WHEN instr(topico_id, ':') > 0 THEN substr(topico_id, 1, instr(topico_id, ':') - 1) ELSE topico_id END) IN (${l.map(() => '?').join(',')})`, args: l })).rows) {
      const k = String(x.topico_id).split(':')[0]; por[k] = (por[k] || []).concat(preparar(x.resumo));
    }
  }
  return cartoes.map(c => { const e = errosDoTexto(c.verso)[0]; return Object.assign({}, c, { explicacao: explicarCartao(c, por[String(c.origem || '').slice(7)] || []), revisar: e ? e.motivo : undefined }); });
}

/** O pacote como a tela deve mostrar. Não muda o gravado. */
function paraMostrar(p, contexto, passou) {
  if (!p || typeof p !== 'object') return p;
  const revisar = revisarAula(p), regraErrada = revisar.some(e => e.tipo === 'regra'), s = Object.assign({}, p, { revisar });
  if (p.resumo) s.fontes = fontesDaAula(p, contexto);
  for (const k of ['questoes', 'questoes_me']) if (Array.isArray(p[k])) s[k] = marcarQuestoes(p[k], { contexto, passou: passou || (() => !!p.conferido_em), regraErrada });
  if (Array.isArray(p.flashcards)) {
    const prontas = preparar(p.resumo);
    s.flashcards = p.flashcards.filter(Boolean).map(c => { const e = errosDoTexto(c.verso)[0]; return Object.assign({}, c, { explicacao: explicarCartao(c, prontas) }, e ? { revisar: e.motivo } : {}); });
  }
  return s;
}

module.exports = { comExplicacao, errosDoTexto, revisarAula, errosDaQuestao, fontesDaQuestao, marcarQuestoes, paraMostrar };
