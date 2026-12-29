// Análise real de edital, feita EM ETAPAS.
//
// Por que em etapas: a função no servidor tem 60 segundos. A versão antiga
// encadeava de 4 a 8 chamadas de IA dentro de UMA requisição — num edital
// grande (Transpetro, Cesgranrio, PF) ela estourava o tempo, a Vercel devolvia
// 504, o aplicativo tentava de novo do zero e o candidato ficava preso na tela
// "Separando disciplinas e tópicos…" para sempre. Agora cada requisição faz UMA
// chamada de IA e devolve o pedaço pronto; quem conduz a sequência é o
// aplicativo, que mostra o progresso real e só repete o passo que falhou.
//
// POST {etapa:'cargos',      documentos|texto|pdf_base64|paginas}
//        → {cargos:[...]} (ou {precisa_cargo:true, cargos:[...]})
// POST {etapa:'disciplinas', ..., cargo}          → {titulo, data_prova, disciplinas:[nomes]}
// POST {etapa:'topicos',     ..., cargo, lote:[]} → {disciplinas:[{nome, topicos:[{nome,horas}]}]}
// POST {etapa:'salvar',      titulo, cargo, data_prova, banca, disciplinas:[...]} → grava no Turso
//
// Sem "etapa" o caminho antigo continua valendo (páginas abertas antes da
// atualização, e editais pequenos, seguem funcionando).
const { getDb, ensureSchema, agora, id, alunoDoToken, cors, chamarGeminiPartes, acessoDoAluno, falhaIA, marcarEditalAtivo, definirDataProva, dataValida } = require('./_lib');
const { norma, mesmoEdital, conjunto, idDoEdital, editaisComTopicos, assuntosRepetidos } = require('./_repetidos');
const { tituloDoEdital, cortar } = require('./_semelhanca');
const { pdfsDoCatalogo } = require('./_catalogo');
const { SCHEMA_FORMATO, REGRA_FORMATO, normalizarFormato } = require('./_formato');

const REGRA_RETIFICACAO = `
O material pode vir em MAIS DE UM DOCUMENTO, separados por linhas "===== DOCUMENTO n =====".
Quando houver retificação, aditamento ou errata, ela ALTERA o edital original: onde os dois
se contradisserem, vale SEMPRE o documento de retificação mais recente. Itens que a retificação
não mencionar continuam valendo como no original. Nunca some os dois: consolide.`;

const SYS_CARGOS = `Você analisa editais de concurso público brasileiros (ou programas de vestibular/ENEM).
Responda APENAS com o que está no documento:
- titulo: nome curto do órgão/concurso (ex.: "Polícia Civil do Amazonas — 2026").
- data_prova: data da prova objetiva no formato AAAA-MM-DD, ou null se não constar.
- banca: nome da banca organizadora (ex.: "Cebraspe", "FGV", "Vunesp", "Instituto AOCP"), ou null se o documento não disser.
- cargos: lista dos cargos (ou áreas/ênfases/especialidades) para os quais o edital traz conteúdo programático.
  Use o nome exato do edital (ex.: "Ênfase 2: Ambiental"). Se o edital for de um cargo único, retorne uma lista com um item.
Não invente cargos.` + REGRA_FORMATO + REGRA_RETIFICACAO;

const SCHEMA_CARGOS = {
  type: 'object',
  properties: {
    titulo: { type: 'string' },
    data_prova: { type: 'string', nullable: true },
    banca: { type: 'string', nullable: true },
    cargos: { type: 'array', items: { type: 'string' } },
    formato: SCHEMA_FORMATO
  },
  required: ['titulo', 'cargos']
};

