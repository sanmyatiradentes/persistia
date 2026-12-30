// "Quero mais": gera um lote extra de questões ou flashcards para um tópico que
// o candidato quer aprofundar. O lote entra no pacote já guardado, então serve
// todos os alunos daquele assunto — e o aluno decide quando gastar.
// POST {topico_id, parte, partes, tipo:'questoes'|'questoes_me'|'flashcards'}
const { soIneditos, textosUsados, mesmoTexto } = require('./_semelhanca');
const { getDb, ensureSchema, agora, alunoDoToken, cors, acessoDoAluno, chamarGemini, falhaIA } = require('./_lib');
const { normaLocal, registroDaNorma, regrasDaNorma } = require('./_normas');
const { conferirLote, conferirPacote, loteParaMostrar } = require('./_questoes');
const { anexoDasLeis } = require('./_artigos');

const LOTES = {
  questoes: {
    n: 10,
    schema: {
      type: 'object',
      properties: {
        itens: {
          type: 'array',
          items: {
            type: 'object',
            properties: { enunciado: { type: 'string' }, gabarito: { type: 'boolean' }, comentario: { type: 'string' } },
            required: ['enunciado', 'gabarito', 'comentario']
          }
        }
      },
      required: ['itens']
    },
    regra: 'itens inéditos no formato Certo/Errado, com "gabarito" (true = Certo) e "comentario" de até 45 palavras'
  },
  questoes_me: {
    n: 10,
    schema: {
      type: 'object',
      properties: {
        itens: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              enunciado: { type: 'string' },
              alternativas: { type: 'array', items: { type: 'string' } },
              correta: { type: 'integer' },
              comentario: { type: 'string' }
            },
            required: ['enunciado', 'alternativas', 'correta', 'comentario']
          }
        }
      },
      required: ['itens']
    },
    regra: 'questões inéditas de múltipla escolha, cada uma com 5 "alternativas" (texto puro), "correta" (índice 0 a 4) e "comentario" de até 45 palavras'
  },
  flashcards: {
    n: 10,
    schema: {
      type: 'object',
      properties: {
        itens: {
          type: 'array',
          items: {
            type: 'object',
            properties: { frente: { type: 'string' }, verso: { type: 'string' } },
            required: ['frente', 'verso']
          }
        }
      },
      required: ['itens']
    },
    regra: 'flashcards inéditos, frente e verso curtos'
  }
};

