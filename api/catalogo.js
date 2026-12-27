// Biblioteca de Editais (ver _catalogo.js). Endereço: /api/catalogo
// GET  ?q=&uf=&banca=&situacao=&escolaridade=&area=&pagina=  → busca (aberta, sem login)
// GET  ?motor=1      → uma rodada do motor (agendamento diário da Vercel ou gestora)
// GET  ?painel=1     → últimas rodadas e números (gestora)
// POST {acao:'ocultar'|'mostrar', id} | {acao:'rodar'}  (gestora)
// POST {acao:'adicionar_link', url, titulo} → {id}; {acao:'pdf_parte', id, parte, total, dados} (gestora: banca que bloqueia)
// POST ?receber=1   → bancas lidas pelo Mac (cabeçalho x-chave-catalogo = CATALOGO_CHAVE)
const { getDb, ensureSchema, alunoDoToken, cors, ehAdmin } = require('./_lib');
const crypto = require('crypto');
const { rodarMotor, formatar, receberDoMac, adicionarManual, guardarPdfParte, DIAS_SUMIDO } = require('./_catalogo');

const POR_PAGINA = 30;

// Quem procura digita a cidade ou o nome do estado ("Manaus", "Pará"): cada UF responde
// pelo nome do estado e pela capital. Concurso estadual vale para o estado inteiro.
const UFS = {
  AC: 'acre rio branco', AL: 'alagoas maceio', AM: 'amazonas manaus', AP: 'amapa macapa', BA: 'bahia salvador',
  CE: 'ceara fortaleza', DF: 'distrito federal brasilia', ES: 'espirito santo vitoria', GO: 'goias goiania',
  MA: 'maranhao sao luis', MG: 'minas gerais belo horizonte', MS: 'mato grosso do sul campo grande', MT: 'mato grosso cuiaba',
  PA: 'para belem', PB: 'paraiba joao pessoa', PE: 'pernambuco recife', PI: 'piaui teresina', PR: 'parana curitiba',
  RJ: 'rio de janeiro', RN: 'rio grande do norte natal', RO: 'rondonia porto velho', RR: 'roraima boa vista',
  RS: 'rio grande do sul porto alegre', SC: 'santa catarina florianopolis', SE: 'sergipe aracaju', SP: 'sao paulo',
  TO: 'tocantins palmas', BR: 'federal nacional brasil'
};
// texto com quebra de linha ou caractere inválido veio de página lida com a codificação errada
const quebrado = s => /[\n\uFFFD]/.test(String(s || ''));

function chamadaDoAgendamento(req) {
  const h = req.headers || {};
  const segredo = process.env.CRON_SECRET;
  if (segredo) return h.authorization === 'Bearer ' + segredo;
  return /vercel-cron/i.test(String(h['user-agent'] || '')) || !!h['x-vercel-cron'];
}

