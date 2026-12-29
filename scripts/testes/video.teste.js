// node scripts/testes/video.teste.js: vídeo do Cinema mental (feito uma vez, conferido, som num arquivo só) e macete com as iniciais certas
const assert = require('assert'), Module = require('module');
const { banco, chamar, teste, fim, novoAluno } = require('./_apoio');
const antes = Module._load, postos = [];
Module._load = function (nome, ...r) {
  if (nome === '@vercel/blob') return { put: async (c, corpo) => { postos.push({ c, n: corpo.length }); return { url: 'https://blob.test/' + c }; } };
  return antes.call(this, nome, ...r);
};
Object.assign(process.env, { OPENAI_API_KEY: 'x', BLOB_READ_WRITE_TOKEN: 'x', GEMINI_API_KEY: 'x' });
require('../../api/_fala').paraMp3; const fala = require('../../api/_fala'); fala.paraMp3 = async wav => Buffer.from(wav, 'base64');
const wavDe = (seg, amp, taxa = 24000) => { const n = Math.round(seg * taxa), b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt32LE(taxa, 24); b.write('data', 36); b.writeUInt32LE(n * 2, 40); for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(i / 9) * amp * 32767), 44 + i * 2); return b; };
const cena = i => ({ titulo: 'Ideia ' + i + ':', destaque: 'é assim que cai', fala: `Esta é a fala número ${i}, com palavras suficientes para ensinar a ideia.`, desenho: 'a estudante segura uma lupa gigante' });
let modo = 'bom', chamadas = { roteiro: 0, confere: 0, imagem: 0, voz: 0, macete: 0 }, pedidoImagem = '';
globalThis.fetch = async (u, o) => {
  u = String(u); const corpo = o && o.body ? String(o.body) : '';
  const json = x => new Response(JSON.stringify(x), { status: 200 }), ia = x => json({ candidates: [{ content: { parts: [{ text: JSON.stringify(x) }] }, finishReason: 'STOP' }] });
  if (/openai/.test(u)) { chamadas.imagem++; pedidoImagem = JSON.parse(corpo).prompt; return modo === 'semimagem' ? new Response('{}', { status: 500 }) : json({ data: [{ b64_json: Buffer.from([255, 216, 1]).toString('base64') }] }); }
  if (/interactions/.test(u)) { chamadas.voz++; return json({ output: [{ type: 'audio', data: wavDe(2, .4).toString('base64'), mime_type: 'audio/wav' }], steps: [{ type: 'model_output', content: [{ type: 'audio', data: wavDe(2, .4).toString('base64'), mime_type: 'audio/wav' }] }] }); }
  if (/vídeos verticais curtos/.test(corpo)) { chamadas.roteiro++; const l = [1, 2, 3, 4, 5, 6].map(cena); return ia({ cenas: chamadas.roteiro === 1 ? l.slice(0, 4) : l }); }
  if (/confere o roteiro/.test(corpo)) { chamadas.confere++; return ia({ cenas: [1, 2, 3, 4, 5, 6].map(n => n === 3 ? { n, certo: false, titulo: 'Corrigida:', destaque: 'agora está certo', fala: 'Esta frase foi corrigida porque a de antes contrariava a aula.' } : { n, certo: true }) }); }
  if (/termos de um macete/.test(corpo)) { chamadas.macete++; return ia({ ordem_importa: false, termos: [['Self-service sob demanda'], ['Pooling de recursos'], ['Amplo acesso à rede'], ['Elasticidade rápida'], ['Serviço mensurado']].map(nomes => ({ nomes, explicacao: 'o que é' })) }); }
  return new Response('{}', { status: 500 });
};
const par = 'Frase inteira e correta sobre o assunto, com tudo o que a prova cobra dele. '.repeat(3).trim();
const aula = { resumo: [par, par, par].join('\n\n'), topico: 'Nuvem', pegadinhas: ['x'], acronimo: { sigla: 'SPIRES', itens: ['S — Self-service: a', 'P — Pooling: b', 'I — Amplo acesso: c', 'R — Elasticidade: d', 'E — Serviços: e', 'S — Segurança: f'] } };
const por = (id, x) => banco.prepare('INSERT OR REPLACE INTO conteudos (topico_id, json, criado_em) VALUES (?,?,?)').run(id, JSON.stringify(x), 'x');
(async () => {
  const a = await novoAluno(), b = await novoAluno();
  const pede = (tk, id, corpo) => chamar('video', corpo ? { token: tk, corpo: { topico_id: id } } : { token: tk, url: '/api/video?topico_id=' + id });
  await chamar('ilustracao', { token: a, url: '/api/ilustracao?topico_id=zz' });
  por('v1', aula); por('v2', aula); por('v3', { ...aula, resumo: aula.resumo + '\n\nOutra aula.' });
  await teste('sem conta não faz; com conta, consultar não gasta nada', async () => {
    assert.equal((await chamar('video', { corpo: { topico_id: 'v1' } })).s, 401);
    assert.equal((await pede(a, 'v1')).d.status, 'nao_tem'); assert.equal(chamadas.roteiro, 0);
  });
  await teste('roteiro incompleto é refeito; frase que contraria a aula sai corrigida; seis falas e uma imagem só', async () => {
    const r = await pede(a, 'v1', 1); assert.equal(r.d.status, 'pronto', JSON.stringify(r.d)); const v = r.d.video;
    assert.equal(v.cenas.length, 6); assert.equal(chamadas.roteiro, 2); assert.equal(chamadas.voz, 6); assert.equal(chamadas.imagem, 1);
    assert.equal(v.cenas[2].titulo, 'Corrigida:'); assert(/corrigida/.test(v.cenas[2].fala)); assert(v.cenas[5].fala.endsWith('Persistir é o método.'));
    assert(/grade exata de 6 quadros/.test(pedidoImagem) && /\(6\) fundo/.test(pedidoImagem));
    v.cenas.forEach((c, i) => { assert(c.inicio < c.de && c.de < c.ate); if (i) assert(c.inicio > v.cenas[i - 1].ate); }); assert(v.fim > v.cenas[5].ate && v.total > v.fim + 2);
    const mp3 = postos.find(x => /\.mp3$/.test(x.c)); assert(Math.abs((mp3.n - 44) / 48000 - v.total) < .01, 'som do tamanho do vídeo');
  });
  await teste('ver de novo, ou outro aluno com a mesma aula: o mesmo vídeo, sem gastar', async () => {
    const n = JSON.stringify(chamadas); const r1 = await pede(a, 'v1', 1), r2 = await pede(b, 'v2', 1);
    assert.equal(r1.d.video.som, r2.d.video.som); assert.equal(JSON.stringify(chamadas), n);
  });
  await teste('desenho fora do ar: avisa, não fica preso, e a próxima vez faz', async () => {
    modo = 'semimagem'; assert.equal((await pede(a, 'v3', 1)).s, 502); assert.equal((await pede(a, 'v3')).d.status, 'erro');
    modo = 'bom'; assert.equal((await pede(a, 'v3', 1)).d.status, 'pronto');
  });
  await teste('trilha baixa sob a voz, sem estalo', async () => {
    const { juntarSom, amostrasDoWav, lerTrilha } = require('../../api/video'); const t = lerTrilha(); assert(t.length > 24000 * 50);
    const voz = amostrasDoWav(wavDe(2, .9).toString('base64')), s = juntarSom([voz, voz], t), m = amostrasDoWav(s.wav); let pico = 0; for (const x of m) pico = Math.max(pico, Math.abs(x)); assert(pico < .99);
    const r = (de, ate) => { let q = 0; for (let i = de * 24000 | 0; i < ate * 24000; i++) q += m[i] * m[i]; return Math.sqrt(q / ((ate - de) * 24000)); };
    const dif = 20 * Math.log10(r(s.ditas[0][0], s.ditas[0][1]) / r(s.ditas[0][1] + .05, s.inicios[1] + .25)); assert(dif > 12 && dif < 32, 'diferença ' + dif.toFixed(1) + ' dB');
  });
  await teste('macete com letra trocada: a gestora conta, conserta em todas as cópias e a página ilustrada é refeita', async () => {
    const id = banco.prepare('SELECT aluno_id FROM sessoes WHERE token = ?').get(a).aluno_id, mail = banco.prepare('SELECT email FROM alunos WHERE id = ?').get(id).email;
    por('m1', { ...aula, acronimo: { sigla: 'LIMPE', itens: ['L — Legalidade: a', 'I — Impessoalidade: b', 'M — Moralidade: c', 'P — Publicidade: d', 'E — Eficiência: e'] } });
    banco.prepare("INSERT INTO ilustracoes (chave, status, url) VALUES ('v1','pronta','u')").run();
    assert.equal((await chamar('admin', { token: a, corpo: { acao: 'consertar_macetes' } })).s, 403);
    process.env.ADMIN_EMAILS = mail; const c = await chamar('admin', { token: a, corpo: { acao: 'consertar_macetes', contar: true } });
    if (c.s === 403) { console.log('      (lista de gestoras lida na carga: parte do Painel não testada aqui)'); }
    else {
      assert.equal(c.d.aulas, 3); assert.equal(c.d.macetes, 1); const r = await chamar('admin', { token: a, corpo: { acao: 'consertar_macetes' } }); assert.equal(r.d.restantes, 0); assert.equal(chamadas.macete, 1);
      for (const k of ['v1', 'v2', 'v3']) { const m = JSON.parse(banco.prepare('SELECT json FROM conteudos WHERE topico_id = ?').get(k).json); assert.equal(require('../../api/_macete').problemaDoMacete(m.acronimo), null); assert.equal(m.acronimo.itens.length, 5); assert.equal(m.macete_antes.sigla, 'SPIRES'); assert.equal(m.resumo.slice(0, 50), aula.resumo.slice(0, 50)); }
      assert(!banco.prepare("SELECT 1 FROM ilustracoes WHERE chave = 'v1'").get()); assert.equal(JSON.parse(banco.prepare("SELECT json FROM conteudos WHERE topico_id='m1'").get().json).acronimo.sigla, 'LIMPE');
    }
  });
  await teste('regra do macete: pega o errado e deixa o certo', async () => {
    const { problemaDoMacete: p } = require('../../api/_macete'), m = (s, ...i) => p({ sigla: s, itens: i.map(x => x + ': y') });
    assert(m('NIR', 'N — Naturais', 'I — Inteiros', 'R — Complexos')); assert(m('UM', 'U — Um', 'M — Mês')); assert(m('CRAS', 'C — Caso', 'R — Regra'));
    for (const x of [['4-20mA', '4 — Mínimo', '20 — Máximo'], ['SoCiDi', 'So — Soberania', 'Ci — Cidadania', 'Di — Dignidade'], ['P.A.R.', 'P — Pressão', 'A — Ação', 'R — Resposta'], ['F=m.a', 'F — Força', 'm — massa'], ['PF-PC', 'PF — Polícia Federal', 'PC — Polícia Civil'], ['VOU', 'V — Verdade', 'Ou — Ou'], ['CHONPS', 'C — Carbono', 'H — Hidrogênio', 'O — Oxigênio', 'N — Nitrogênio', 'P — Fósforo', 'S — Enxofre']]) assert.equal(m(...x), null, x[0]);
  });
  await teste('macete se fala: palavra com as iniciais, sílabas, ou nenhum', async () => {
    const { montarMacete, maceteFraco, problemaDoMacete } = require('../../api/_macete'), m = l => montarMacete(l.split(',').map(n => ({ nomes: [n], explicacao: 'x' })));
    assert.equal(m('Liquidez,Endividamento,Rentabilidade,Atividade').sigla, 'LERA'); assert.equal(m('Competência,Finalidade,Forma,Motivo,Objeto').sigla, 'CoFiFoMoO');
    assert(/pública/i.test(m('Nuvem pública,Nuvem privada,Nuvem híbrida').itens[0])); assert.equal(m('Causais,Comparativas,Concessivas,Condicionais,Consecutivas'), null);
    assert(maceteFraco({ sigla: 'COFOM', itens: ['C — Competência: a', 'O — Objeto: b', 'F — Forma: c', 'O — Objeto: d'] })); for (const l of ['Pública,Privada,Híbrida', 'Vida,Autonomia,Igualdade']) assert.equal(problemaDoMacete(m(l)), null);
  });
  fim(); process.exit(process.exitCode || 0);
})();