const SYS_PROGRAMA = `Você extrai o conteúdo programático de um edital de concurso público brasileiro e dimensiona o esforço de estudo de cada tópico.
Regras:
- Extraia o programa do CARGO indicado pelo usuário, incluindo as disciplinas de conhecimentos gerais/básicos que se aplicam a ele e as de conhecimentos específicos.
- disciplinas: cada uma com nome e a lista de tópicos.
- Divida tópicos longos em itens de até 12 palavras; não repita numeração do edital.
- Não invente disciplinas nem tópicos que não estejam no documento.
- Para CADA tópico, estime "horas": quantas horas de estudo inicial ele realmente exige de um candidato mediano, considerando a amplitude do assunto, a densidade de regras/exceções e o quanto costuma ser cobrado em prova. Use a escala:
  0,5 h = conceito único e curto (ex.: "conceito de ato administrativo");
  1 a 2 h = tópico comum de uma aula;
  3 a 5 h = assunto extenso, com classificações e exceções (ex.: "licitações: modalidades e procedimento");
  6 a 10 h = bloco muito amplo, que na prática vira várias aulas (ex.: "Direito Penal: parte geral").
  Seja honesto: NÃO padronize as horas. Tópicos curtos devem receber horas baixas e tópicos amplos, horas altas.
- Para CADA tópico, estime também "incidencia": de 0 a 10, o quanto ESSE tópico costuma ser cobrado em provas desta banca para este cargo. 10 = cai em praticamente toda prova; 7 a 9 = cai com muita frequência; 4 a 6 = cai às vezes; 1 a 3 = raro, periférico. Use o que você sabe sobre o padrão da banca e sobre a importância do assunto na área. NÃO dê a mesma nota para tudo: um edital real tem assuntos que caem sempre e assuntos que quase nunca caem.
- Para CADA disciplina, informe "questoes": quantas questões da prova objetiva são dessa disciplina, SE o edital disser (procure no quadro de provas). Se o edital não disser, use null — não invente.` + REGRA_RETIFICACAO;

const SYS_DISCIPLINAS = `Você lê editais de concurso público brasileiros e identifica as disciplinas do conteúdo programático de um cargo.
Devolva apenas os nomes das disciplinas que têm programa para o cargo indicado (conhecimentos gerais/básicos + específicos), na ordem em que aparecem. Não invente disciplinas.
Muitos editais (Cebraspe, por exemplo) trazem o conteúdo específico do cargo direto em itens numerados, sem título de disciplina logo abaixo do nome do cargo. Nesse caso esse conteúdo é UMA disciplina: chame-a "Conhecimentos Específicos — <área do cargo>" (ex.: "Conhecimentos Específicos — Serviço Social"). Nunca deixe o conteúdo específico de fora.` + REGRA_RETIFICACAO;

const SCHEMA_DISCIPLINAS = {
  type: 'object',
  properties: {
    titulo: { type: 'string' },
    data_prova: { type: 'string', nullable: true },
    disciplinas: { type: 'array', items: { type: 'string' } }
  },
  required: ['titulo', 'disciplinas']
};

const SCHEMA_PROGRAMA = {
  type: 'object',
  properties: {
    titulo: { type: 'string' },
    data_prova: { type: 'string', nullable: true },
    disciplinas: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          nome: { type: 'string' },
          questoes: { type: 'number', nullable: true },
          topicos: {
            type: 'array',
            items: {
              type: 'object',
              properties: { nome: { type: 'string' }, horas: { type: 'number' }, incidencia: { type: 'number' } },
              required: ['nome', 'horas']
            }
          }
        },
        required: ['nome', 'topicos']
      }
    }
  },
  required: ['titulo', 'disciplinas']
};

// A IA às vezes devolve 03/04/2022 em vez de 2022-04-03. Normaliza ou descarta.
const normalizarData = dataValida;

// Edital inteiro tem 120 páginas de burocracia e 6 de programa. Se der para
// achar onde começa o programa, manda só dali para frente: mais barato, mais
// rápido e com muito menos chance de a resposta vir truncada.
function recorteProgramatico(texto) {
  if (!texto || texto.length < 12000) return texto;
  const marcas = [
    /conte[úu]dos?\s+program[áa]ticos?/gi,
    /programas?\s+das?\s+provas?/gi,
    /objetos?\s+de\s+avalia[çc][ãa]o/gi,
    /anexo\s+[ivx0-9]+\s*[-–—:]?\s*(do\s+)?conte[úu]dos?/gi
  ];
  let melhor = -1;
  for (const re of marcas) {
    let m;
    while ((m = re.exec(texto)) !== null) {
      // a última ocorrência costuma ser o anexo em si, não o sumário
      if (m.index > melhor && texto.length - m.index > 1500) melhor = m.index;
    }
  }
  if (melhor < 0) return texto;
  const corte = texto.slice(Math.max(0, melhor - 400));
  return corte.length > 1500 ? corte : texto;
}

