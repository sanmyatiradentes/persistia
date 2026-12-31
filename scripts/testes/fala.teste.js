// node scripts/testes/fala.teste.js: texto preparado para a voz
const assert = require('assert');
require('./_apoio');
const { paraFala, faltaAcento, aplicarAcentos, letraEmPartes, pedidoDeMusica } = require('../../api/_fala');
let n = 0; const ok = (a, b) => { assert.strictEqual(a, b); n++; };
ok(paraFala('Lei nº 13.848/2019, art. 5º, § 2º'), 'Lei número 13.848 de 2019, artigo quinto, parágrafo segundo');
ok(paraFala('o art. 5º, LXIII, da CF/88'), 'o artigo quinto, inciso 63, da Constituição Federal de 1988');
ok(paraFala('art. 37, caput, e § único'), 'artigo 37, caput, e parágrafo único');
ok(paraFala('Decreto-Lei nº 3.689/1941'), 'Decreto-Lei número 3.689 de 1941');
ok(paraFala('Lei 8.112/90, inciso IV'), 'Lei 8.112 de 1990, inciso 4');
ok(paraFala('§§ 1º e 2º; 1ª turma'), 'parágrafos primeiro e segundo; primeira turma');
ok(paraFala('art. 5º c/c art. 12'), 'artigo quinto combinado com artigo 12');
// o que não é lei fica como está
for (const t of ['1/2 da pizza e 24 h por dia', 'Vitamina C, caput I love', 'ANA: Vamos lá, Leo?\nLEO: Vamos!', 'a nota 9,5 e o dia 12/10/2026', 'no artigo de opinião, a banca']) ok(paraFala(t), t);
const sem = 'Ola, pessoal. O ceu e verde e a questao esta errada por extrapolacao. '.repeat(4);
ok(faltaAcento(sem), true); ok(faltaAcento('Olá. O céu é verde e a questão está errada por extrapolação. '.repeat(4)), false); ok(faltaAcento('curto'), false);
ok(aplicarAcentos('ANA: o ceu e verde', 'ANA: o céu é verde'), 'ANA: o céu é verde');
ok(aplicarAcentos('o ceu e verde', 'o céu é muito verde'), null);          // palavra a mais: recusa
ok(aplicarAcentos('o ceu e verde', 'o mar é verde'), null);                // palavra trocada: recusa
const l = letraEmPartes('verso um\nRefrão:\ncanta junto\nRefrao: de novo\nEstrofe 2:\nmais um');
ok(l, '[Verse 1]\nverso um\n\n[Chorus]\ncanta junto\n\n[Chorus]\nde novo\n\n[Verse 2]\nmais um');
ok(/completa de rock brasileiro, animada/.test(pedidoDeMusica({ estilo: 'Forró no estilo Fulano', letra: 'a' })) && !/Fulano/.test(pedidoDeMusica({ estilo: 'Forró no estilo Fulano', letra: 'a' })), true);
console.log(n + ' verificações certas');