module.exports = async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  await ensureSchema();
  const db = getDb();
  const q = req.query || {};

  // ---------- motor ----------
  if (req.method === 'GET' && q.motor) {
    const aluno = await alunoDoToken(req);
    const gestora = aluno && ehAdmin(aluno.email);
    if (!gestora && !chamadaDoAgendamento(req)) return res.status(403).json({ erro: 'Só a gestora ou o agendamento' });
    if (!gestora) {
      // agendamento: no máximo uma rodada a cada 20 h (protege as bancas e a cota da IA)
      const ult = await db.execute(`SELECT inicio FROM motor_execucoes ORDER BY inicio DESC LIMIT 1`);
      if (ult.rows.length && Date.now() - new Date(ult.rows[0].inicio) < 20 * 3600000) return res.status(200).json({ ok: true, pulou: 'rodou há pouco' });
    }
    try { return res.status(200).json({ ok: true, resumo: await rodarMotor(db) }); }
    catch (e) { return res.status(500).json({ erro: 'O motor falhou', detalhe: String(e && e.message).slice(0, 200) }); }
  }

  // formato da prova de cada edital (Decifrando Bancas): agendamento diário ou gestora
  if (req.method === 'GET' && q.formatos) {
    const aluno = await alunoDoToken(req);
    if (!(aluno && ehAdmin(aluno.email)) && !chamadaDoAgendamento(req)) return res.status(403).json({ erro: 'Só a gestora ou o agendamento' });
    try { return res.status(200).json({ ok: true, resumo: await formatar(db, { limite: 6 }) }); }
    catch (e) { return res.status(500).json({ erro: 'Falhou', detalhe: String(e && e.message).slice(0, 200) }); }
  }

  // Decifrando Bancas: o que os editais lidos dizem sobre a prova de cada banca (aberto a todos)
  if (req.method === 'GET' && q.bancas) {
    const r = await db.execute(`SELECT banca, COALESCE(orgao, titulo) AS nome, url, situacao, formato FROM catalogo_editais
      WHERE oculto = 0 AND formato IS NOT NULL AND formato NOT LIKE '%falhou%' ORDER BY criado_em DESC`);
    const por = {};
    for (const x of r.rows) {
      let f; try { f = JSON.parse(x.formato); } catch (_) { continue; }
      if (!f || !f.tipo) continue;
      const b = por[x.banca] || (por[x.banca] = { banca: x.banca, editais: 0, multipla_escolha: 0, certo_errado: 0, misto: 0,
        alternativas: {}, penalidade: 0, discursiva: 0, exemplos: [] });
      b.editais++; b[f.tipo] = (b[f.tipo] || 0) + 1;
      if (f.alternativas) b.alternativas[f.alternativas] = (b.alternativas[f.alternativas] || 0) + 1;
      if (f.penalidade) b.penalidade++;
      if (f.discursiva) b.discursiva++;
      if (b.exemplos.length < 3 && f.trecho) b.exemplos.push({ nome: x.nome, url: x.url, item: f.item, trecho: f.trecho, tipo: f.tipo });
    }
    res.setHeader('Cache-Control', 'public, max-age=1800');
    return res.status(200).json({ ok: true, bancas: Object.values(por).sort((a, b) => b.editais - a.editais) });
  }

  if (req.method === 'GET' && q.painel) {
    const aluno = await alunoDoToken(req);
    if (!aluno || !ehAdmin(aluno.email)) return res.status(403).json({ erro: 'Só a gestora' });
    const exec = await db.execute(`SELECT inicio, fim, resumo FROM motor_execucoes ORDER BY inicio DESC LIMIT 10`);
    const n = await db.execute(`SELECT banca, COUNT(*) AS total, SUM(detalhado_em IS NOT NULL) AS detalhados,
        SUM(url_edital IS NOT NULL) AS com_pdf, SUM(situacao = 'inscricoes_abertas') AS abertas
        FROM catalogo_editais WHERE oculto = 0 GROUP BY banca ORDER BY total DESC`);
    const est = await db.execute(`SELECT COUNT(*) AS n, SUM(usos) AS usos FROM catalogo_estruturas`);
    return res.status(200).json({
      ok: true, execucoes: exec.rows.map(r => ({ inicio: r.inicio, fim: r.fim, resumo: JSON.parse(r.resumo || 'null') })),
      bancas: n.rows, programas_prontos: Number(est.rows[0].n || 0), usos: Number(est.rows[0].usos || 0)
    });
  }

  // ---------- bancas que recusam o servidor: o programa diário do Mac manda a lista e as páginas ----------
  if (req.method === 'POST' && q.receber) {
    const chave = String(process.env.CATALOGO_CHAVE || ''), veio = String((req.headers || {})['x-chave-catalogo'] || '');
    const igual = chave.length >= 32 && veio.length === chave.length && crypto.timingSafeEqual(Buffer.from(veio), Buffer.from(chave));
    if (!igual) return res.status(403).json({ erro: 'Chave inválida' });
    try { return res.status(200).json({ ok: true, ...(await receberDoMac(db, req.body || {})) }); }
    catch (e) { return res.status(500).json({ erro: 'Falhou ao receber', detalhe: String(e && e.message).slice(0, 200) }); }
  }

  if (req.method === 'POST') {
    const aluno = await alunoDoToken(req);
    if (!aluno || !ehAdmin(aluno.email)) return res.status(403).json({ erro: 'Só a gestora' });
    const { acao, id } = req.body || {};
    if (acao === 'adicionar_link' || acao === 'pdf_parte') {
      try {
        const b = req.body || {};
        const r = acao === 'adicionar_link' ? await adicionarManual(db, { url: b.url, titulo: b.titulo }) : await guardarPdfParte(db, b);
        return res.status(200).json({ ok: true, ...r });
      } catch (e) { return res.status(400).json({ erro: String(e && e.message || e).slice(0, 200) }); }
    }
    if (acao === 'ocultar' || acao === 'mostrar') {
      await db.execute({ sql: 'UPDATE catalogo_editais SET oculto = ? WHERE id = ?', args: [acao === 'ocultar' ? 1 : 0, String(id || '')] });
      return res.status(200).json({ ok: true });
    }
    return res.status(400).json({ erro: 'Ação inválida' });
  }

  // ---------- busca ----------
  const where = ['oculto = 0', "COALESCE(situacao, '') <> 'encerrado'", 'visto_em >= ?'];
  const args = [new Date(Date.now() - DIAS_SUMIDO * 86400000).toISOString()];
  // a busca por palavra é feita aqui, sem acento e sem maiúscula ("policia" acha "Polícia"):
  // o LIKE do banco diferencia acento. O catálogo é pequeno (centenas), então cabe filtrar em memória.
  const sem = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const palavras = sem(String(q.q || '').trim().slice(0, 80)).split(/\s+/).filter(p => p.length >= 2).slice(0, 5);
  if (q.uf) { where.push('uf = ?'); args.push(String(q.uf).toUpperCase().slice(0, 2)); }
  if (q.banca) { where.push('banca = ?'); args.push(String(q.banca).slice(0, 40)); }
  // inscrição com o prazo vencido conta como encerrada, mesmo antes de o catálogo ser relido
  const hojeAm = new Date(Date.now() - 4 * 3600000).toISOString().slice(0, 10);
  const SIT = `CASE WHEN situacao = 'inscricoes_abertas' AND inscricoes_ate < '${hojeAm}' THEN 'em_andamento' ELSE situacao END`;
  if (q.situacao) { where.push(SIT + ' = ?'); args.push(String(q.situacao).slice(0, 30)); }
  if (q.area) { where.push('area = ?'); args.push(String(q.area).slice(0, 30)); }
  if (q.escolaridade) { where.push('escolaridade LIKE ?'); args.push('%"' + String(q.escolaridade).slice(0, 20) + '"%'); }
  const pagina = Math.max(0, Number(q.pagina) || 0);

  const r = await db.execute({
    sql: `SELECT c.id, c.banca, c.titulo, c.url, c.orgao, c.uf, c.escolaridade, c.area, c.situacao, c.inscricoes_ate, c.vagas,
            c.cargos, c.url_edital IS NOT NULL AS tem_pdf,
            (SELECT COUNT(*) FROM catalogo_estruturas e WHERE e.catalogo_id = c.id) AS prontos
          FROM catalogo_editais c WHERE ${where.join(' AND ')}
          ORDER BY CASE ${SIT} WHEN 'inscricoes_abertas' THEN 0 WHEN 'previsto' THEN 1 WHEN 'em_andamento' THEN 2 ELSE 3 END,
            COALESCE(c.inscricoes_ate, '9999'), c.criado_em DESC
          ${palavras.length ? 'LIMIT 2000' : `LIMIT ${POR_PAGINA + 1} OFFSET ${pagina * POR_PAGINA}`}`,
    args
  });
  let linhas = r.rows;
  if (palavras.length) {
    linhas = linhas.filter(x => {
      const t = sem(`${x.titulo} ${x.orgao || ''} ${x.cargos || ''} ${x.banca} ${x.uf || ''} ${UFS[x.uf] || ''} ${x.area || ''}`);
      return palavras.every(p => t.includes(p));
    })
      .slice(pagina * POR_PAGINA, (pagina + 1) * POR_PAGINA + 1);
  }
  const itens = linhas.slice(0, POR_PAGINA).map(x => ({
    id: x.id, banca: x.banca, titulo: x.titulo, url: x.url, orgao: quebrado(x.orgao) ? x.titulo : x.orgao, uf: x.uf, area: x.area,
    escolaridade: JSON.parse(x.escolaridade || '[]'), situacao: x.situacao, inscricoes_ate: x.inscricoes_ate,
    vagas: x.vagas, cargos: JSON.parse(x.cargos || '[]').filter(c => !quebrado(c)).slice(0, 30), tem_pdf: !!Number(x.tem_pdf), prontos: Number(x.prontos)
  }));
  // opções dos filtros (só o que existe na base)
  const ops = await db.execute({
    sql: `SELECT 'uf' AS k, uf AS v, COUNT(*) AS n FROM catalogo_editais WHERE uf IS NOT NULL AND oculto = 0 AND COALESCE(situacao,'') <> 'encerrado' AND visto_em >= ? GROUP BY uf
          UNION ALL SELECT 'banca', banca, COUNT(*) FROM catalogo_editais WHERE oculto = 0 AND COALESCE(situacao,'') <> 'encerrado' AND visto_em >= ? GROUP BY banca
          UNION ALL SELECT 'area', area, COUNT(*) FROM catalogo_editais WHERE area IS NOT NULL AND oculto = 0 AND COALESCE(situacao,'') <> 'encerrado' AND visto_em >= ? GROUP BY area`,
    args: [args[0], args[0], args[0]]
  });
  const filtros = { uf: [], banca: [], area: [] };
  ops.rows.forEach(o => filtros[o.k] && filtros[o.k].push({ v: o.v, n: Number(o.n) }));
  res.setHeader('Cache-Control', 'public, max-age=300');
  return res.status(200).json({ ok: true, itens, mais: linhas.length > POR_PAGINA, filtros });
};
