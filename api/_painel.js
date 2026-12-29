// Contas do Painel da gestora que não dependem do banco (27/12/2026).
const { chaveDoAssunto, igualar } = require('./_semelhanca');

// Cada etapa só conta quem passou por todas as anteriores: o número nunca sobe no meio do
// caminho (antes: "Receberam 10" e, logo abaixo, "Usaram 12", com gente que não enviou edital).
const CAMINHO = [
  ['Criaram conta', () => true],
  ['Enviaram um edital', a => !!a.edital],
  ['Receberam o cronograma', a => (a.sessoes_sempre || a.sessoes) > 0],
  ['Usaram o app', a => a.eventos > 0],
  ['Concluíram pelo menos 1 assunto', a => (a.concluidas_sempre || a.concluidas) > 0],
  ['Concluíram 3 ou mais assuntos', a => (a.concluidas_sempre || a.concluidas) >= 3]
];
// O que acontece em qualquer ordem: não é etapa, cada linha é sobre todas as contas.
const SINAIS = [
  ['Usaram o app, com ou sem edital', a => a.eventos > 0],
  ['Voltaram em outro dia (2+ dias de uso)', a => a.dias_ativos >= 2],
  ['Fizeram uma revisão do dia', a => a.revisoes > 0],
  ['Viram a tela de preço', a => a.viu_preco > 0],
  ['Clicaram para pagar', a => a.clicou_pagar > 0],
  ['São assinantes hoje', a => a.situacao === 'assinante']
];
function funil(base) {
  const pct = n => base.length ? Math.round((n / base.length) * 100) : 0;
  let restam = base;
  const caminho = CAMINHO.map(([rot, fez]) => { restam = restam.filter(fez); return { rot, n: restam.length, pct: pct(restam.length) }; });
  const sinais = SINAIS.map(([rot, fez]) => { const n = base.filter(fez).length; return { rot, n, pct: pct(n) }; });
  return { cadastraram: base.length, caminho, sinais };
}

/**
 * A aula de um assunto é copiada para o mesmo assunto de outro edital, com os avisos e as
 * correções dela, e aparecia uma vez por cópia. Um item por assunto; cada trecho uma vez, com
 * "em": onde ele está ({chave, i}), para o botão valer em todas as cópias.
 */
function umaPorAssunto(linhas, campo) {
  const grupos = new Map();
  for (const l of linhas) {
    const k = chaveDoAssunto(l.disciplina, l.topico) || l.chave;
    if (!grupos.has(k)) grupos.set(k, Object.assign({}, l, { chaves: [], [campo]: [] }));
    const g = grupos.get(k);
    g.chaves.push(l.chave);
    (l[campo] || []).forEach((x, i) => {
      const t = campo === 'alertas' ? igualar(x.trecho) : [x.resultado, igualar(x.antes), igualar(x.depois)].join('|');
      const ja = g[campo].find(y => y._t === t);
      if (ja) ja.em.push({ chave: l.chave, i }); else g[campo].push(Object.assign({}, x, { _t: t, em: [{ chave: l.chave, i }] }));
    });
  }
  const saida = [...grupos.values()];
  for (const g of saida) for (const x of g[campo]) delete x._t;
  return saida;
}
/** A mesma questão denunciada em mais de uma cópia: um item, com as denúncias somadas. Enunciado curto ("Assinale a correta") serve a questões diferentes e não junta. */
function umaPorQuestao(linhas) {
  const grupos = new Map();
  for (const q of linhas) {
    const e = igualar(q.enunciado), k = e.length >= 60 ? e : q.chave, g = grupos.get(k);
    if (!g) grupos.set(k, Object.assign({}, q, { chaves: [q.chave], vezes: Number(q.vezes) || 1 }));
    else { g.chaves.push(q.chave); g.vezes += Number(q.vezes) || 1; g.motivo = g.motivo || q.motivo; }
  }
  return [...grupos.values()];
}

module.exports = { funil, umaPorAssunto, umaPorQuestao };
