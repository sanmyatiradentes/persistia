// node scripts/testes/reuso.teste.js: a mesma aula e a mesma página ilustrada servem a mais de um aluno
const assert = require('assert'), Module = require('module');
const { banco, chamar, teste, fim, novoAluno } = require('./_apoio');
const antes = Module._load;
Module._load = function (nome, ...r) { return nome === '@vercel/blob' ? { put: async c => ({ url: 'https://blob.test/' + c }) } : antes.call(this, nome, ...r); };
process.env.OPENAI_API_KEY = 'x'; process.env.BLOB_READ_WRITE_TOKEN = 'x';
let desenhos = [], textos = 0, revisoes = 0, borrada = 0, copia = '{"linhas":[]}'; process.env.ILUSTRACAO_ESPERA_MS = '4000';
globalThis.fetch = async (u, o) => {
  if (/openai/.test(String(u))) { desenhos.push(JSON.parse(o.body)); return new Response(JSON.stringify({ data: [{ b64_json: Buffer.from([255, 216, 1]).toString('base64') }] })); }
  if (/caractere por caractere/.test(String(o && o.body))) return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: copia }] }, finishReason: 'STOP' }] }));
  if (/revisor de provas/.test(String(o && o.body))) { revisoes++; return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ erros: borrada-- > 0 ? [{ na_imagem: 'fronece', certo: 'fornece' }] : [] }) }] }, finishReason: 'STOP' }] })); }
  textos++; return new Response('{}', { status: 500 });
};
const par = 'Frase inteira e correta sobre o assunto, com tudo o que a prova cobra dele. '.repeat(3).trim();
const aula = { resumo: [par, par, par].join('\n\n'), conferido_em: 'x', gabarito_v: 99, questoes: [], questoes_me: [], mapa: { centro: 'c', ramos: [{ titulo: 'T', itens: ['a', 'b'] }] },
  acronimo: { sigla: 'GARANTIA', itens: [...'GARANTIA'].map(l => l + ' — Palavra' + l + ': x') }, pegadinhas: ['Confundir a regra de mandato permitindo recondução, quando a lei veda totalmente a recondução para o mesmo cargo de dirigente da agência.'] };
