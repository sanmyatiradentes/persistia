// Lembretes por notificação (modelo InspireIA), ligados à conta do aluno.
//   GET  /api/push                 → {chave} pública VAPID (para o aparelho se inscrever)
//   POST /api/push {acao:'salvar', inscricao, fuso, estudo:{on,hora}, revisao:{…}, sequencia:{…}, prova:{on,hora,dia}, verbos:{ler:{on,hora},…}}
//   POST /api/push {acao:'teste', inscricao, confirmar}   → uma notificação (confirmação dos horários ou teste)
//   POST /api/push {acao:'apagar', inscricao}             → desliga e apaga o aparelho
//   GET  /api/push?disparar=1  (Cron da Vercel a cada 5 min) → envia quem chegou no horário e ainda não recebeu hoje
// Guardamos só o endereço de entrega do aparelho, o fuso e os horários.
const webpush = require('web-push');
const { getDb, ensureSchema, alunoDoToken, cors, editalAtivo, diasAte } = require('./_lib');
const { filaDeCartoes } = require('./_revisao');
const { semRepetidas } = require('./_plano');

const TIPOS = ['estudo', 'revisao', 'sequencia', 'prova'];
const PADRAO = { estudo: '19:00', revisao: '07:00', sequencia: '21:00', prova: '08:00' };
// um lembrete por verbo (desligado até a pessoa ligar); só avisa se o verbo ainda não foi feito hoje
const VERBOS = {
  ouvir: { ic: '🎧', nome: 'Ouvir', faz: 'Ouça o podcast do assunto' },
  ler: { ic: '📘', nome: 'Ler', faz: 'Leia a teoria' },
  falar: { ic: '🗣️', nome: 'Falar', faz: 'Explique em voz alta' },
  digitar: { ic: '⌨️', nome: 'Digitar', faz: 'Complete de memória o trecho-chave' },
  escrever: { ic: '✍️', nome: 'Escrever', faz: 'Escreva o resumo' },
  raciocinar: { ic: '🧩', nome: 'Raciocinar', faz: 'Resolva as questões' },
  treinar: { ic: '🃏', nome: 'Treinar', faz: 'Revise os flashcards' },
  perguntar: { ic: '💬', nome: 'Perguntar', faz: 'Tire uma dúvida com o Persi' }
};
const lerVerbos = i => { try { const o = JSON.parse(i.verbos || '{}'); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } };
const SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

function vapid() {
  if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY) return false;
  webpush.setVapidDetails('mailto:contato@persisteia.com.br', process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
  return true;
}

function agoraLocal(fuso) {
  let tz = fuso || 'America/Manaus';
  try { new Intl.DateTimeFormat('pt-BR', { timeZone: tz }); } catch (e) { tz = 'America/Manaus'; }
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23'
  }).formatToParts(new Date()).map(x => [x.type, x.value]));
  const dias = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return { tz, data: `${p.year}-${p.month}-${p.day}`, hora: `${p.hour}:${p.minute}`, semana: dias[p.weekday] };
}
// data local (AAAA-MM-DD) de um instante ISO
function dataLocal(iso, tz) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
}
function menosDias(data, n) {
  const d = new Date(data + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10);
}
const horaOk = h => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(h || ''));
const curto = (t, n) => { t = String(t || ''); return t.length > n ? t.slice(0, n - 1) + '…' : t; };

// ---------- o que cada lembrete diz (dados do próprio aluno) ----------

async function msgEstudo(db, i, a) {
  // só o edital em estudo: com o mesmo edital cadastrado duas vezes, o lembrete contava em dobro
  const ed = await editalAtivo(db, i.aluno_id).catch(() => null);
  if (ed && diasAte(ed.data_prova) === 0) return null;   // dia da prova não tem aula
  const r = await db.execute({
    sql: `SELECT c.id, c.topico_id, c.parte, t.nome, d.nome AS disc, c.status FROM cronograma c JOIN topicos t ON t.id = c.topico_id
          JOIN disciplinas d ON d.id = t.disciplina_id
          WHERE c.aluno_id = ? AND c.edital_id = ? AND c.data = ? ORDER BY c.ordem LIMIT 30`, args: [i.aluno_id, ed ? ed.id : '', a.data] });
  const pend = semRepetidas(r.rows).filter(x => x.status !== 'concluido');
  if (r.rows.length && !pend.length) return null;  // já estudou o assunto do dia
  const x = pend[0];
  return {
    title: '⏰ Hora de estudar',
    body: x ? `Hoje: ${curto(x.nome, 90)} (${curto(x.disc, 40)}).` + (pend.length > 1 ? ` E mais ${pend.length - 1}.` : '') + '\nToque para abrir o estudo em cartões.'
            : 'Seu plano de hoje está pronto. Toque para continuar de onde parou.',
    url: '/?app=1#estudo', tag: 'persisteia-estudo-' + a.data
  };
}