// Edital com muitos cargos (Perícia do MA: 22 cargos, 100 mil caracteres só de
// programa) mandava o programa de TODOS a cada passo, e a IA passava dos 60
// segundos. Escolhido o cargo, fica só a parte comum (antes do primeiro
// "CARGO n:") e o bloco daquele cargo. Se não der para achar com segurança,
// devolve o texto como veio.
function semAcento(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}
function recorteDoCargo(texto, cargo) {
  if (!texto || !cargo || texto.length < 12000) return texto;
  const re = /\bCARGO\s+(\d{1,3})\s*[:\-–—]/g;
  const cab = [];
  let m;
  while ((m = re.exec(texto)) !== null) cab.push({ pos: m.index, num: m[1], linha: texto.slice(m.index, m.index + 220) });
  if (cab.length < 3) return texto;

  // o mesmo número pode aparecer de novo adiante (anexos): vale a 1ª vez
  const vistos = new Set();
  const blocos = cab.filter(c => !vistos.has(c.num) && vistos.add(c.num));
  const numPedido = (String(cargo).match(/cargo\s+(\d{1,3})/i) || [])[1];
  const palavras = semAcento(cargo).split(/[^a-z0-9]+/).filter(p => p.length > 3 && !['cargo', 'especialidade'].includes(p));

  let alvo = numPedido ? blocos.find(c => c.num === numPedido) : null;
  if (!alvo && palavras.length) {
    let melhor = 0;
    for (const c of blocos) {
      const linha = semAcento(c.linha);
      const nota = palavras.filter(p => linha.includes(p)).length / palavras.length;
      if (nota > melhor) { melhor = nota; alvo = c; }
    }
    if (melhor < 0.6) alvo = null;
  }
  if (!alvo) return texto;

  const prox = cab.find(c => c.pos > alvo.pos);
  const comum = texto.slice(0, blocos[0].pos);
  const bloco = texto.slice(alvo.pos, prox ? prox.pos : texto.length);
  if (bloco.length < 300) return texto;
  return comum + '\n\n' + bloco;
}

// Vários documentos (edital + retificações) viram um texto só, marcado, para a
// IA saber o que altera o quê. Recorta cada um antes de juntar: assim uma
// retificação de 3 páginas não some no meio de um edital de 60.
function juntarDocumentos(docs, cargo) {
  return docs.map((d, i) => {
    const rotulo = d.rotulo || (i === 0 ? 'EDITAL' : 'RETIFICAÇÃO / ADITAMENTO');
    const nome = d.nome ? ' — ' + String(d.nome).slice(0, 80) : '';
    return `===== DOCUMENTO ${i + 1}: ${rotulo}${nome} =====\n` + recorteDoCargo(recorteProgramatico(String(d.texto || '')), cargo);
  }).join('\n\n');
}

function partesDe(pdf, texto, instrucao, paginas) {
  // edital da Biblioteca: abertura + retificações, na ordem (vale a mais nova)
  if (Array.isArray(pdf) && pdf.length) {
    return pdf.map(d => ({ inlineData: { mimeType: 'application/pdf', data: d } }))
      .concat([{ text: (pdf.length > 1 ? 'O 1º PDF é o edital de abertura; os seguintes são retificações, em ordem. ' + REGRA_RETIFICACAO + '\n\n' : '') + instrucao }]);
  }
  if (pdf) return [{ inlineData: { mimeType: 'application/pdf', data: pdf } }, { text: instrucao }];
  // edital digitalizado: as páginas chegam como imagem, lidas no aparelho do aluno
  if (paginas && paginas.length) {
    return paginas.map(p => ({ inlineData: { mimeType: 'image/jpeg', data: p } })).concat([{ text: instrucao }]);
  }
  return [{ text: instrucao + '\n\nTexto do edital:\n\n' + texto }];
}

