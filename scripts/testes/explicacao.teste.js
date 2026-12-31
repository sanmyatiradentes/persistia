// Falar: a nota cai quando a explicação contraria a aula.
const assert = require('assert');
const { teste, fim } = require('./_apoio');
const { avaliar } = require('../../api/explicacao');
const P = ['A inferência decorre do texto', 'Extrapolar é usar o que não está no texto', 'O pressuposto vem de uma palavra da frase'];
const fala = 'A inferência sai do texto, extrapolar é trazer coisa de fora, e o pressuposto vem de uma palavra da frase';
const pt = (...l) => l.map((x, n) => ({ n, veredito: x, prova: x === 'faltou' ? '' : ['inferência sai do texto', 'extrapolar é trazer coisa de fora', 'pressuposto vem de uma palavra'][n] }));
const e = { trecho: 'a', correcao: 'b' };
(async () => {
  await teste('tudo certo é 100; faltou um ponto é 80', () => {
    assert.equal(avaliar({ pontos: pt('certo', 'certo', 'certo'), erros: [], resposta: 'certa' }, P, fala).nota, 100);
    const r = avaliar({ pontos: pt('certo', 'certo', 'faltou'), erros: [], resposta: 'certa' }, P, fala); assert.equal(r.nota, 80); assert.deepEqual(r.faltaram, [P[2]]);
  });
  await teste('explicação errada fica em 25 ou menos, mesmo que a IA marque pontos', () => {
    assert(avaliar({ pontos: pt('errado', 'errado', 'faltou'), erros: [e], resposta: 'errada' }, P, fala).nota <= 25);
    assert(avaliar({ pontos: pt('certo', 'certo', 'faltou'), erros: [e], resposta: 'errada' }, P, fala).nota <= 25);
  });
  await teste('misturada fica abaixo de "muito bom"; ponto errado não conta como explicado', () => {
    const r = avaliar({ pontos: pt('certo', 'errado', 'certo'), erros: [e], resposta: 'misturada' }, P, fala); assert.equal(r.nota, 65); assert(r.faltaram.includes(P[1]));
    assert.equal(avaliar({ pontos: pt('certo', 'certo', 'faltou'), erros: [], resposta: 'misturada' }, P, fala).nota, 80);
  });
  await teste('"certo" sem as palavras do aluno não vale', () => assert.equal(avaliar({ pontos: [{ n: 0, veredito: 'certo', prova: 'legalidade administrativa federal' }], erros: [], resposta: 'certa' }, P, fala).cobertos.length, 0));
  fim();
})();