async function msgRevisao(db, i, a) {
  // só o edital em estudo, como na tela Hoje
  const ed = await editalAtivo(db, i.aluno_id).catch(() => null), edId = ed ? ed.id : null;
  const [fc, er, rv] = await Promise.all([
    filaDeCartoes(db, i.aluno_id, edId),
    db.execute({ sql: 'SELECT COUNT(*) AS n FROM erros WHERE aluno_id = ? AND dominado = 0 AND proxima <= ? AND (edital_id = ? OR edital_id IS NULL OR ? IS NULL)', args: [i.aluno_id, a.data, edId, edId] }).catch(() => ({ rows: [{ n: 0 }] })),
    db.execute({ sql: 'SELECT COUNT(*) AS n FROM revisoes WHERE aluno_id = ? AND proxima <= ? AND (edital_id = ? OR ? IS NULL)', args: [i.aluno_id, a.data, edId, edId] }).catch(() => ({ rows: [{ n: 0 }] }))
  ]);
  const nfc = fc.devidos.length, ner = Number(er.rows[0].n), nrv = Number(rv.rows[0].n);
  if (!nfc && !ner && !nrv) return null;  // nada vence hoje: não incomoda
  const partes = [];
  if (nrv) partes.push(nrv + (nrv === 1 ? ' assunto para relembrar' : ' assuntos para relembrar'));
  if (ner) partes.push(ner + (ner === 1 ? ' erro do caderno' : ' erros do caderno'));
  if (nfc) partes.push(nfc + (nfc === 1 ? ' cartão vencido' : ' cartões vencidos'));
  return { title: '🔁 Revisões do dia', body: partes.join(' · ') + '.\nPoucos minutos agora evitam o esquecimento.',
    url: '/?app=1#estudo-revisao', tag: 'persisteia-revisao-' + a.data };
}

async function msgSequencia(db, i, a) {
  const r = await db.execute({ sql: 'SELECT criado_em FROM eventos WHERE aluno_id = ? AND criado_em >= ? ORDER BY criado_em DESC LIMIT 400',
    args: [i.aluno_id, new Date(Date.now() - 62 * 86400000).toISOString()] });
  const dias = new Set(r.rows.map(x => dataLocal(x.criado_em, a.tz)));
  if (dias.has(a.data)) return null;  // já estudou hoje
  let seq = 0;
  while (dias.has(menosDias(a.data, seq + 1))) seq++;
  return {
    title: seq >= 2 ? `🔥 ${seq} dias seguidos: não quebre agora` : '🔥 Ainda dá tempo hoje',
    body: seq >= 2 ? 'Dez minutos de revisão já contam. Sua sequência continua amanhã.' : 'Um assunto curto ou uma revisão rápida já começa uma sequência.',
    url: '/?app=1#estudo', tag: 'persisteia-sequencia-' + a.data
  };
}

