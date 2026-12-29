// Revisão de grafia do que aparece em destaque na aula: mapa, macete, cenas e pegadinhas (28/12/2026).
// A IA que escreve às vezes solta uma palavra que não existe ou não cabe ("Dissipação expõe ideias",
// "Rição luso-espanhola"). Outra IA aponta, e o código só aceita troca pequena, de trecho que existe.
const { chamarGemini } = require('./_lib');
const CAMPOS = ['subtitulo', 'mapa', 'acronimo', 'cenas', 'pegadinhas'];
const MODELO = process.env.GEMINI_REVISOR_MODEL || 'gemini-3.6-flash';

function textosDe(p) {
  const l = [], anda = (v, k) => { if (typeof v === 'string') { if (!['arquetipo', 'sigla'].includes(k) && v.length > 3) l.push(v); } else if (v && typeof v === 'object') for (const [c, x] of Object.entries(v)) anda(x, c); };
  for (const c of CAMPOS) if (p && p[c]) anda(p[c], c);
  return l;
}
// troca dentro dos campos de destaque; não toca no resto da aula. Devolve quantas trocas fez.
function trocarGrafia(p, trocas, campos) {
  let n = 0;
  const muda = v => {
    if (typeof v === 'string') { for (const t of trocas) if (v.includes(t.de)) { v = v.split(t.de).join(t.para); n++; } return v; }
    if (Array.isArray(v)) return v.map(muda);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, muda(x)]));
    return v;
  };
  for (const c of campos || CAMPOS) if (p[c]) p[c] = muda(p[c]);
  return n;
}
const conta = t => t.trim().split(/\s+/).length;
function aceitas(erros, textos) {
  const vistas = new Set();
  return (erros || []).map(e => ({ de: String(e.trecho || '').trim(), para: String(e.correto || '').trim(), motivo: String(e.motivo || '').slice(0, 120) }))
    .filter(t => t.de.length >= 5 && t.para && t.de !== t.para && conta(t.de) <= 7 && Math.abs(conta(t.de) - conta(t.para)) <= 1 &&
      textos.some(x => x.includes(t.de)) && !vistas.has(t.de) && vistas.add(t.de));
}
const SCHEMA = { type: 'object', properties: { erros: { type: 'array', items: { type: 'object', properties: { trecho: { type: 'string' }, correto: { type: 'string' }, motivo: { type: 'string' } }, required: ['trecho', 'correto', 'motivo'] } } }, required: ['erros'] };
const SIS = `Você é revisor de texto de material para concurso público no Brasil. Recebe frases curtas de uma aula.
Aponte SOMENTE erro evidente:
- palavra que não existe ou com letra ou acento errado ("Rição" por "Reação");
- palavra trocada por outra parecida que não faz sentido ali ("Dissipação expõe ideias" por "Dissertação expõe ideias");
- concordância claramente errada.
NÃO aponte: estilo, frase telegráfica sem artigo ou sem verbo, falta de ponto final, maiúsculas, nomes próprios, siglas, latim, inglês técnico, conteúdo discutível. Não reescreva e não melhore.
"trecho": copie exatamente de 2 a 5 palavras seguidas que contêm o erro. "correto": as mesmas palavras, com a menor mudança possível. Sem erro, lista vazia.`;
async function revisarGrafia(p, { topico, disciplina } = {}, op) {
  const textos = textosDe(p);
  if (!textos.length) return [];
  const r = await chamarGemini(SIS, `Disciplina: ${disciplina || p.disciplina || ''}\nAssunto: ${topico || p.topico || ''}\n\nFRASES\n${textos.join('\n')}`, SCHEMA, MODELO, op || { timeoutMs: 25000, orcamentoMs: 30000 });
  return aceitas(JSON.parse(r).erros, textos);
}
module.exports = { textosDe, trocarGrafia, aceitas, revisarGrafia };