// Resposta truncada devolve JSON quebrado. Tenta de novo pedindo menos.
async function tentar(sistema, partes, schema, vezes) {
  let erro = null;
  for (let n = 0; n < (vezes || 2); n++) {
    try {
      const extra = n === 0 ? '' : '\n\nA resposta anterior veio incompleta. Seja mais enxuto e devolva o JSON inteiro, fechado.';
      return JSON.parse(await chamarGeminiPartes(sistema + extra, partes, schema));
    } catch (e) { erro = e; }
  }
  throw erro || new Error('falha');
}

// Grava edital, disciplinas e tópicos. O mesmo edital não entra duas vezes: se já
// existe na conta, devolve o que está lá (jaExistia). "outroMesmoAssim" é a pessoa
// dizendo que quer cadastrar de novo.
async function gravar(aluno, { titulo, cargo, dataProva, banca, disciplinas, formato, outroMesmoAssim }) {
  const db = getDb();
  // o cargo só entra no nome se ainda não estiver nele
  const tituloFinal = cortar(tituloDoEdital(String(titulo || 'Meu edital') + (cargo ? ' — ' + cargo : '')), 220);
  // a IA às vezes devolve o mesmo assunto duas vezes na mesma disciplina: grava uma vez
  const jaTem = new Set();
  disciplinas = disciplinas.map(d => d && d.nome ? Object.assign({}, d, { topicos: (d.topicos || []).filter(t => {
    const n = norma(typeof t === 'string' ? t : t && t.nome), k = norma(d.nome) + '|' + n;
    return !n || (!jaTem.has(k) && jaTem.add(k));
  }) }) : d);
  const novo = { titulo: tituloFinal, cargo: cargo || null, data_prova: dataProva || null, topicos: conjunto(disciplinas) };

  // os assuntos que o edital repete não contam, como em todas as telas
  const aMais = async editalId => {
    const fora = await assuntosRepetidos(db, aluno.id);
    return !fora.size ? 0 : (await db.execute({ sql: 'SELECT t.id FROM topicos t JOIN disciplinas d ON d.id = t.disciplina_id WHERE d.edital_id = ?', args: [editalId] })).rows.filter(t => fora.has(t.id)).length;
  };
  const adotar = async existente => {
    // repetição do mesmo pedido (duplo clique, internet que oscilou) não é "você já tinha"
    const agorinha = Date.now() - Date.parse(existente.criado_em) < 10 * 60000;
    await marcarEditalAtivo(db, aluno.id, existente.id);
    await definirDataProva(db, aluno.id, existente.id, existente.data_prova || novo.data_prova);
    const p = (await db.execute({ sql: 'SELECT COUNT(*) AS n FROM cronograma WHERE aluno_id = ? AND edital_id = ?', args: [aluno.id, existente.id] })).rows[0];
    const n = (await db.execute({
      sql: 'SELECT COUNT(*) AS t, COUNT(DISTINCT d.id) AS d, SUM(t.peso) AS h FROM topicos t JOIN disciplinas d ON d.id = t.disciplina_id WHERE d.edital_id = ?', args: [existente.id]
    })).rows[0];
    return { editalId: existente.id, tituloFinal: tituloDoEdital(existente.titulo), nTop: (Number(n.t) || 0) - (await aMais(existente.id)), nDisc: Number(n.d) || 0, horas: Number(n.h) || 0,
      dataProva: existente.data_prova || novo.data_prova, jaExistia: !agorinha, temCronograma: Number(p.n) > 0 };
  };

  const daConta = await editaisComTopicos(db, aluno.id);
  const iguais = daConta.filter(e => mesmoEdital(e, novo));
  if (iguais.length && !outroMesmoAssim) return adotar(iguais[iguais.length - 1]);

  const editalId = idDoEdital(aluno.id, novo, iguais.length);
  const comandos = [{
    sql: 'INSERT INTO editais (id, aluno_id, titulo, data_prova, banca, cargo, formato, criado_em) VALUES (?,?,?,?,?,?,?,?)',
    args: [editalId, aluno.id, tituloFinal, dataProva || null, banca || null, cargo || null, formato ? JSON.stringify(formato) : null, agora()]
  }];

  let nTop = 0, nDisc = 0, horasTotal = 0;
  for (let i = 0; i < disciplinas.length; i++) {
    const d = disciplinas[i];
    if (!d || !d.nome) continue;
    const discId = id();
    // quantas questões a prova tem desta disciplina, quando o edital diz:
    // é o sinal mais confiável de peso que existe num edital
    let qtdQuestoes = Number(d.questoes);
    if (!isFinite(qtdQuestoes) || qtdQuestoes <= 0) qtdQuestoes = null;
    comandos.push({
      sql: 'INSERT INTO disciplinas (id, edital_id, nome, ordem, questoes) VALUES (?,?,?,?,?)',
      args: [discId, editalId, String(d.nome).slice(0, 200), i, qtdQuestoes]
    });
    nDisc++;
    const tops = (d.topicos || []).slice(0, 400);
    for (let j = 0; j < tops.length; j++) {
      const t = tops[j];
      const nome = typeof t === 'string' ? t : String((t && t.nome) || '');
      if (!nome) continue;
      // horas estimadas pela IA, com piso e teto para não distorcer o cronograma
      let horas = (t && typeof t === 'object') ? Number(t.horas) : NaN;
      if (!isFinite(horas) || horas <= 0) horas = 1.5;
      horas = Math.min(12, Math.max(0.5, Math.round(horas * 2) / 2));
      // incidência: o quanto o assunto costuma cair. É o que decide a ORDEM de
      // estudo quando o edital não cabe inteiro antes da prova.
      let inc = (t && typeof t === 'object') ? Number(t.incidencia) : NaN;
      if (!isFinite(inc)) inc = null; else inc = Math.min(10, Math.max(0, Math.round(inc * 10) / 10));
      comandos.push({
        sql: 'INSERT INTO topicos (id, disciplina_id, nome, ordem, peso, incidencia) VALUES (?,?,?,?,?,?)',
        args: [id(), discId, cortar(nome, 300), j, horas, inc]
      });
      nTop++; horasTotal += horas;
    }
  }
  // tudo ou nada: se outro clique igual chegou primeiro, o banco recusa o id repetido
  // e o edital que vale é o dele
  try { await db.batch(comandos, 'write'); }
  catch (e) {
    const outro = (await db.execute({ sql: 'SELECT id, titulo, data_prova, criado_em FROM editais WHERE id = ? AND aluno_id = ?', args: [editalId, aluno.id] })).rows[0];
    if (!outro) throw e;
    return adotar(outro);
  }

  // Os editais anteriores FICAM: o novo apenas passa a ser o edital ativo, e o aluno
  // volta para qualquer outro quando quiser, do ponto onde parou. A data da prova
  // passa a ser a deste edital.
  await marcarEditalAtivo(db, aluno.id, editalId);
  await definirDataProva(db, aluno.id, editalId, dataProva);

  nTop -= await aMais(editalId);
  return { editalId, tituloFinal, nTop, nDisc, horas: horasTotal, dataProva: dataProva || null, jaExistia: false, temCronograma: false };
}