async function msgProva(db, i, a) {
  // a mesma data e a mesma conta das telas (ver editalAtivo e diasAte em _lib.js)
  const ed = await editalAtivo(db, i.aluno_id).catch(() => null);
  const n = ed ? diasAte(ed.data_prova) : null, titulo = (ed && ed.titulo) || '';
  if (n === null || n < 0) return null;
  const sem = Math.floor(n / 7);
  return {
    title: n === 0 ? '📅 A prova é hoje. Boa prova!' : `📅 Faltam ${n} ${n === 1 ? 'dia' : 'dias'} para a prova`,
    body: (titulo ? curto(titulo, 70) + '. ' : '') + (n === 0 ? 'Confie no que você construiu.' : sem >= 1 ? `São ${sem} ${sem === 1 ? 'semana' : 'semanas'}: veja quanto do edital já foi.` : 'Reta final: priorize revisões e questões.'),
    url: '/?app=1#evolucao', tag: 'persisteia-prova-' + a.data
  };
}
async function msgVerbo(db, i, a, v) {
  const V = VERBOS[v];
  const feito = await db.execute({ sql: "SELECT atualizado_em FROM progresso WHERE aluno_id = ? AND verbo = ? AND status = 'concluido' AND atualizado_em >= ?",
    args: [i.aluno_id, v, new Date(Date.now() - 36 * 3600000).toISOString()] });
  if (feito.rows.some(x => dataLocal(x.atualizado_em, a.tz) === a.data)) return null;  // já fez este verbo hoje
  const r = await db.execute({
    sql: `SELECT t.nome FROM cronograma c JOIN topicos t ON t.id = c.topico_id
          WHERE c.aluno_id = ? AND c.edital_id = (SELECT edital_ativo FROM config WHERE aluno_id = c.aluno_id)
            AND c.data = ? AND c.status <> 'concluido' ORDER BY c.ordem LIMIT 1`, args: [i.aluno_id, a.data] });
  const assunto = r.rows[0] ? r.rows[0].nome : '';
  return {
    title: `${V.ic} Hora de ${V.nome.toLowerCase()}`,
    body: `${V.faz}${assunto ? ' de hoje: ' + curto(assunto, 90) : ' do assunto de hoje'}.\nToque para abrir.`,
    url: '/?app=1#verbo-' + v, tag: 'persisteia-verbo-' + v + '-' + a.data
  };
}
// ---------- Leitura do dia (site, sem conta): o mesmo conteúdo de conteudo/diario.js ----------
let DIARIO = null;
function diario() {
  if (DIARIO) return DIARIO;
  try {
    const fs = require('fs'), path = require('path'), vm = require('vm');
    const src = fs.readFileSync(path.join(process.cwd(), 'conteudo', 'diario.js'), 'utf8');
    const ctx = { window: {} }; vm.createContext(ctx); vm.runInContext(src, ctx);
    DIARIO = ctx.window.PERSIS_DIARIO || null;
  } catch (e) { console.error('[push] diario', String(e).slice(0, 200)); }
  return DIARIO;
}
function msgLeitura(a) {
  const C = diario();
  const n = Math.round((Date.parse(a.data + 'T12:00:00Z') - Date.parse('2026-01-01T12:00:00Z')) / 86400000);
  const item = l => l[((n % l.length) + l.length) % l.length];
  if (!C || !C.leituras) return { title: '📖 Leitura do dia', body: 'Cinco minutos para estudar melhor hoje.', url: '/?leitura=1#leitura', tag: 'persisteia-leitura-' + a.data };
  const lt = item(C.leituras), tec = item(C.tecnicas || [{}]), cf = item(C.constituicao || [{}]);
  return {
    title: '📖 ' + curto(lt.tema, 70),
    body: curto(lt.eixo, 40) + ' · mais a técnica (' + curto(tec.nome || '', 40) + ') e ' + curto(cf.dispositivo || 'a Constituição do dia', 40) + '.\nToque para ler em cartões · 5 min.',
    url: '/?leitura=1#leitura', tag: 'persisteia-leitura-' + a.data
  };
}

const MSG = { estudo: msgEstudo, revisao: msgRevisao, sequencia: msgSequencia, prova: msgProva };

async function enviar(db, insc, msg) {
  try {
    await webpush.sendNotification({ endpoint: insc.endpoint, keys: { p256dh: insc.p256dh, auth: insc.auth } },
      JSON.stringify(msg), { TTL: 6 * 3600, urgency: 'normal' });
    return 'ok';
  } catch (e) {
    if (e.statusCode === 404 || e.statusCode === 410) {
      await db.execute({ sql: 'DELETE FROM inscricoes_push WHERE endpoint = ?', args: [insc.endpoint] });
      return 'removida';
    }
    return 'erro ' + (e.statusCode || e.message);
  }
}

function chamadaDoAgendamento(req) {
  const s = process.env.CRON_SECRET;
  if (s) return req.headers.authorization === `Bearer ${s}`;
  return /vercel-cron/i.test(req.headers['user-agent'] || '');
}

