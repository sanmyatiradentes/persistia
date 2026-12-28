// Artigos citados na aula → texto oficial do Planalto, para a conferência.
//
// Em 26/11/2026 a conferência (IA sem texto na mão) apontou como erro que
// "o art. 158-E do CPP não existe" — ele existe. Aviso falso na frente do aluno
// derruba a confiança. Agora, toda lei citada que está na base /leis vai junto
// com o pedido, recortada artigo por artigo, e o verificador julga por ela.
const { fonteOficial } = require('./_fontes');
const { textoOficial } = require('./_leis');

const MAX_ARTIGOS = 14;
const MAX_POR_ARTIGO = 3600;   // o 158-B do CPP (as dez etapas da cadeia de custódia) tem 2,7 mil letras e vinha cortado
const MAX_TOTAL = 18000;

// palavras que vêm antes de "art" quando é só uma remissão ("nos termos do art. 5º")
const REMISSAO = new Set(['do', 'da', 'no', 'na', 'ao', 'a', 'o', 'pelo', 'pela', 'e', 'ou', 'caput', 'deste', 'desta',
  'com', 'sem', 'conforme', 'termos', 'previsto', 'prevista', 'previstos', 'previstas', 'referido', 'referida', 'nesse', 'neste',
  'seu', 'sua', 'pelos', 'pelas', 'nos', 'nas', 'aos', 'dos', 'das', 'ate', 'que', 'em', 'de', 'segundo', 'vide', 'como']);

// "158-A" → "158 a" ; "5º" → "5" ; "1.228" → "1228"
function numeroNormalizado(n) {
  const m = String(n).replace(/\./g, '').match(/^(\d+)\s*[º°o]?\s*(?:-\s*([a-z]))?$/i);
  if (!m) return null;
  return m[1] + (m[2] ? ' ' + m[2].toLowerCase() : '');
}

// Onde começa o artigo no texto normalizado (cabeçalho, não remissão).
function inicioDoArtigo(oficial, num) {
  const alvo = ' art ' + num + ' ';
  let i = oficial.indexOf(alvo);
  while (i >= 0) {
    const antes = oficial.slice(Math.max(0, i - 30), i).trim().split(' ').pop();
    const depois = oficial.slice(i + alvo.length, i + alvo.length + 3);
    // "art 158 a" é o 158-A só se existir também o 158-B; "art 37 a administração" é o próprio 37
    const prox = /^[a-z] /.test(depois) ? String.fromCharCode(depois.charCodeAt(0) + 1) : '';
    const sufixo = !/ [a-z]$/.test(num) && prox && oficial.indexOf(' art ' + num + ' ' + prox + ' ') >= 0;
    if (!REMISSAO.has(antes) && !sufixo) return i;
    i = oficial.indexOf(alvo, i + 1);
  }
  return -1;
}

function recortarArtigo(chave, numero) {
  const oficial = textoOficial(chave);
  const num = numeroNormalizado(numero);
  if (!oficial || !num) return null;
  const i = inicioDoArtigo(oficial, num);
  if (i < 0) return null;
  // vai até o próximo cabeçalho de artigo
  const resto = oficial.slice(i + 5);
  const re = / art (\d+(?: [a-z])?) /g;
  let fim = resto.length, m;
  while ((m = re.exec(resto))) {
    if (m.index < num.length + 2) continue;
    const antes = resto.slice(Math.max(0, m.index - 30), m.index).trim().split(' ').pop();
    if (!REMISSAO.has(antes)) { fim = m.index; break; }
  }
  return resto.slice(0, Math.min(fim, MAX_POR_ARTIGO)).trim();
}

// Assunto que é um pedaço certo de uma lei: o texto oficial vai junto mesmo quando
// ninguém citou o artigo. Entrou por causa de um gabarito errado em cadeia de custódia.
const ASSUNTO_ARTIGOS = [
  [/cadeia\s+de\s+cust[óo]dia/i, 'dl3689', ['158-A', '158-B', '158-C', '158-D', '158-E', '158-F']]
];

const NOMES = { cf: 'Constituição Federal', dl2848: 'Código Penal', dl3689: 'Código de Processo Penal', dl5452: 'CLT',
  dl4657: 'LINDB', dl201: 'Decreto-Lei 201/1967', 13105: 'Código de Processo Civil', 10406: 'Código Civil', 101: 'LC 101/2000 (LRF)' };
const nomeDaLei = ch => NOMES[ch] || ('Lei ' + ch);

// "art. 158-A", "arts. 158-A a 158-F", "artigo 5º", "art. 37, II, da CF"
const CITA = /\bart(?:igo)?s?\.?\s*(\d{1,4}(?:\.\d{3})?\s*[º°o]?(?:\s*-\s*[A-Z])?)(?:\s*(?:a|até|ao)\s*(\d{1,4}\s*[º°o]?(?:\s*-\s*[A-Z])?))?(?=([^\n]{0,120}))/gi;