module.exports = async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ erro: 'Use POST' });
  await ensureSchema();
  const aluno = await alunoDoToken(req);
  if (!aluno) return res.status(401).json({ erro: 'Entre na sua conta' });

  const acesso = await acessoDoAluno(aluno);
  if (!acesso.liberado) return res.status(402).json({ erro: 'Seu período de teste terminou', assinatura: acesso });

  const body = req.body || {};
  const etapa = String(body.etapa || '').trim();
  const cargoEscolhido = String(body.cargo || '').trim();

  // edital escolhido na Biblioteca: o PDF vem do site oficial, e o programa já lido é reaproveitado
  const catalogoId = String(body.catalogo || '').slice(0, 200);
  const db = getDb();
  const estruturaPronta = async () => {
    if (!catalogoId || !cargoEscolhido) return null;
    const r = await db.execute({ sql: 'SELECT * FROM catalogo_estruturas WHERE catalogo_id = ? AND cargo = ?', args: [catalogoId, cargoEscolhido] });
    return r.rows.length ? Object.assign({}, r.rows[0], { disciplinas: JSON.parse(r.rows[0].disciplinas) }) : null;
  };

  // formato da prova: o que veio na leitura do edital; se faltar, o que a Biblioteca já sabe
  const formatoParaSalvar = async () => {
    const f = normalizarFormato(body.formato);
    if (f || !catalogoId) return f;
    try {
      const r = await db.execute({ sql: 'SELECT formato FROM catalogo_editais WHERE id = ?', args: [catalogoId] });
      return r.rows.length && r.rows[0].formato ? normalizarFormato(JSON.parse(r.rows[0].formato)) : null;
    } catch (_) { return null; }
  };

  /* ---------------- etapa 'salvar': só banco, nenhuma chamada de IA ---------------- */
  if (etapa === 'salvar') {
    const discs = Array.isArray(body.disciplinas) ? body.disciplinas : [];
    if (!discs.length) return res.status(400).json({ erro: 'Nada para salvar' });
    // programa completo de um edital da Biblioteca: guardado para o próximo aluno do mesmo cargo
    if (catalogoId && cargoEscolhido && body.completo) {
      try {
        await db.execute({
          sql: `INSERT INTO catalogo_estruturas (catalogo_id, cargo, titulo, data_prova, banca, disciplinas, usos, criado_em)
                VALUES (?,?,?,?,?,?,1,?) ON CONFLICT(catalogo_id, cargo) DO UPDATE SET usos = usos + 1`,
          args: [catalogoId, cargoEscolhido, String(body.titulo || '').slice(0, 220), normalizarData(body.data_prova),
            String(body.banca || '') || null, JSON.stringify(discs), agora()]
        });
      } catch (_) {}
    }
    try {
      const r = await gravar(aluno, {
        titulo: body.titulo,
        cargo: cargoEscolhido,
        dataProva: normalizarData(body.data_prova),
        banca: String(body.banca || '') || null,
        disciplinas: discs,
        formato: await formatoParaSalvar(),
        outroMesmoAssim: !!body.outro_mesmo_assim
      });
      return res.status(200).json({
        ok: true, edital_id: r.editalId, titulo: r.tituloFinal,
        cargo: cargoEscolhido || null,
        data_prova: r.dataProva,
        ja_existia: r.jaExistia, tem_cronograma: r.temCronograma,
        banca: String(body.banca || '') || null,
        n_disciplinas: r.nDisc, n_topicos: r.nTop, horas_edital: r.horas,
        disciplinas: discs.map(d => ({
          nome: d.nome,
          topicos: (d.topicos || []).length,
          horas: Math.round((d.topicos || []).reduce((s, t) => s + (Number(t && t.horas) || 1.5), 0) * 10) / 10
        }))
      });
    } catch (e) {
      return res.status(500).json({ erro: 'Não consegui salvar o edital', detalhe: String(e && e.message).slice(0, 200) });
    }
  }

  /* ---------------- material enviado (um documento ou vários) ---------------- */
  // O app lê o PDF no próprio aparelho e manda o texto: por isso um edital de
  // 30 MB passa, mesmo com o teto de 4,5 MB por requisição da Vercel.
  const docs = Array.isArray(body.documentos)
    ? body.documentos.filter(d => d && typeof d.texto === 'string' && d.texto.trim().length > 40).slice(0, 6)
    : [];
  const texto = String(body.texto || '').slice(0, 400000);
  let pdf = typeof body.pdf_base64 === 'string' ? body.pdf_base64 : '';
  const paginas = Array.isArray(body.paginas) ? body.paginas.filter(p => typeof p === 'string').slice(0, 40) : [];

  if (catalogoId) {
    const cat = await db.execute({ sql: 'SELECT titulo, orgao, banca, cargos_edital FROM catalogo_editais WHERE id = ?', args: [catalogoId] });
    if (!cat.rows.length) return res.status(404).json({ erro: 'Este edital saiu da Biblioteca. Envie o PDF do seu edital.' });
    // já lido antes: cargos e programa saem do banco, sem IA e sem baixar o PDF
    if (etapa === 'cargos' && cat.rows[0].cargos_edital) {
      const c = JSON.parse(cat.rows[0].cargos_edital);
      return res.status(200).json(Object.assign({ ok: true, de_novo: true }, c, { precisa_cargo: (c.cargos || []).length > 1 }));
    }
    const pronta = await estruturaPronta();
    if (pronta && etapa === 'disciplinas') {
      return res.status(200).json({ ok: true, titulo: pronta.titulo, data_prova: pronta.data_prova, disciplinas: pronta.disciplinas.map(d => d.nome), de_novo: true });
    }
    if (pronta && etapa === 'topicos') {
      const lote = (Array.isArray(body.lote) ? body.lote : []).map(String);
      return res.status(200).json({ ok: true, disciplinas: pronta.disciplinas.filter(d => lote.includes(d.nome)), de_novo: true });
    }
    const pdfs = await pdfsDoCatalogo(db, catalogoId);
    if (!pdfs) return res.status(422).json({ erro: 'Não consegui baixar o PDF deste edital no site da banca agora. Tente de novo mais tarde, ou envie o PDF.' });
    pdf = pdfs;
  }

  if (!pdf && !paginas.length && !docs.length && texto.length < 200) {
    return res.status(400).json({ erro: 'Cole o conteúdo programático do edital, ou envie o PDF' });
  }
  if (pdf && !Array.isArray(pdf) && pdf.length > 3800000) {
    return res.status(413).json({ erro: 'Este PDF é grande demais para enviar inteiro. Envie só o anexo do conteúdo programático, ou cole o texto.' });
  }

  // na etapa 'cargos' ainda não há cargo escolhido: aí o recorte não age
  const textoBase = docs.length
    ? juntarDocumentos(docs, cargoEscolhido).slice(0, 500000)
    : recorteDoCargo(recorteProgramatico(texto), cargoEscolhido);
  const alvo = cargoEscolhido;
  const instrucao = alvo
    ? `Extraia o conteúdo programático completo do cargo "${alvo}" (conhecimentos gerais/básicos + específicos), além do título e da data da prova objetiva.`
    : 'Extraia todo o conteúdo programático deste documento, além do título e da data da prova objetiva.';

  try {
    /* ---------------- etapa 'cargos' ---------------- */
    if (etapa === 'cargos') {
      const info = await tentar(
        SYS_CARGOS,
        partesDe(pdf, textoBase, 'Liste o órgão, a data da prova objetiva e os cargos com conteúdo programático neste edital.', paginas),
        SCHEMA_CARGOS
      );
      const cargos = Array.isArray(info.cargos) ? info.cargos.filter(Boolean).slice(0, 40) : [];
      const formato = normalizarFormato(info.formato);
      if (catalogoId && cargos.length) {
        try {
          await db.execute({ sql: 'UPDATE catalogo_editais SET cargos_edital = ?, formato = COALESCE(?, formato) WHERE id = ?', args: [JSON.stringify({
            titulo: info.titulo || null, data_prova: normalizarData(info.data_prova), banca: info.banca || null, cargos, formato }),
            formato ? JSON.stringify(formato) : null, catalogoId] });
        } catch (_) {}
      }
      return res.status(200).json({
        ok: true,
        titulo: info.titulo || 'Meu edital',
        data_prova: normalizarData(info.data_prova),
        banca: info.banca || null,
        cargos,
        formato,
        precisa_cargo: cargos.length > 1
      });
    }

    /* ---------------- etapa 'disciplinas' ---------------- */
    if (etapa === 'disciplinas') {
      const lista = await tentar(
        SYS_DISCIPLINAS,
        partesDe(pdf, textoBase, instrucao + ' Liste apenas os NOMES das disciplinas, na ordem do edital.', paginas),
        SCHEMA_DISCIPLINAS
      );
      const nomes = (lista.disciplinas || []).map(x => String(x).trim()).filter(Boolean).slice(0, 30);
      if (!nomes.length) {
        return res.status(422).json({ erro: 'Não encontrei conteúdo programático — envie as páginas do programa do seu cargo' });
      }
      return res.status(200).json({
        ok: true,
        titulo: lista.titulo || 'Meu edital',
        data_prova: normalizarData(lista.data_prova),
        disciplinas: nomes
      });
    }

    /* ---------------- etapa 'topicos' (um lote pequeno por requisição) ------------- */
    if (etapa === 'topicos') {
      const lote = (Array.isArray(body.lote) ? body.lote : []).map(x => String(x).trim()).filter(Boolean).slice(0, 3);
      if (!lote.length) return res.status(400).json({ erro: 'Diga quais disciplinas devo extrair' });
      const r = await tentar(
        SYS_PROGRAMA,
        partesDe(pdf, textoBase,
          instrucao + ` Extraia agora SOMENTE os tópicos destas disciplinas: ${lote.join(' | ')}. Mantenha exatamente esses nomes.`,
          paginas),
        SCHEMA_PROGRAMA
      );
      const saida = (r.disciplinas || []).filter(d => d && d.nome);
      if (!saida.length) return res.status(422).json({ erro: 'Não consegui ler os tópicos destas disciplinas' });
      return res.status(200).json({ ok: true, disciplinas: saida });
    }

    /* ---------------- caminho antigo: tudo numa requisição só ----------------
       Mantido para páginas abertas antes desta atualização. Só é seguro em
       editais pequenos — por isso o app novo nunca passa por aqui.            */
    let titulo = '', dataProva = null, cargos = [], banca = String(body.banca || '') || null;

    if (!cargoEscolhido) {
      const info = await tentar(
        SYS_CARGOS,
        partesDe(pdf, textoBase, 'Liste o órgão, a data da prova objetiva e os cargos com conteúdo programático neste edital.', paginas),
        SCHEMA_CARGOS
      );
      titulo = info.titulo || 'Meu edital';
      dataProva = normalizarData(info.data_prova);
      cargos = Array.isArray(info.cargos) ? info.cargos.filter(Boolean) : [];
      banca = info.banca || banca;
      if (cargos.length > 1) {
        return res.status(200).json({ precisa_cargo: true, titulo, data_prova: dataProva, banca, cargos: cargos.slice(0, 30) });
      }
    }

    const alvoVelho = cargoEscolhido || cargos[0] || '';
    const instrucaoVelha = alvoVelho
      ? `Extraia o conteúdo programático completo do cargo "${alvoVelho}" (conhecimentos gerais/básicos + específicos), além do título e da data da prova objetiva.`
      : instrucao;

    const lista = await tentar(
      SYS_DISCIPLINAS,
      partesDe(pdf, textoBase, instrucaoVelha + ' Liste apenas os NOMES das disciplinas, na ordem do edital.', paginas),
      SCHEMA_DISCIPLINAS
    );
    const nomes = (lista.disciplinas || []).map(x => String(x).trim()).filter(Boolean).slice(0, 30);
    if (!nomes.length) {
      return res.status(422).json({ erro: 'Não encontrei conteúdo programático — envie as páginas do programa do seu cargo' });
    }

    const dados = { titulo: lista.titulo || titulo, data_prova: lista.data_prova || null, disciplinas: [] };
    for (let i = 0; i < nomes.length; i += 3) {
      const lote = nomes.slice(i, i + 3);
      const r = await tentar(
        SYS_PROGRAMA,
        partesDe(pdf, textoBase,
          instrucaoVelha + ` Extraia agora SOMENTE os tópicos destas disciplinas: ${lote.join(' | ')}. Mantenha exatamente esses nomes.`,
          paginas),
        SCHEMA_PROGRAMA
      );
      (r.disciplinas || []).forEach(d => { if (d && d.nome) dados.disciplinas.push(d); });
    }
    if (!dados.disciplinas.length) {
      return res.status(422).json({ erro: 'Não consegui ler os tópicos — envie só as páginas do programa do seu cargo' });
    }

    const provaFinal = dataProva || normalizarData(dados.data_prova);
    const g = await gravar(aluno, {
      titulo: titulo || dados.titulo, cargo: alvoVelho, dataProva: provaFinal, banca, disciplinas: dados.disciplinas
    });

    return res.status(200).json({
      ok: true, edital_id: g.editalId,
      titulo: g.tituloFinal, cargo: alvoVelho || null, data_prova: g.dataProva, banca: banca || null,
      n_disciplinas: g.nDisc, n_topicos: g.nTop,
      disciplinas: dados.disciplinas.map(d => ({
        nome: d.nome,
        topicos: (d.topicos || []).length,
        horas: Math.round((d.topicos || []).reduce((s, t) => s + (Number(t && t.horas) || 1.5), 0) * 10) / 10
      }))
    });
  } catch (e) {
    const f = falhaIA(e, 'Falha ao analisar o edital');
    return res.status(f.status).json(f.corpo);
  }
};