async function disparar(db) {
  const todas = (await db.execute('SELECT * FROM inscricoes_push')).rows;
  const resumo = { total: todas.length, enviadas: 0, removidas: 0, erros: 0, pulados: 0 };
  const tarefas = [];
  for (const i of todas) {
    const a = agoraLocal(i.fuso);
    for (const t of TIPOS) {
      if (!Number(i[t + '_on']) || !horaOk(i[t + '_hora']) || i[t + '_ultimo'] === a.data || a.hora < i[t + '_hora']) continue;
      if (t === 'prova' && Number(i.prova_dia ?? 1) !== a.semana) continue;
      tarefas.push({ i, a, t });
    }
    const vs = lerVerbos(i);
    for (const v of Object.keys(VERBOS)) {
      const c = vs[v];
      if (!c || !c.on || !horaOk(c.hora) || c.ultimo === a.data || a.hora < c.hora) continue;
      tarefas.push({ i, a, t: 'verbo:' + v });
    }
  }
  // lembrete da Leitura do dia (site, sem conta)
  const leit = (await db.execute('SELECT * FROM lembretes_leitura').catch(() => ({ rows: [] }))).rows;
  resumo.leitura = leit.length;
  for (let k = 0; k < leit.length; k += 25) {
    await Promise.all(leit.slice(k, k + 25).map(async i => {
      const a = agoraLocal(i.fuso);
      if (!horaOk(i.hora) || i.ultimo === a.data || a.hora < i.hora) return;
      const st = await enviar(db, i, msgLeitura(a));
      if (st === 'ok') { resumo.enviadas++; await db.execute({ sql: 'UPDATE lembretes_leitura SET ultimo = ? WHERE endpoint = ?', args: [a.data, i.endpoint] }); }
      else if (st === 'removida') { resumo.removidas++; await db.execute({ sql: 'DELETE FROM lembretes_leitura WHERE endpoint = ?', args: [i.endpoint] }); }
      else resumo.erros++;
    }));
  }
  const removidas = new Set();
  for (let k = 0; k < tarefas.length; k += 25) {
    await Promise.all(tarefas.slice(k, k + 25).map(async ({ i, a, t }) => {
      if (removidas.has(i.endpoint)) return;
      let msg = null;
      const verbo = t.startsWith('verbo:') ? t.slice(6) : null;
      const marcar = () => verbo
        ? db.execute({ sql: "UPDATE inscricoes_push SET verbos = json_set(COALESCE(verbos, '{}'), '$.' || ? || '.ultimo', ?) WHERE endpoint = ?", args: [verbo, a.data, i.endpoint] })
        : db.execute({ sql: `UPDATE inscricoes_push SET ${t}_ultimo = ? WHERE endpoint = ?`, args: [a.data, i.endpoint] });
      try { msg = verbo ? await msgVerbo(db, i, a, verbo) : await MSG[t](db, i, a); } catch (e) { console.error('[push]', t, String(e).slice(0, 200)); }
      // marca o dia mesmo sem mensagem (nada a revisar, já estudou): não tenta de novo a cada 5 min
      if (!msg) { resumo.pulados++; await marcar(); return; }
      const st = await enviar(db, i, msg);
      if (st === 'ok') { resumo.enviadas++; await marcar(); }
      else if (st === 'removida') { removidas.add(i.endpoint); resumo.removidas++; }
      else resumo.erros++;
    }));
  }
  return resumo;
}

