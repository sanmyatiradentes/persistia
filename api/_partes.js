// O que distingue duas linhas do plano com o mesmo nome (29/12/2026): o título próprio de cada
// parte do assunto dividido e, quando o edital traz o mesmo nome em disciplinas diferentes, o aviso
// para a tela dizer a disciplina. Nada é inventado nem pedido à IA: o título sai da aula já escrita.
// Sem aula escrita, ou se ela não tem título próprio, fica só "parte 2 de 3".
const { norma, semNumero, cortar } = require('./_semelhanca');

const limpo = t => cortar(String(t || '').replace(/[*#`_]+/g, '').replace(/^\s*(?:parte|bloco|sess[ãa]o)\s+\d+(?:\s*(?:de|\/)\s*\d+)?\s*[:.)–—-]*\s*/i, '')
  .replace(/[\s(–—:,-]*\bparte\s+\d+(?:\s*(?:de|\/)\s*\d+)?\)?\s*$/i, '').replace(/[\s.:;]+$/, ''), 80);
// do melhor para o mais simples: o subtítulo, o primeiro título de seção do texto, o centro do mapa e os primeiros ramos dele
function candidatos(p) {
  const secao = String(p.resumo || '').slice(0, 600).match(/^\s*(?:#{1,4}\s+(.+)|\*\*([^*\n]{3,80})\*\*:?\s*)$/m) || [], mapa = p.mapa || {};
  return [p.subtitulo, secao[1] || secao[2], mapa.centro, (mapa.ramos || []).map(r => r && r.titulo).filter(Boolean).slice(0, 2).join(' e ')].map(limpo);
}
/** aulas: uma por parte, na ordem (null: ainda não escrita). Título igual ao do assunto ou ao de outra parte não serve. */
function titulosDasPartes(assunto, aulas) {
  const usados = new Set(['', norma(semNumero(assunto))]);
  return aulas.map(p => {
    const t = p ? candidatos(p).find(x => !usados.has(norma(x))) : null;
    if (!t) return null;
    usados.add(norma(t)); return t;
  });
}

const chaveDaParte = (id, k, n) => id + ':' + k + '/' + n;
/** Só o que serve de título, das aulas pedidas: {chave: {subtitulo, resumo (o começo), mapa}}. */
async function aulasLeves(db, chaves) {
  const ks = [...new Set(chaves)].flatMap(k => [k, k + '::texto']), lotes = [], achadas = {};
  for (let i = 0; i < ks.length; i += 80) lotes.push(ks.slice(i, i + 80));
  const campo = (c, n) => `json_extract(json, '$.${c}') AS ${n}`;
  for (const r of await Promise.all(lotes.map(l => db.execute({
    sql: `SELECT topico_id, ${campo('subtitulo', 'subtitulo')}, substr(json_extract(json, '$.resumo'), 1, 600) AS resumo, ${campo('mapa.centro', 'centro')},
                 ${campo('mapa.ramos[0].titulo', 'r1')}, ${campo('mapa.ramos[1].titulo', 'r2')}
          FROM conteudos WHERE topico_id IN (${l.map(() => '?').join(',')}) AND json_valid(json)`, args: l })))) {
    for (const x of r.rows) {
      const k = String(x.topico_id).replace('::texto', '');
      if (!achadas[k] || k === x.topico_id) achadas[k] = { subtitulo: x.subtitulo, resumo: x.resumo, mapa: { centro: x.centro, ramos: [{ titulo: x.r1 }, { titulo: x.r2 }] } };
    }
  }
  return achadas;
}
const partesDe = (id, n) => Array.from({ length: n }, (_, i) => chaveDaParte(id, i + 1, n));

/** Põe em cada linha {topico_id, topico, parte, partes} o subtitulo da parte e homonimo (mesmo nome, outro assunto). */
async function distinguir(db, linhas) {
  const grupos = {}, nomes = {};
  for (const r of linhas) {
    const n = Number(r.partes) || 1, nome = norma(semNumero(r.topico));
    if (n > 1) grupos[r.topico_id + '/' + n] = { id: r.topico_id, n, topico: r.topico };
    if (nome) (nomes[nome] = nomes[nome] || new Set()).add(r.topico_id);
  }
  const lista = Object.values(grupos);
  if (lista.length) {
    // sem os títulos a tela ainda diz "parte 2 de 3": a falha aqui não derruba o plano
    const aulas = await aulasLeves(db, lista.flatMap(g => partesDe(g.id, g.n))).catch(e => { console.error('[partes]', String(e).slice(0, 200)); return {}; });
    for (const g of lista) g.titulos = titulosDasPartes(g.topico, partesDe(g.id, g.n).map(k => aulas[k]));
  }
  for (const r of linhas) {
    const g = grupos[r.topico_id + '/' + (Number(r.partes) || 1)];
    r.subtitulo = (g && g.titulos[(Number(r.parte) || 1) - 1]) || undefined;
    r.homonimo = (nomes[norma(semNumero(r.topico))] || new Set()).size > 1 || undefined;
  }
  return linhas;
}

module.exports = { titulosDasPartes, aulasLeves, partesDe, distinguir };