let k = 0;
const topico = (dono, banca, disc, nome) => {
  k++; banco.prepare('INSERT INTO editais (id, aluno_id, titulo, banca, criado_em) VALUES (?,?,?,?,?)').run('e' + k, dono, 'E' + k, banca, 'x');
  banco.prepare('INSERT INTO disciplinas (id, edital_id, nome, ordem) VALUES (?,?,?,1)').run('d' + k, 'e' + k, disc);
  banco.prepare('INSERT INTO topicos (id, disciplina_id, nome, ordem) VALUES (?,?,?,1)').run('t' + k, 'd' + k, nome); return 't' + k;
};
(async () => {
  const a = await novoAluno(), b = await novoAluno();
  const id = t => banco.prepare('SELECT aluno_id FROM sessoes WHERE token = ?').get(t).aluno_id;
  const abrir = t => chamar('conteudo', { token: b, url: '/api/conteudo?topico_id=' + t });
  await chamar('conteudo', { token: a, url: '/api/conteudo?topico_id=nada' });
  const t1 = topico(id(a), 'Cebraspe', 'Língua Portuguesa', '2.3 Emprego da crase');
  banco.prepare('INSERT INTO conteudos (topico_id, json, criado_em) VALUES (?,?,?)').run(t1, JSON.stringify(aula), 'x');
  let t2;
  await teste('mesma aula com numeração, acento ou nome da disciplina diferente: abre sem chamar a IA', async () => {
    t2 = topico(id(b), 'CEBRASPE', 'Português', 'Emprego da Crase.'); const n = textos;
    const r = await abrir(t2); assert.equal(r.s, 200); assert.equal(r.d.resumo, aula.resumo); assert.equal(textos, n);
  });
  await teste('outra banca ou outra matéria não pega a aula', async () => {
    for (const x of [['FGV', 'Português', 'Emprego da crase'], ['Cebraspe', 'Direito Penal', 'Emprego da crase'], ['Cebraspe', 'Português', 'Emprego da vírgula']])
      assert.notEqual((await abrir(topico(id(b), ...x))).d.resumo, aula.resumo);
  });
  await teste('so_pronto: entrega o que está guardado e nunca chama a IA', async () => {
    const n = textos, t = topico(id(b), 'Cebraspe', 'Português', 'Ainda não escrita');
    const pedir = x => chamar('conteudo', { token: b, url: '/api/conteudo?topico_id=' + x + '&so_pronto=1' });
    const r0 = await pedir(t); assert.equal(r0.s, 202); assert.equal(r0.d.pendente, true);
    banco.prepare('INSERT INTO conteudos (topico_id, json, criado_em) VALUES (?,?,?)').run(t + '::texto', JSON.stringify({ subtitulo: 's', resumo: aula.resumo, explicacao_simples: 'e' }), 'x');
    const r1 = await pedir(t); assert.equal(r1.s, 200); assert.equal(r1.d.parcial, true); assert.equal(r1.d.resumo, aula.resumo); assert.equal(r1.d.topico, 'Ainda não escrita');
    const r2 = await pedir(t2); assert.equal(r2.s, 200); assert(!r2.d.parcial); assert.equal(r2.d.resumo, aula.resumo);
    assert.equal(textos, n);
  });
  process.env.GEMINI_API_KEY = 'x';   // só a revisão da imagem usa a IA daqui em diante
  await teste('página ilustrada: uma vez para os dois alunos, econômica e sem texto cortado', async () => {
    const r1 = await chamar('ilustracao', { token: a, corpo: { topico_id: t1 } }); assert.equal(r1.d.status, 'pronta');
    banco.prepare('UPDATE ilustracoes SET marca = NULL').run();      // como as desenhadas antes de hoje
    banco.prepare('UPDATE topicos SET nome = ? WHERE id = ?').run('2.3 Emprego da crase', t2); banco.prepare('UPDATE disciplinas SET nome = ? WHERE id = ?').run('Língua Portuguesa', 'd2');
    const r2 = await chamar('ilustracao', { token: b, corpo: { topico_id: t2 } });
    assert.equal(r2.d.url, r1.d.url); assert.equal(desenhos.length, 1); assert.equal(desenhos[0].quality, 'low');
    assert(!desenhos[0].prompt.includes('…')); assert(desenhos[0].prompt.includes('I = PalavraI · A = PalavraA'));
    assert.equal((await chamar('ilustracao', { token: b, url: '/api/ilustracao?topico_id=' + t2 })).d.url, r1.d.url);
  });
  await teste('conteúdo diferente ganha a sua página', async () => {
    const t = topico(id(b), 'Cebraspe', 'Português', 'Outra coisa'); banco.prepare('INSERT INTO conteudos (topico_id, json, criado_em) VALUES (?,?,?)').run(t, JSON.stringify({ ...aula, mapa: { ramos: [{ titulo: 'Z', itens: ['z'] }] } }), 'x');
    await chamar('ilustracao', { token: b, corpo: { topico_id: t } }); assert.equal(desenhos.length, 2);
  });
  await teste('página com letra trocada é redesenhada; na terceira, na qualidade maior', async () => {
    const nova = async (nome, ruins) => { const t = topico(id(b), 'Cebraspe', 'Português', nome); banco.prepare('INSERT INTO conteudos (topico_id, json, criado_em) VALUES (?,?,?)').run(t, JSON.stringify({ ...aula, mapa: { ramos: [{ titulo: nome, itens: ['z'] }] } }), 'x'); desenhos = []; borrada = ruins; assert.equal((await chamar('ilustracao', { token: b, corpo: { topico_id: t } })).d.status, 'pronta'); return desenhos.map(d => d.quality).join(); };
    assert.equal(await nova('A', 0), 'low'); assert.equal(await nova('B', 1), 'low,low'); assert.equal(await nova('C', 5), 'low,low,medium');
  });
  await teste('releitura das antigas: só a gestora; certa fica, errada é refeita para todos, e nada é lido duas vezes', async () => {
    assert.equal((await chamar('ilustracao', { token: b, corpo: { listar: true } })).s, 403);
    banco.prepare("UPDATE alunos SET email = 'gestora@teste.com' WHERE id = ?").run(id(a)); process.env.ADMIN_EMAILS = 'gestora@teste.com';
    banco.prepare('UPDATE ilustracoes SET revisada_em = NULL').run();
    const guardado = globalThis.fetch; globalThis.fetch = async (u, o) => /blob\.test/.test(String(u)) ? new Response(Buffer.from([255, 216, 1])) : guardado(u, o);
    const lista = async () => (await chamar('ilustracao', { token: a, corpo: { listar: true } })).d.faltam, l = await lista();
    assert.equal(l.length, 5); borrada = 0; const x = l.find(p => p.topico_id === t1 || p.topico_id === t2);
    borrada = 1; const r = (await chamar('ilustracao', { token: a, corpo: { ...x, reler: true, refazer: true } })).d;
    assert(r.refeita); assert.deepEqual(banco.prepare('SELECT DISTINCT url FROM ilustracoes WHERE chave IN (?,?)').all(t1, t2).map(v => v.url), [r.url]);
    desenhos = []; borrada = 0; const y = (await lista())[0]; const ok = (await chamar('ilustracao', { token: a, corpo: { ...y, reler: true, refazer: true } })).d;
    assert.equal(ok.url, y.url); assert.equal(desenhos.length, 0); assert.equal((await lista()).length, 3);
  });
  await teste('leitura às cegas: pega acento e letra fora de ordem, sem implicar com palavra do desenho', async () => {
    const { letrasTrocadas } = require('../../api/ilustracao'), t = 'Defender o território francês. IaaS fornece infraestrutura no Maranhão';
    assert.deepEqual(letrasTrocadas('território francés', t), [{ na_imagem: 'francés', certo: 'francês' }]); assert.equal(letrasTrocadas('IaaS fronece', t)[0].certo, 'fornece');
    assert.equal(letrasTrocadas('Dissipação expõe ideias', 'Dissertação expõe ideias')[0].certo, 'dissertação'); assert.deepEqual(letrasTrocadas('Delegacia seccional', 'Delegacias seccionais'), []);
    assert.deepEqual(letrasTrocadas('DEFENDER O TERRITÓRIO FRANCÊS\nMAPA DO TESOURO, MARANHÃO, territórios', t), []);
  });
  await teste('aula ainda sem o mapa: espera ficar pronta, e sem ele não desenha cartões inventados', async () => {
    const t = topico(id(b), 'Cebraspe', 'Português', 'Nova'), { mapa, ...semMapa } = aula, põe = (k, v) => banco.prepare('INSERT INTO conteudos (topico_id, json, criado_em) VALUES (?,?,?)').run(k, JSON.stringify(v), 'x');
    põe(t + '::texto', semMapa); desenhos = []; const r = await chamar('ilustracao', { token: b, corpo: { topico_id: t } }); assert.equal(r.d.status, 'erro'); assert.equal(desenhos.length, 0);
    setTimeout(() => põe(t + '::apoio', { mapa: { ramos: [{ titulo: 'Chegou', itens: ['z'] }] } }), 500);
    assert.equal((await chamar('ilustracao', { token: b, corpo: { topico_id: t } })).d.status, 'pronta'); assert(desenhos[0].prompt.includes('Chegou'));
  });
  await teste('página com muito texto vai na qualidade maior', async () => {
    const t = topico(id(b), 'Cebraspe', 'Português', 'Cheia'); banco.prepare('INSERT INTO conteudos (topico_id, json, criado_em) VALUES (?,?,?)').run(t, JSON.stringify({ ...aula, mapa: { ramos: [1, 2, 3, 4, 5, 6].map(n => ({ titulo: 'Cartão ' + n, itens: ['Frase longa de quase sessenta letras para encher', 'Outra frase longa de quase sessenta letras aqui'] })) } }), 'x');
    desenhos = []; borrada = 0; await chamar('ilustracao', { token: b, corpo: { topico_id: t } }); assert.equal(desenhos.map(d => d.quality).join(), 'medium');
  });
  await teste('palavra errada na aula: só a gestora troca, e em todas as cópias', async () => {
    const corpo = { acao: 'trocar_palavra', de: 'Frase longa de quase', para: 'Frase curta de quase' }, conta = v => banco.prepare('SELECT COUNT(*) AS n FROM conteudos WHERE instr(json, ?) > 0').get(v).n;
    assert.equal((await chamar('admin', { token: b, corpo })).s, 403); assert.equal((await chamar('admin', { token: a, corpo: { ...corpo, contar: true } })).d.onde.length, 1); assert.equal(conta(corpo.de), 1);
    assert.equal((await chamar('admin', { token: a, corpo: { ...corpo, para: 'a"b' } })).s, 400); await chamar('admin', { token: a, corpo }); assert.equal(conta(corpo.de), 0); assert.equal(conta(corpo.para), 1);
  });
  await teste('grafia: só troca pequena, de trecho que existe, e só no que está em destaque', async () => {
    const { aceitas, trocarGrafia, textosDe } = require('../../api/_grafia'), p = { resumo: 'A Rição continua aqui', mapa: { centro: 'c', ramos: [{ titulo: 'Reação', itens: ['Rição luso-espanhola vitoriosa'] }] }, cenas: [{ arquetipo: 'duplo', legenda: 'Rição final' }] };
    assert(!textosDe(p).includes('duplo'));
    const l = aceitas([{ trecho: 'Rição luso-espanhola', correto: 'Reação luso-espanhola' }, { trecho: 'não existe', correto: 'x y' }, { trecho: 'Rição final', correto: 'uma frase toda reescrita e bem maior' }], textosDe(p));
    assert.equal(l.length, 1); assert.equal(trocarGrafia(p, l), 1); assert.equal(p.mapa.ramos[0].itens[0], 'Reação luso-espanhola vitoriosa'); assert.equal(p.resumo, 'A Rição continua aqui');
    assert.equal((await chamar('admin', { token: b, corpo: { acao: 'revisar_grafia' } })).s, 403);
    const k = banco.prepare("SELECT topico_id FROM conteudos WHERE json LIKE '%Cartão 1%'").get().topico_id;
    const r = await chamar('admin', { token: a, corpo: { acao: 'revisar_grafia', trocas: [{ chaves: [k], lista: [{ de: 'Cartão 1', para: 'Quadro 1' }] }] } }); assert.equal(r.d.feitas.length, 1);
    assert.equal(JSON.parse(banco.prepare('SELECT json FROM conteudos WHERE topico_id = ?').get(k).json).mapa.ramos[0].titulo, 'Quadro 1');
    const v = await chamar('admin', { token: a, corpo: { acao: 'revisar_grafia', ver: [k, 'nada'] } }); assert.equal(v.d.aulas[0].aula.mapa.ramos[0].titulo, 'Quadro 1'); assert.equal(v.d.aulas[1].aula, null);
    await chamar('admin', { token: a, corpo: { acao: 'revisar_grafia', trocas: [{ tudo: true, chaves: [k], lista: [{ de: 'Frase inteira', para: 'Frase completa' }] }] } }); assert(JSON.parse(banco.prepare('SELECT json FROM conteudos WHERE topico_id = ?').get(k).json).resumo.startsWith('Frase completa'));
  });
  await teste('página com os cartões de outra aula é percebida', async () => {
    const { cartoesDeOutraAula } = require('../../api/ilustracao'), p = '- título "Aliança Indígena"\n    • x\n- título "Reação Portuguesa"\n- título "Legado Histórico"';
    assert(cartoesDeOutraAula('Data\nFundador\nLegado histórico', p)); assert(!cartoesDeOutraAula('ALIANÇA\nINDÍGENA\nReação portuguesa', p));
  });
  fim(); process.exit(process.exitCode || 0);
})();