module.exports = async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  const q = new URL(req.url, 'http://x').searchParams;
  await ensureSchema();
  const db = getDb();

  if (q.get('disparar')) {
    if (!chamadaDoAgendamento(req)) return res.status(401).json({ erro: 'Não autorizado' });
    if (!vapid()) return res.status(200).json({ erro: 'sem chaves VAPID' });
    return res.status(200).json(await disparar(db));
  }
  if (req.method === 'GET') {
    if (!process.env.VAPID_PUBLIC_KEY) return res.status(503).json({ erro: 'Notificações ainda não configuradas' });
    return res.status(200).json({ chave: process.env.VAPID_PUBLIC_KEY });
  }
  if (req.method !== 'POST') return res.status(405).json({ erro: 'Use GET ou POST' });

  let b = req.body || {};
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }

  // Leitura do dia no site: sem conta (guarda só o endereço do aparelho, o fuso e o horário)
  if (b.acao === 'leitura_salvar' || b.acao === 'leitura_apagar') {
    const ins = b.inscricao || {}, ep = String(ins.endpoint || ''), k = ins.keys || {};
    if (!/^https:\/\//.test(ep)) return res.status(400).json({ erro: 'Aparelho sem endereço de notificação' });
    if (b.acao === 'leitura_apagar') {
      await db.execute({ sql: 'DELETE FROM lembretes_leitura WHERE endpoint = ?', args: [ep] });
      return res.status(200).json({ ok: true });
    }
    if (!k.p256dh || !k.auth) return res.status(400).json({ erro: 'Inscrição incompleta' });
    const hora = horaOk(b.hora) ? b.hora : '07:00';
    const fz = agoraLocal(String(b.fuso || 'America/Manaus')).tz, a = agoraLocal(fz), agoraIso = new Date().toISOString();
    // horário que já passou hoje: começa amanhã (ligar à noite não dispara na hora)
    await db.execute({
      sql: `INSERT INTO lembretes_leitura (endpoint, p256dh, auth, fuso, hora, ultimo, criado_em, atualizado_em) VALUES (?,?,?,?,?,?,?,?)
            ON CONFLICT(endpoint) DO UPDATE SET p256dh=excluded.p256dh, auth=excluded.auth, fuso=excluded.fuso, hora=excluded.hora,
              ultimo=excluded.ultimo, atualizado_em=excluded.atualizado_em`,
      args: [ep, k.p256dh, k.auth, fz, hora, a.hora >= hora ? a.data : null, agoraIso, agoraIso]
    });
    if (vapid()) {
      await enviar(db, { endpoint: ep, p256dh: k.p256dh, auth: k.auth },
        { title: '🔔 Lembrete ligado', body: 'Todo dia às ' + hora + ' chega a Leitura do dia: uma ideia, uma técnica e a Constituição do dia.', url: '/?leitura=1#leitura', tag: 'persisteia-leitura-confirma' });
    }
    return res.status(200).json({ ok: true });
  }

  const aluno = await alunoDoToken(req);
  if (!aluno) return res.status(401).json({ erro: 'Entre na sua conta' });
  const insc = b.inscricao || {};
  const endpoint = String(insc.endpoint || '');
  if (!/^https:\/\//.test(endpoint)) return res.status(400).json({ erro: 'Aparelho sem endereço de notificação' });

  if (b.acao === 'apagar') {
    await db.execute({ sql: 'DELETE FROM inscricoes_push WHERE endpoint = ? AND aluno_id = ?', args: [endpoint, aluno.id] });
    return res.status(200).json({ ok: true });
  }

  if (b.acao === 'teste') {
    if (!vapid()) return res.status(503).json({ erro: 'Notificações ainda não configuradas' });
    const r = await db.execute({ sql: 'SELECT * FROM inscricoes_push WHERE endpoint = ? AND aluno_id = ?', args: [endpoint, aluno.id] });
    const i = r.rows[0];
    if (!i) return res.status(404).json({ erro: 'Ligue os lembretes primeiro' });
    let msg;
    if (b.confirmar) {
      const nomes = { estudo: '⏰ estudo', revisao: '🔁 revisões', sequencia: '🔥 sequência', prova: '📅 prova' };
      const vs = lerVerbos(i);
      const lista = TIPOS.filter(t => Number(i[t + '_on'])).map(t => nomes[t] + ' às ' + i[t + '_hora'] + (t === 'prova' ? ' (' + SEMANA[Number(i.prova_dia ?? 1)] + ')' : ''))
        .concat(Object.keys(VERBOS).filter(v => vs[v] && vs[v].on).map(v => VERBOS[v].ic + ' ' + VERBOS[v].nome.toLowerCase() + ' às ' + vs[v].hora));
      msg = { title: '🔔 Lembretes ligados', body: lista.join(' · ') + '.', url: '/?app=1#hoje', tag: 'persisteia-confirma' };
    } else {
      const a = agoraLocal(i.fuso);
      const tipo = TIPOS.includes(b.tipo) ? b.tipo : 'estudo';
      msg = await MSG[tipo](db, i, a) || { title: '🔔 Teste da PersisteIA', body: 'As notificações estão chegando neste aparelho.', url: '/?app=1#hoje', tag: 'persisteia-teste' };
      msg.tag += '-teste-' + Date.now();
    }
    const st = await enviar(db, i, msg);
    return st === 'ok' ? res.status(200).json({ ok: true }) : res.status(502).json({ erro: 'Não consegui entregar: ' + st });
  }

  // salvar: cria ou atualiza o aparelho com os horários de cada lembrete
  const keys = insc.keys || {};
  if (!keys.p256dh || !keys.auth) return res.status(400).json({ erro: 'Inscrição incompleta' });
  const fuso = agoraLocal(String(b.fuso || 'America/Manaus')).tz;
  const a = agoraLocal(fuso);
  const v = {};
  for (const t of TIPOS) {
    const c = b[t] || {};
    v[t + '_on'] = c.on === false ? 0 : 1;
    v[t + '_hora'] = horaOk(c.hora) ? c.hora : PADRAO[t];
  }
  const provaDia = Number.isInteger(Number((b.prova || {}).dia)) ? Math.max(0, Math.min(6, Number(b.prova.dia))) : 1;
  const ant = (await db.execute({ sql: 'SELECT * FROM inscricoes_push WHERE endpoint = ?', args: [endpoint] })).rows[0];
  // horário que já passou hoje conta como "já enviado hoje": ligar às 22h não dispara tudo de uma vez
  const ult = {};
  for (const t of TIPOS) {
    const mudou = !ant || ant[t + '_hora'] !== v[t + '_hora'] || !Number(ant[t + '_on']);
    ult[t] = (mudou && a.hora >= v[t + '_hora']) ? a.data : (ant ? ant[t + '_ultimo'] : null);
  }
  // verbos: mesma regra do "horário que já passou hoje"
  const vAnt = ant ? lerVerbos(ant) : {}, verbos = {};
  for (const vb of Object.keys(VERBOS)) {
    const c = (b.verbos || {})[vb] || {};
    if (!c.on || !horaOk(c.hora)) { if (vAnt[vb] && vAnt[vb].hora) verbos[vb] = { on: false, hora: horaOk(c.hora) ? c.hora : vAnt[vb].hora }; continue; }
    const p = vAnt[vb] || {}, mudou = !p.on || p.hora !== c.hora;
    verbos[vb] = { on: true, hora: c.hora, ultimo: (mudou && a.hora >= c.hora) ? a.data : (p.ultimo || null) };
  }
  const agoraIso = new Date().toISOString();
  await db.execute({
    sql: `INSERT INTO inscricoes_push (endpoint, aluno_id, p256dh, auth, fuso,
            estudo_on, estudo_hora, estudo_ultimo, revisao_on, revisao_hora, revisao_ultimo,
            sequencia_on, sequencia_hora, sequencia_ultimo, prova_on, prova_hora, prova_dia, prova_ultimo, verbos, criado_em, atualizado_em)
          VALUES (?,?,?,?,?, ?,?,?, ?,?,?, ?,?,?, ?,?,?,?, ?,?,?)
          ON CONFLICT(endpoint) DO UPDATE SET aluno_id=excluded.aluno_id, p256dh=excluded.p256dh, auth=excluded.auth, fuso=excluded.fuso,
            estudo_on=excluded.estudo_on, estudo_hora=excluded.estudo_hora, estudo_ultimo=excluded.estudo_ultimo,
            revisao_on=excluded.revisao_on, revisao_hora=excluded.revisao_hora, revisao_ultimo=excluded.revisao_ultimo,
            sequencia_on=excluded.sequencia_on, sequencia_hora=excluded.sequencia_hora, sequencia_ultimo=excluded.sequencia_ultimo,
            prova_on=excluded.prova_on, prova_hora=excluded.prova_hora, prova_dia=excluded.prova_dia, prova_ultimo=excluded.prova_ultimo,
            verbos=excluded.verbos, atualizado_em=excluded.atualizado_em`,
    args: [endpoint, aluno.id, keys.p256dh, keys.auth, fuso,
      v.estudo_on, v.estudo_hora, ult.estudo, v.revisao_on, v.revisao_hora, ult.revisao,
      v.sequencia_on, v.sequencia_hora, ult.sequencia, v.prova_on, v.prova_hora, provaDia, ult.prova, JSON.stringify(verbos),
      ant ? ant.criado_em : agoraIso, agoraIso]
  });
  return res.status(200).json({ ok: true });
};