module.exports = async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ erro: 'Use POST' });
  await ensureSchema();
  const aluno = await alunoDoToken(req);
  if (!aluno) return res.status(401).json({ erro: 'Entre na sua conta' });
  const acesso = await acessoDoAluno(aluno);
  if (!acesso.liberado) return res.status(402).json({ erro: 'Seu período de teste terminou', assinatura: acesso });

  const { topico_id, parte, partes, tipo } = req.body || {};
  const cfg = LOTES[tipo];
  if (!topico_id || !cfg) return res.status(400).json({ erro: 'Informe topico_id e um tipo válido' });

  const chave = (Number(partes) > 1 && parte) ? String(topico_id) + ':' + parte + '/' + partes : String(topico_id);
  const db = getDb();

  try {
    // O conteúdo de um assunto pode estar em dois estados: já consolidado numa
    // linha só, ou ainda em blocos (texto, apoio, midia, pratica), que é como
    // ele fica enquanto o aluno está estudando o assunto pela primeira vez.
    // Antes esta função só conhecia o primeiro estado e devolvia 404 — "gere o
    // conteúdo primeiro" — justamente para quem estava com o conteúdo aberto.
    const chavePratica = chave + '::pratica';
    let alvo = chave;
    let c = await db.execute({ sql: 'SELECT json FROM conteudos WHERE topico_id = ?', args: [chave] });
    if (!c.rows.length) {
      c = await db.execute({ sql: 'SELECT json FROM conteudos WHERE topico_id = ?', args: [chavePratica] });
      if (!c.rows.length) return res.status(404).json({ erro: 'Gere o conteúdo deste assunto primeiro' });
      alvo = chavePratica;
    }
    let pacote = JSON.parse(c.rows[0].json);

    // Disciplina, tópico e banca vêm do banco, não do pacote: o bloco de
    // prática não carrega esses campos, e a banca pode ter mudado desde que o
    // conteúdo foi escrito.
    const ctx = await db.execute({
      sql: `SELECT t.nome AS topico, d.nome AS disciplina, e.banca AS banca, e.titulo AS edital FROM topicos t
            JOIN disciplinas d ON d.id = t.disciplina_id
            JOIN editais e ON e.id = d.edital_id WHERE t.id = ?`,
      args: [String(topico_id)]
    });
    const info = ctx.rows[0] || {};
    const banca = info.banca || pacote.banca || null;

    // norma local: mais questões só do texto enviado, ou só de conceitos gerais
    const norma = await registroDaNorma(db, topico_id);
    if (normaLocal(info) && !norma) return res.status(409).json({ erro: 'Envie o texto oficial desta lei primeiro.' });
    const regraNorma = norma && norma.modo !== 'federal' ? regrasDaNorma(norma, parte, partes, info.topico, normaLocal(info)) : null;

    const jaTem = (pacote[tipo] || []).slice(-14)
      .map(x => String(x.enunciado || x.frente || '').replace(/^Texto:[\s\S]*?\n\nItem:\s*/, '').slice(0, 220))
      .filter(Boolean)
      .join('\n- ');

    const sis = `Você produz material de estudo para concursos públicos brasileiros, em português do Brasil.
${regraNorma ? regraNorma.recorte : ''}
Gere ${cfg.n} ${cfg.regra}, sobre o tópico indicado.
${banca ? 'A banca do concurso é ' + banca + '; siga o estilo dela.' : 'Estilo clássico de concurso, sem imitar banca específica.'}
Cobre pontos DIFERENTES dos que já foram usados. Quando afirmar regra jurídica, cite o dispositivo; se não tiver certeza da fonte, omita a citação.`;

    const contexto = `Disciplina: ${info.disciplina || ''}\nTópico: ${info.topico || ''}\n`;
    // a lei oficial do assunto entra como fonte já na escrita, não só na conferência
    const leis = regraNorma ? '' : anexoDasLeis(pacote, contexto).anexo;
    const pedido = (regraNorma ? regraNorma.anexo : leis) + `Disciplina: ${info.disciplina || pacote.disciplina || ''}\nTópico: ${info.topico || pacote.topico || ''}` +
      (Number(partes) > 1 ? `\nRecorte: ${pacote.subtitulo || ('parte ' + parte + ' de ' + partes)}` : '') +
      (jaTem ? `\n\nJá foram usados (não repita nem reformule):\n- ${jaTem}` : '');

    // Interpretação de texto: cada item precisa do seu texto-base, senão "o texto afirma…" fica sem texto (13/12/2026)
    const leitura = (tipo === 'questoes' || tipo === 'questoes_me') &&
      /portugu|l[íi]ngua|reda[çc]/i.test(String(info.disciplina || pacote.disciplina || '')) &&
      /interpreta|compreens|leitura|g[êe]neros?\s+textua|tipologia|tipos?\s+(de\s+)?texto/i.test(String(info.topico || pacote.topico || ''));
    let schema = cfg.schema, sisFinal = sis;
    if (leitura) {
      schema = JSON.parse(JSON.stringify(cfg.schema));
      schema.properties.itens.items.properties.texto_base = { type: 'string' };
      schema.properties.itens.items.required = ['texto_base'].concat(schema.properties.itens.items.required);
      sisFinal = sis + `
Este é um assunto de INTERPRETAÇÃO DE TEXTO. Cada item traz em "texto_base" um texto curto e original, de 80 a 120 palavras (notícia, artigo de opinião, crônica ou trecho técnico), e o "enunciado" julga SOMENTE esse texto. Não numere os textos nem escreva "texto 1", "texto 2": diga apenas "o texto". Cada item tem um texto só dele: nunca use o mesmo texto em dois itens, nem os que já foram usados. Varie os gêneros e os temas.`;
    }
    // A conferência às cegas descarta as duvidosas (às vezes metade). Repete até juntar 10,
    // pedindo um pouco a mais a cada volta, sem passar de 3 voltas (13/12/2026).
    const META = (tipo === 'flashcards') ? cfg.n : 10;
    // o que as outras partes do assunto já trazem também não é novidade
    const irmas = [], textosIrmas = [];
    if (Number(partes) > 1) for (const x of (await db.execute({ sql: 'SELECT json FROM conteudos WHERE topico_id LIKE ? AND topico_id NOT LIKE ?', args: [String(topico_id) + ':%/' + Number(partes) + '%', chave + '%'] })).rows) {
      try { const j = JSON.parse(x.json); irmas.push(...(j[tipo] || [])); if (leitura) textosIrmas.push(...textosUsados((j.questoes || []).concat(j.questoes_me || []))); } catch (_) { /* pacote estragado */ }
    }
    let novos = [];
    const textosDaAula = leitura ? textosUsados((pacote.questoes || []).concat(pacote.questoes_me || [])).concat(textosIrmas) : [];
    const inicio = Date.now();
    for (let volta = 0; volta < 3 && novos.length < META && Date.now() - inicio < 110000; volta++) {
      const falta = META - novos.length;
      const pedir = tipo === 'flashcards' ? falta : Math.min(16, Math.ceil(falta * 1.5) + 1);
      const evitar = novos.length ? '\n\nTambém já foram geradas agora (não repita):\n- ' +
        novos.map(x => String(x.enunciado || x.frente || '').replace(/^Texto:[\s\S]*?\n\nItem:\s*/, '').slice(0, 160)).join('\n- ') : '';
      const jaLidos = leitura ? textosDaAula.concat(textosUsados(novos)) : [];
      const evitarTextos = jaLidos.length ? '\n\nTextos-base já usados (escreva outros, sobre outros temas):\n- ' + jaLidos.slice(-20).map(t => t.replace(/\s+/g, ' ').slice(0, 140)).join('\n- ') : '';
      const bruto = await chamarGemini(sisFinal.replace('Gere ' + cfg.n + ' ', 'Gere ' + pedir + ' '), pedido + evitar + evitarTextos, schema);
      let lote = (JSON.parse(bruto).itens || []).filter(Boolean);
      if (leitura) {
        const semNum = x => typeof x === 'string' ? x.replace(/\b([Tt]exto)\s+\d+\b(?!\s*(?:º|°|ª|\/))/g, '$1') : x;
        lote = lote.filter(x => String(x.texto_base || '').split(/\s+/).length >= 40)
          // texto repetido sai antes da conferência: fica só o primeiro item de cada um
          .filter(x => !jaLidos.some(t => mesmoTexto(t, x.texto_base)) && jaLidos.push(x.texto_base)).map(x => {
          const tb = String(x.texto_base).trim();
          delete x.texto_base;
          x.enunciado = 'Texto: ' + tb + '\n\nItem: ' + semNum(x.enunciado);
          x.comentario = semNum(x.comentario);
          if (Array.isArray(x.alternativas)) x.alternativas = x.alternativas.map(semNum);
          return x;
        });
      }
      // nada novo chega ao aluno sem as duas checagens (ver _questoes.js); cartões também são julgados
      if (tipo === 'questoes' || tipo === 'questoes_me') {
        const c = await conferirLote({
          ce: tipo === 'questoes' ? lote : [], me: tipo === 'questoes_me' ? lote : [],
          contexto, anexo: regraNorma ? regraNorma.anexo : ''
        });
        lote = tipo === 'questoes' ? c.ce : c.me;
      } else {
        lote = (await conferirPacote({ flashcards: lote }, { contexto, anexo: regraNorma ? regraNorma.anexo : '' })).flashcards || [];
      }
      // a IA às vezes reescreve com outras palavras o que a aula já tem
      novos = novos.concat(soIneditos(lote, (pacote[tipo] || []).concat(irmas, novos), tipo));
      if (tipo === 'flashcards') break;
    }
    novos = novos.slice(0, Math.max(META, cfg.n));
    if (!novos.length) return res.status(422).json({ erro: (tipo === 'flashcards' ? 'Os cartões novos' : 'As questões novas') + ' não passaram na conferência, então não vou mostrar. Tente de novo.' });

    // lê de novo antes de gravar: a conferência do assunto pode ter terminado nesse meio-tempo
    for (const k of [chave, chavePratica]) {
      const r = await db.execute({ sql: 'SELECT json FROM conteudos WHERE topico_id = ?', args: [k] });
      if (r.rows.length) { alvo = k; pacote = JSON.parse(r.rows[0].json); break; }
    }
    pacote[tipo] = (pacote[tipo] || []).concat(novos);
    await db.execute({
      // a data da aula continua a de quando ela foi criada
      sql: 'INSERT INTO conteudos (topico_id, json, criado_em) VALUES (?,?,?) ON CONFLICT(topico_id) DO UPDATE SET json = excluded.json',
      args: [alvo, JSON.stringify(pacote), agora()]
    });

    return res.status(200).json({ ok: true, tipo, novos: tipo === 'flashcards' ? novos : loteParaMostrar(novos, contexto), total: pacote[tipo].length });
  } catch (e) {
    const f = falhaIA(e, 'Não consegui gerar mais agora');
    return res.status(f.status).json(f.corpo);
  }
};