function* sequencia(de, ate) {
  const a = numeroNormalizado(de), b = numeroNormalizado(ate);
  if (!a || !b) return;
  const [na, la] = a.split(' '), [nb, lb] = b.split(' ');
  if (na === nb && la && lb) {             // 158-A a 158-F
    for (let c = la.charCodeAt(0); c <= lb.charCodeAt(0) && c - la.charCodeAt(0) < 10; c++) yield na + '-' + String.fromCharCode(c);
  } else if (!la && !lb && Number(nb) - Number(na) <= 8) {
    for (let k = Number(na); k <= Number(nb); k++) yield String(k);
  } else { yield de; yield ate; }
}

// Lei de cada citação: a que vem logo depois ("do CPP"), senão a do assunto.
function artigosCitados(textos, leiDoAssunto) {
  const achados = new Map();
  for (const texto of textos) {
    const s = String(texto || '');
    let m; CITA.lastIndex = 0;
    while ((m = CITA.exec(s)) && achados.size < MAX_ARTIGOS * 2) {
      // só o que vem até o fim da frase ou a próxima citação de artigo
      const cauda = (m[3] || '').split(/[.;:]\s|\bart(?:igo)?s?\.?\s*\d/i)[0];
      const f = fonteOficial(cauda.slice(0, 90));
      const chave = (f && f.tipo === 'direto' && /\b(lei|c[óo]digo|constitui|cf|cpp|cp|cpc|clt|ctn|ctb|eca|cdc|lindb|lgpd|lrf|lep|decreto)/i.test(cauda.slice(0, 90)))
        ? f.chave : leiDoAssunto;
      if (!chave) continue;
      const nums = m[2] ? [...sequencia(m[1], m[2])] : [m[1]];
      for (const n of nums) {
        const k = chave + '|' + numeroNormalizado(n);
        if (!achados.has(k)) achados.set(k, { chave, numero: String(n).replace(/\s+/g, '') });
      }
    }
  }
  return [...achados.values()];
}

// Monta o anexo <leis_oficiais> e devolve quais artigos existem na base.
function anexoDasLeis(p, contexto) {
  const assunto = String(contexto || '');
  const fa = fonteOficial(assunto);
  const leiDoAssunto = fa && fa.tipo === 'direto' ? fa.chave : null;
  const daQuestao = q => q && [q.enunciado].concat(q.alternativas || [], q.comentario || '').join('\n');
  const textos = [assunto, p.resumo, p.trecho_chave, p.explicacao_simples,
    ...(p.pegadinhas || []), ...((p.numeros || []).map(x => x && `${x.rotulo} ${x.valor}`)),
    ...((p.dispositivos || []).map(d => d && `${d.rotulo || ''} ${d.texto || ''}`)),
    ...((p.flashcards || []).map(f => f && `${f.frente} ${f.verso}`)),
    ...((p.questoes || []).map(daQuestao)), ...((p.questoes_me || []).map(daQuestao))];
  const lista = [], jaTem = new Set();
  const por = a => { const k = a.chave + '|' + numeroNormalizado(a.numero); if (!jaTem.has(k)) { jaTem.add(k); lista.push(a); } };
  const tudo = textos.filter(Boolean).join('\n');
  for (const [re, chave, nums] of ASSUNTO_ARTIGOS) if (re.test(tudo)) nums.forEach(numero => por({ chave, numero }));
  artigosCitados(textos, leiDoAssunto).forEach(por);
  const partes = [], existem = [];
  let total = 0;
  for (const a of lista) {
    if (partes.length >= MAX_ARTIGOS) break;
    const txt = recortarArtigo(a.chave, a.numero);
    if (!txt) continue;
    existem.push({ chave: a.chave, numero: a.numero, lei: nomeDaLei(a.chave) });
    if (total + txt.length > MAX_TOTAL) continue;
    total += txt.length;
    partes.push(`--- ${nomeDaLei(a.chave)}, art. ${a.numero} (texto oficial vigente):\n${txt}`);
  }
  if (!partes.length) return { anexo: '', existem };
  return {
    anexo: '<leis_oficiais>\nTexto oficial do Planalto, vigente, sem pontuação nem acentos (foi normalizado para comparação). ' +
      'Os números de parágrafo e inciso aparecem soltos no texto.\n' + partes.join('\n\n') + '\n</leis_oficiais>\n\n',
    existem
  };
}

// Aviso que diz "o art. X não existe" quando X está na base é falso: sai.
function avisoFalsoDeExistencia(motivo, existem) {
  const t = String(motivo || '');
  if (!/n[ãa]o\s+existe|inexistente|n[ãa]o\s+h[áa]\s+(?:o\s+)?art/i.test(t)) return false;
  let m; CITA.lastIndex = 0;
  while ((m = CITA.exec(t))) {
    const n = numeroNormalizado(m[1]);
    if (existem.some(e => numeroNormalizado(e.numero) === n)) return true;
  }
  return false;
}

module.exports = { nomeDaLei, anexoDasLeis, recortarArtigo, artigosCitados, avisoFalsoDeExistencia, numeroNormalizado };
