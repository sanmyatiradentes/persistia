// PersisteIA — utilitários compartilhados das funções serverless
// Banco: Turso (libSQL). Env: TURSO_DATABASE_URL, TURSO_AUTH_TOKEN.
// Sem as variáveis, usa um arquivo local (file:local.db) — útil só para teste.

const { createClient } = require('@libsql/client');
const crypto = require('crypto');
const { tituloDoEdital } = require('./_semelhanca');

let db = null;
let schemaOk = false;

function getDb() {
  if (!db) {
    const url = process.env.TURSO_DATABASE_URL || 'file:local.db';
    db = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN || undefined });
  }
  return db;
}

const DDL = [
  `CREATE TABLE IF NOT EXISTS alunos (
    id TEXT PRIMARY KEY, nome TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
    senha_hash TEXT NOT NULL, sal TEXT NOT NULL, criado_em TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sessoes (
    token TEXT PRIMARY KEY, aluno_id TEXT NOT NULL, criado_em TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS config (
    aluno_id TEXT PRIMARY KEY, data_prova TEXT, horas_dia REAL, dias_semana INTEGER,
    atualizado_em TEXT)`,
  `CREATE TABLE IF NOT EXISTS editais (
    id TEXT PRIMARY KEY, aluno_id TEXT NOT NULL, titulo TEXT, data_prova TEXT, criado_em TEXT)`,
  `CREATE TABLE IF NOT EXISTS disciplinas (
    id TEXT PRIMARY KEY, edital_id TEXT NOT NULL, nome TEXT NOT NULL, ordem INTEGER)`,
  `CREATE TABLE IF NOT EXISTS topicos (
    id TEXT PRIMARY KEY, disciplina_id TEXT NOT NULL, nome TEXT NOT NULL, ordem INTEGER)`,
  `CREATE TABLE IF NOT EXISTS eventos (
    id TEXT PRIMARY KEY, aluno_id TEXT NOT NULL, tipo TEXT NOT NULL,
    assunto TEXT, verbo TEXT, detalhe TEXT, criado_em TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS progresso (
    aluno_id TEXT NOT NULL, assunto TEXT NOT NULL, verbo TEXT NOT NULL,
    status TEXT NOT NULL, atualizado_em TEXT NOT NULL,
    PRIMARY KEY (aluno_id, assunto, verbo))`,
  `CREATE TABLE IF NOT EXISTS flashcards (
    id TEXT PRIMARY KEY, aluno_id TEXT NOT NULL, frente TEXT NOT NULL, verso TEXT NOT NULL,
    origem TEXT, intervalo_dias REAL NOT NULL DEFAULT 0,
    proxima_revisao TEXT NOT NULL, criado_em TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS cronograma (
    id TEXT PRIMARY KEY, aluno_id TEXT NOT NULL, topico_id TEXT NOT NULL,
    data TEXT NOT NULL, ordem INTEGER, status TEXT NOT NULL DEFAULT 'pendente')`,
  `CREATE TABLE IF NOT EXISTS conteudos (
    topico_id TEXT PRIMARY KEY, json TEXT NOT NULL, criado_em TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS assinaturas (
    aluno_id TEXT PRIMARY KEY, estado TEXT NOT NULL DEFAULT 'teste',
    inicio_teste TEXT, fim_teste TEXT, preapproval_id TEXT, valor REAL,
    proxima_cobranca TEXT, cortesia_ate TEXT, atualizado_em TEXT)`,
  // páginas públicas de assunto que a gestora tirou do ar (api/assuntos.js)
  `CREATE TABLE IF NOT EXISTS paginas_ocultas (slug TEXT PRIMARY KEY, criado_em TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sugestoes (
    id TEXT PRIMARY KEY, aluno_id TEXT NOT NULL, nome TEXT, email TEXT,
    texto TEXT NOT NULL, print TEXT, pagina TEXT,
    status TEXT NOT NULL DEFAULT 'nova', resposta TEXT,
    criado_em TEXT NOT NULL, respondido_em TEXT)`,
  // a sugestão virou conversa: cada resposta (do aluno ou da gestora) é uma linha.
  // A primeira mensagem continua sendo sugestoes.texto/print; a resposta antiga
  // (sugestoes.resposta) aparece como a primeira fala da gestora.
  `CREATE TABLE IF NOT EXISTS sugestao_mensagens (
    id TEXT PRIMARY KEY, sugestao_id TEXT NOT NULL, autor TEXT NOT NULL,
    autor_id TEXT, autor_nome TEXT, texto TEXT, print TEXT, criado_em TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS idx_sgmsg_sugestao ON sugestao_mensagens (sugestao_id, criado_em)`,
  // sininho do app: avisos para o aluno (resposta da gestora) e para a gestora (sugestão nova)
  `CREATE TABLE IF NOT EXISTS notificacoes (
    id TEXT PRIMARY KEY, aluno_id TEXT NOT NULL, tipo TEXT, titulo TEXT NOT NULL,
    texto TEXT, link TEXT, lida INTEGER NOT NULL DEFAULT 0, criado_em TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS idx_notif_aluno ON notificacoes (aluno_id, lida, criado_em)`,
  // um pagamento avulso só pode creditar dias uma vez, por mais avisos que cheguem
  `CREATE TABLE IF NOT EXISTS pagamentos (
    id TEXT PRIMARY KEY, aluno_id TEXT NOT NULL, meses INTEGER, valor REAL,
    meio TEXT, status TEXT, criado_em TEXT NOT NULL)`,
  // links de "esqueci minha senha": valem 24 h e só uma vez
  `CREATE TABLE IF NOT EXISTS tokens_senha (
    token TEXT PRIMARY KEY, aluno_id TEXT NOT NULL, expira_em TEXT NOT NULL,
    usado INTEGER NOT NULL DEFAULT 0, criado_em TEXT NOT NULL)`,
  // revisão espaçada de cada sessão estudada (assunto ou parte): etapa 0 → volta
  // em 1 dia; acertou ≥ 70% → sobe de etapa (7, 30, 60 dias); errou → recomeça
  `CREATE TABLE IF NOT EXISTS revisoes (
    aluno_id TEXT NOT NULL, edital_id TEXT, topico_id TEXT NOT NULL,
    parte INTEGER NOT NULL DEFAULT 1, partes INTEGER NOT NULL DEFAULT 1,
    etapa INTEGER NOT NULL DEFAULT 0, proxima TEXT NOT NULL,
    nota REAL, reforco INTEGER NOT NULL DEFAULT 0, feitas INTEGER NOT NULL DEFAULT 0,
    atualizado_em TEXT NOT NULL,
    PRIMARY KEY (aluno_id, topico_id, parte))`,
  // caderno de erros: cada questão errada volta até ser acertada duas vezes seguidas
  `CREATE TABLE IF NOT EXISTS erros (
    id TEXT PRIMARY KEY, aluno_id TEXT NOT NULL, edital_id TEXT, topico_id TEXT,
    parte INTEGER, partes INTEGER, chave TEXT NOT NULL, questao TEXT NOT NULL,
    acertos_seguidos INTEGER NOT NULL DEFAULT 0, vezes_errada INTEGER NOT NULL DEFAULT 1,
    proxima TEXT NOT NULL, dominado INTEGER NOT NULL DEFAULT 0,
    criado_em TEXT NOT NULL, atualizado_em TEXT NOT NULL,
    UNIQUE (aluno_id, chave))`,
  // questão que um aluno marcou como errada: sai para todos até a gestora restaurar
  `CREATE TABLE IF NOT EXISTS questoes_denunciadas (
    chave TEXT PRIMARY KEY, topico_id TEXT, enunciado TEXT, motivo TEXT, aluno_id TEXT,
    vezes INTEGER NOT NULL DEFAULT 1, restaurada INTEGER NOT NULL DEFAULT 0, criado_em TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS simulados (
    id TEXT PRIMARY KEY, aluno_id TEXT NOT NULL, edital_id TEXT, total INTEGER NOT NULL,
    respondidas INTEGER NOT NULL, acertos INTEGER NOT NULL, segundos INTEGER,
    detalhe TEXT, criado_em TEXT NOT NULL)`,
  // norma local (lei municipal/estadual): o que a aluna escolheu e o texto oficial enviado
  `CREATE TABLE IF NOT EXISTS normas_locais (
    topico_id TEXT PRIMARY KEY, aluno_id TEXT NOT NULL, modo TEXT NOT NULL,
    texto TEXT, origem TEXT, criado_em TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS duvidas (
    id TEXT PRIMARY KEY, aluno_id TEXT, assunto TEXT, pergunta TEXT NOT NULL,
    resposta TEXT NOT NULL, criado_em TEXT NOT NULL)`,
  // Biblioteca de Editais: o que o motor diário achou nas páginas oficiais das bancas
  `CREATE TABLE IF NOT EXISTS catalogo_editais (
    id TEXT PRIMARY KEY, banca TEXT NOT NULL, titulo TEXT NOT NULL, url TEXT NOT NULL,
    orgao TEXT, uf TEXT, escolaridade TEXT, area TEXT, situacao TEXT, inscricoes_ate TEXT,
    periodo TEXT, vagas TEXT, cargos TEXT, url_edital TEXT, urls_retificacao TEXT,
    cargos_edital TEXT, oculto INTEGER NOT NULL DEFAULT 0,
    detalhado_em TEXT, tentativas INTEGER NOT NULL DEFAULT 0,
    visto_em TEXT NOT NULL, criado_em TEXT NOT NULL)`,
  // programa já lido de um edital da biblioteca, por cargo: o próximo aluno começa sem IA
  `CREATE TABLE IF NOT EXISTS catalogo_estruturas (
    catalogo_id TEXT NOT NULL, cargo TEXT NOT NULL, titulo TEXT, data_prova TEXT, banca TEXT,
    disciplinas TEXT NOT NULL, usos INTEGER NOT NULL DEFAULT 0, criado_em TEXT NOT NULL,
    PRIMARY KEY (catalogo_id, cargo))`,
  `CREATE TABLE IF NOT EXISTS motor_execucoes (
    id TEXT PRIMARY KEY, inicio TEXT NOT NULL, fim TEXT, resumo TEXT)`,
  // voz natural dos cartões: quantas gravações novas cada aluno pediu no dia (teto de custo)
  `CREATE TABLE IF NOT EXISTS voz_uso (aluno_id TEXT NOT NULL, dia TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (aluno_id, dia))`,
  // lembretes por notificação: um registro por aparelho, cada lembrete com seu horário
  `CREATE TABLE IF NOT EXISTS inscricoes_push (
    endpoint TEXT PRIMARY KEY, aluno_id TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL,
    fuso TEXT, estudo_on INTEGER, estudo_hora TEXT, estudo_ultimo TEXT,
    revisao_on INTEGER, revisao_hora TEXT, revisao_ultimo TEXT,
    sequencia_on INTEGER, sequencia_hora TEXT, sequencia_ultimo TEXT,
    prova_on INTEGER, prova_hora TEXT, prova_dia INTEGER, prova_ultimo TEXT,
    verbos TEXT, criado_em TEXT, atualizado_em TEXT)`,
  // lembrete da Leitura do dia no site, sem conta (13/12/2026)
  `CREATE TABLE IF NOT EXISTS lembretes_leitura (
    endpoint TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL, fuso TEXT, hora TEXT, ultimo TEXT, criado_em TEXT, atualizado_em TEXT)`,
  // endereços que a Apple/Google invalidou: se o aparelho reenviar um deles, o app cria outro (31/12/2026)
  `CREATE TABLE IF NOT EXISTS push_mortas (endpoint TEXT PRIMARY KEY, motivo TEXT, em TEXT)`,
  // PDF de edital enviado pela gestora (banca que bloqueia até o Mac, ex.: Vunesp), em partes de ~1 MB
  `CREATE TABLE IF NOT EXISTS catalogo_pdfs (
    catalogo_id TEXT NOT NULL, parte INTEGER NOT NULL, total INTEGER NOT NULL, dados TEXT NOT NULL,
    criado_em TEXT NOT NULL, PRIMARY KEY (catalogo_id, parte))`
];

const MIGRACOES = [
  // lembrete de cada verbo: {ler:{on,hora,ultimo}, …}
  'ALTER TABLE inscricoes_push ADD COLUMN verbos TEXT',
  'ALTER TABLE editais ADD COLUMN banca TEXT',
  // formato da prova objetiva tirado do edital (ver _formato.js)
  'ALTER TABLE editais ADD COLUMN formato TEXT',
  'ALTER TABLE catalogo_editais ADD COLUMN formato TEXT',
  // bancas que recusam o servidor: a página do concurso chega pelo Mac (ver _catalogo.js, receberDoMac)
  'ALTER TABLE catalogo_editais ADD COLUMN pagina_cache TEXT',
  'ALTER TABLE catalogo_editais ADD COLUMN pagina_em TEXT',
  'ALTER TABLE config ADD COLUMN estilo_questao TEXT',
  // peso = horas de estudo que o tópico realmente exige (estimadas na leitura do edital)
  'ALTER TABLE topicos ADD COLUMN peso REAL',
  // um tópico grande vira várias sessões: parte 2 de 3, 1,5 h cada
  'ALTER TABLE cronograma ADD COLUMN parte INTEGER',
  'ALTER TABLE cronograma ADD COLUMN partes INTEGER',
  'ALTER TABLE cronograma ADD COLUMN horas REAL',
  // acesso comprado avulso (Pix, boleto, cartão à vista): vale até esta data
  'ALTER TABLE assinaturas ADD COLUMN acesso_ate TEXT',
  // de onde a pessoa veio na primeira visita (site, Google, anúncio, página de assunto)
  'ALTER TABLE alunos ADD COLUMN origem TEXT',
  'ALTER TABLE alunos ADD COLUMN telefone TEXT',
  // quando a confirmação da compra saiu por e-mail (vazio = ainda falta enviar)
  'ALTER TABLE pagamentos ADD COLUMN confirmacao_em TEXT',
  // ----- vários editais na mesma conta -----
  // Antes, cadastrar um edital novo APAGAVA o anterior e todo o cronograma
  // dele. Agora cada edital vive por conta própria: o aluno escolhe qual está
  // estudando (config.edital_ativo) e pode voltar para outro sem perder nada.
  'ALTER TABLE config ADD COLUMN edital_ativo TEXT',
  'ALTER TABLE editais ADD COLUMN cargo TEXT',
  'ALTER TABLE cronograma ADD COLUMN edital_id TEXT',
  // cada evento de estudo guarda o edital em que foi feito: a Evolução separa por edital
  'ALTER TABLE eventos ADD COLUMN edital_id TEXT',
  // ----- prioridade: o que mais cai na prova -----
  // incidencia = 0 a 10, o quanto o tópico costuma ser cobrado (estimado pela IA)
  // questoes   = quantas questões a prova tem daquela disciplina (dito pelo edital)
  'ALTER TABLE topicos ADD COLUMN incidencia REAL',
  'ALTER TABLE disciplinas ADD COLUMN questoes INTEGER',
  // 'prioridade' (o que mais cai primeiro) ou 'edital' (na ordem do documento)
  'ALTER TABLE config ADD COLUMN atrasadas TEXT',
  'ALTER TABLE config ADD COLUMN ordem_estudo TEXT'
  // A ligação dos cronogramas antigos ao edital saiu daqui em 24/12/2026: já não havia
  // nenhum sem edital, e ela lia o cronograma inteiro toda vez que o servidor acordava.
];

// Sem índice, cada consulta por aluno lê a tabela inteira, e o Turso conta cada linha
// lida (só o Painel lia 3,5 milhões por abertura). O limite é dividido com os outros sites.
const INDICES = [
  'CREATE INDEX IF NOT EXISTS idx_eventos_aluno_tipo ON eventos (aluno_id, tipo, criado_em)',
  'CREATE INDEX IF NOT EXISTS idx_eventos_aluno_data ON eventos (aluno_id, criado_em)',
  'CREATE INDEX IF NOT EXISTS idx_cronograma_aluno ON cronograma (aluno_id, edital_id, ordem)',
  'CREATE INDEX IF NOT EXISTS idx_topicos_disciplina ON topicos (disciplina_id)',
  'CREATE INDEX IF NOT EXISTS idx_disciplinas_edital ON disciplinas (edital_id)',
  'CREATE INDEX IF NOT EXISTS idx_editais_aluno ON editais (aluno_id, criado_em)',
  'CREATE INDEX IF NOT EXISTS idx_flashcards_aluno ON flashcards (aluno_id, proxima_revisao)'
];

async function ensureSchema() {
  if (schemaOk) return;
  const d = getDb();
  for (const sql of DDL) await d.execute(sql);
  for (const sql of MIGRACOES) { try { await d.execute(sql); } catch (_) { /* já existe */ } }
  // índice só acelera: se falhar, o site segue funcionando
  try { await d.batch(INDICES, 'write'); } catch (e) { console.warn('índices', String(e).slice(0, 200)); }
  schemaOk = true;
}

/**
 * Qual edital o aluno está estudando agora, com a DATA DA PROVA que vale.
 *
 * É o marcado em config.edital_ativo; se ele não existir mais (ou nunca foi
 * marcado, como nas contas antigas), vale o mais recente, e essa escolha fica
 * gravada, para todas as telas concordarem entre si.
 *
 * A data da prova tem UMA fonte: editais.data_prova do edital ativo. Ela já morou em
 * dois lugares (config e editais) e a mesma conta via "71 dias" numa tela e "15 dias"
 * em outra. config.data_prova agora é só espelho: quem muda a data chama
 * definirDataProva, que grava os dois. Conta antiga com as duas diferentes é
 * acertada aqui, na primeira leitura.
 */
const CAMPOS_EDITAL = 'id, titulo, data_prova, banca, cargo, formato, criado_em';
async function editalAtivo(db, alunoId) {
  const cfg = await db.execute({ sql: 'SELECT edital_ativo, data_prova FROM config WHERE aluno_id = ?', args: [alunoId] });
  const marcado = (cfg.rows[0] || {}).edital_ativo;
  let ed = null;
  if (marcado) {
    ed = (await db.execute({ sql: `SELECT ${CAMPOS_EDITAL} FROM editais WHERE id = ? AND aluno_id = ?`, args: [marcado, alunoId] })).rows[0] || null;
  }
  if (!ed) {
    ed = (await db.execute({ sql: `SELECT ${CAMPOS_EDITAL} FROM editais WHERE aluno_id = ? ORDER BY criado_em DESC LIMIT 1`, args: [alunoId] })).rows[0] || null;
    if (!ed) return null;
    await marcarEditalAtivo(db, alunoId, ed.id);
  }
  ed = Object.assign({}, ed);
  const doEdital = dataValida(ed.data_prova), daConfig = dataValida((cfg.rows[0] || {}).data_prova);
  let vale = doEdital;
  if (daConfig && daConfig !== doEdital) {
    // as telas principais usavam a da config (é a que a pessoa digitou em Minha conta);
    // só não vale quando ela sobrou de OUTRO edital da conta
    const deOutro = await db.execute({
      sql: 'SELECT 1 FROM editais WHERE aluno_id = ? AND id <> ? AND data_prova = ? LIMIT 1', args: [alunoId, ed.id, daConfig]
    });
    if (!deOutro.rows.length) vale = daConfig;
  }
  if (vale !== (ed.data_prova || null) || vale !== ((cfg.rows[0] || {}).data_prova || null)) {
    try { await definirDataProva(db, alunoId, ed.id, vale); } catch (e) { console.warn('data da prova', String(e).slice(0, 200)); }
  }
  ed.data_prova = vale;
  ed.titulo = tituloDoEdital(ed.titulo);     // todas as telas recebem daqui
  return ed;
}

// O único jeito de mudar a data da prova do edital em estudo.
async function definirDataProva(db, alunoId, editalId, data) {
  const d = dataValida(data);
  await db.batch([
    { sql: 'UPDATE editais SET data_prova = ? WHERE id = ? AND aluno_id = ?', args: [d, editalId, alunoId] },
    { sql: `INSERT INTO config (aluno_id, data_prova, atualizado_em) VALUES (?,?,?)
            ON CONFLICT(aluno_id) DO UPDATE SET data_prova = excluded.data_prova, atualizado_em = excluded.atualizado_em`,
      args: [alunoId, d, new Date().toISOString()] }
  ], 'write');
  return d;
}

async function marcarEditalAtivo(db, alunoId, editalId) {
  await db.execute({
    sql: `INSERT INTO config (aluno_id, edital_ativo, atualizado_em) VALUES (?,?,?)
          ON CONFLICT(aluno_id) DO UPDATE SET edital_ativo = excluded.edital_ativo,
                                              atualizado_em = excluded.atualizado_em`,
    args: [alunoId, editalId, new Date().toISOString()]
  });
}

// "2027-03-07" ou "07/03/2027" → "2027-03-07"; data que não existe (31/02) → null
function dataValida(v) {
  const t = String(v == null ? '' : v).trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) { m = t.match(/^(\d{2})[\/.-](\d{2})[\/.-](\d{4})/); if (m) m = [null, m[3], m[2], m[1]]; }
  if (!m) return null;
  const iso = `${m[1]}-${m[2]}-${m[3]}`, d = new Date(iso + 'T12:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0, 10) === iso ? iso : null;
}
// Dias de calendário de hoje (Manaus) até a data: 0 = é hoje, negativo = já passou.
function diasAte(data, hoje) {
  const d = dataValida(data);
  if (!d) return null;
  return Math.round((Date.parse(d + 'T12:00:00Z') - Date.parse((hoje || hojeLocal()) + 'T12:00:00Z')) / 86400000);
}

function agora() { return new Date().toISOString(); }
// O dia do estudo (AAAA-MM-DD) vira à meia-noite de Manaus. Em UTC virava às 20h:
// quem estudava à noite via o plano de amanhã como "hoje".
function diaLocal(quando) { return new Date(new Date(quando).getTime() - 4 * 3600000).toISOString().slice(0, 10); }
function hojeLocal() { return diaLocal(Date.now()); }
function emDias(n, base) {
  const d = base ? new Date(base) : new Date();
  d.setDate(d.getDate() + n);
  return d.toISOString();
}

// ----- assinatura -----
const TRIAL_DIAS = Number(process.env.TRIAL_DIAS) || 7;
const PRECO = Number(process.env.PRECO_MENSAL) || 59.9;

function admins() {
  return String(process.env.ADMIN_EMAILS || '')
    .split(',').map(e => e.trim().toLowerCase()).filter(Boolean);
}
function ehAdmin(email) {
  const lista = admins();
  return !!email && lista.includes(String(email).toLowerCase());
}

// Aviso por e-mail para a gestora (ADMIN_EMAILS): sugestão nova, edital que falhou.
// Nunca derruba quem chamou.
async function avisarGestora({ assunto, titulo, corpo, botao }) {
  const lista = admins();
  if (!lista.length) return { enviado: false, motivo: 'sem_admin' };
  try {
    return await require('./_email').enviarEmail({
      para: lista, assunto, titulo, corpo,
      botao: botao || { texto: 'Abrir o Painel', url: (process.env.SITE_URL || 'https://www.persisteia.com.br').replace(/\/$/, '') + '/#painel' },
      rodape: 'Aviso automático da PersisteIA para a gestora.'
    });
  } catch (e) { console.warn('aviso à gestora falhou', String(e).slice(0, 200)); return { enviado: false, motivo: 'erro' }; }
}

// O teste NÃO começa no cadastro: começa na primeira atividade de estudo
// concluída (ver iniciarTeste, chamado por /api/evento). Antes disso o aluno
// está "em teste, não iniciado" — fim_teste fica vazio e o acesso é liberado.
// Quem cadastrava e só voltava dias depois já chegava com o teste quase vencido.
// Para não deixar a porta aberta para sempre, o relógio dispara sozinho
// TESTE_ESPERA_MAX dias depois do cadastro, mesmo sem estudo.
const TESTE_ESPERA_MAX = Number(process.env.TESTE_ESPERA_MAX) || 14;

function somarDias(iso, n) {
  const d = new Date(iso);
  d.setDate(d.getDate() + n);
  return d.toISOString();
}
// Último instante possível do teste de quem ainda não começou a estudar.
function fimTesteLimite(criadoEm) {
  return criadoEm ? somarDias(criadoEm, TESTE_ESPERA_MAX + TRIAL_DIAS) : null;
}

// Dispara o relógio do teste na primeira atividade de estudo. Não faz nada se
// ele já estiver correndo, nem para assinante, cortesia ou teste reiniciado pela gestora.
async function iniciarTeste(alunoId) {
  const d = getDb();
  const r = await d.execute({
    sql: `SELECT s.estado, s.fim_teste, a.criado_em FROM assinaturas s
          JOIN alunos a ON a.id = s.aluno_id WHERE s.aluno_id = ?`,
    args: [alunoId]
  });
  const s = r.rows[0];
  if (!s || s.estado !== 'teste' || s.fim_teste) return;
  const limite = fimTesteLimite(s.criado_em);
  let fim = emDias(TRIAL_DIAS);
  if (limite && limite < fim) fim = limite;
  await d.execute({
    sql: `UPDATE assinaturas SET inicio_teste = ?, fim_teste = ?, atualizado_em = ?
          WHERE aluno_id = ? AND estado = 'teste' AND fim_teste IS NULL`,
    args: [agora(), fim, agora(), alunoId]
  });
}

// Estado de acesso do aluno. Admin e cortesia nunca são bloqueados.
async function acessoDoAluno(aluno) {
  const d = getDb();
  const sel = `SELECT s.*, a.criado_em AS aluno_criado_em FROM assinaturas s
               JOIN alunos a ON a.id = s.aluno_id WHERE s.aluno_id = ?`;
  let r = await d.execute({ sql: sel, args: [aluno.id] });
  if (!r.rows.length) {
    await d.execute({
      sql: `INSERT INTO assinaturas (aluno_id, estado, inicio_teste, fim_teste, valor, atualizado_em)
            VALUES (?,?,?,?,?,?) ON CONFLICT(aluno_id) DO NOTHING`,
      args: [aluno.id, 'teste', null, null, PRECO, agora()]
    });
    r = await d.execute({ sql: sel, args: [aluno.id] });
  }
  const a = r.rows[0];
  const hoje = agora();
  const admin = ehAdmin(aluno.email);
  const cortesia = a.cortesia_ate && a.cortesia_ate > hoje;
  const naoIniciado = a.estado === 'teste' && !a.fim_teste;
  const limite = naoIniciado ? fimTesteLimite(a.aluno_criado_em) : null;
  const emTeste = a.estado === 'teste' && (naoIniciado ? (!limite || limite > hoje) : a.fim_teste > hoje);
  const ativa = a.estado === 'ativa';
  const bloqueado = a.estado === 'bloqueada';
  // Quem cancela não perde o que já pagou: segue com acesso até a data da
  // próxima cobrança que não vai mais acontecer.
  const encerrando = a.estado === 'cancelada' && a.proxima_cobranca && a.proxima_cobranca > hoje;
  // acesso pago avulso (Pix e afins): vale sozinho, sem depender do estado
  const avulso = a.acesso_ate && a.acesso_ate > hoje;

  let estado = 'expirado';
  if (bloqueado && !admin) estado = 'bloqueada';
  else if (admin) estado = 'admin';
  else if (ativa) estado = 'ativa';
  else if (avulso) estado = 'avulso';
  else if (encerrando) estado = 'encerrando';
  else if (cortesia) estado = 'cortesia';
  else if (emTeste) estado = 'teste';

  const fim = estado === 'cortesia' ? a.cortesia_ate : (estado === 'avulso' ? a.acesso_ate : a.fim_teste);
  let dias = fim ? Math.max(0, Math.ceil((new Date(fim) - new Date()) / 86400000)) : null;
  if (estado === 'teste' && naoIniciado) {
    dias = TRIAL_DIAS;
    if (limite) dias = Math.min(dias, Math.max(0, Math.ceil((new Date(limite) - new Date()) / 86400000)));
  }

  return {
    estado,
    estado_bruto: a.estado || null,
    liberado: estado !== 'expirado' && estado !== 'bloqueada',
    dias_restantes: (estado === 'teste' || estado === 'cortesia' || estado === 'avulso') ? dias : null,
    teste_iniciado: estado === 'teste' ? !naoIniciado : null,
    acesso_ate: a.acesso_ate || null,
    fim_teste: a.fim_teste || null,
    proxima_cobranca: a.proxima_cobranca || null,
    preapproval_id: a.preapproval_id || null,
    valor: Number(a.valor) || PRECO,
    admin
  };
}
// ----- pagamento avulso (Pix, boleto, cartão à vista) -----
// Assinatura recorrente só existe em cartão de crédito, e boa parte dos
// candidatos não tem um. Aqui o aluno compra um período fechado e o acesso vale
// até a data comprada — sem cobrança automática e sem nada para cancelar depois.
//
// Quanto mais meses, mais barato o mês — e o desconto é escolhido para que o
// preço mensal caia em número redondo, que é o que o candidato compara:
//   1 mês  → 59,90/mês        3 meses → 53,90/mês  (-10%)
//   6 meses → 49,90/mês (-17%)   1 ano → 44,90/mês (-25%)
// PACOTES_AVULSOS sobrescreve tudo, no formato "meses:preço" separado por vírgula:
//   PACOTES_AVULSOS="1:59.90,3:161.70,6:299.40,12:538.80"
const MENSAL_POR_PACOTE = { 1: 1, 3: 0.90, 6: 0.8333, 12: 0.75 };

function pacotesAvulsos() {
  const bruto = String(process.env.PACOTES_AVULSOS || '').trim();
  if (bruto) {
    const lista = bruto.split(',').map(p => {
      const [m, v] = p.split(':');
      return { meses: Number(String(m).trim()), valor: Math.round(Number(String(v).trim()) * 100) / 100 };
    }).filter(p => p.meses > 0 && p.valor > 0);
    if (lista.length) return lista.sort((a, b) => a.meses - b.meses);
  }
  return [1, 3, 6, 12].map(m => {
    // arredonda o mês para terminar em ,90 — preço que se lê de relance
    const mes = Math.round(PRECO * (MENSAL_POR_PACOTE[m] || 1) - 0.9) + 0.9;
    return { meses: m, valor: Math.round(mes * m * 100) / 100 };
  });
}

function pacotePorMeses(meses) {
  return pacotesAvulsos().find(p => p.meses === Number(meses)) || null;
}

/**
 * Credita dias de acesso a partir de um pagamento aprovado, uma única vez.
 * Se o aluno ainda tem acesso, os dias somam ao fim do período atual — quem
 * paga adiantado não perde o que já tinha.
 */
function dataBr(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? m[3] + '/' + m[2] + '/' + m[1] : '';
}

// Confirmação de compra por e-mail. É aviso da própria compra, não propaganda, e
// falhar aqui nunca desfaz o pagamento: quem pagou continua com o acesso.
async function emailDeCompra(alunoId, { titulo, assunto, detalhe }) {
  try {
    const r = await getDb().execute({ sql: 'SELECT nome, email FROM alunos WHERE id = ?', args: [alunoId] });
    const a = r.rows[0];
    if (!a || !a.email) return { enviado: false, motivo: 'sem_destinatario' };
    const nome = String(a.nome || '').trim().split(' ')[0].replace(/[<>&"]/g, '');
    const envio = await require('./_email').enviarEmail({
      para: a.email, assunto, titulo,
      texto: `Oi${nome ? ', ' + nome : ''}! Recebemos o seu pagamento, obrigada pela confiança. ${String(detalhe).replace(/<\/?b>/g, '')} Qualquer dúvida, é só responder este e-mail ou chamar no WhatsApp.`,
      corpo: `<p style="margin:0 0 14px">Oi${nome ? ', ' + nome : ''}! Recebemos o seu pagamento, obrigada pela confiança.</p>
              <p style="margin:0 0 14px">${detalhe}</p>
              <p style="margin:0">Qualquer dúvida, é só responder este e-mail ou chamar no WhatsApp.</p>`,
      botao: { texto: 'Continuar estudando', url: (process.env.SITE_URL || 'https://www.persisteia.com.br').replace(/\/$/, '') },
      rodape: 'Este e-mail confirma a sua compra na PersisteIA. O comprovante do pagamento fica no Mercado Pago. Garantia de 7 dias: se pedir em até 7 dias da compra, respondendo este e-mail, devolvemos todo o valor.'
    });
    if (!envio.enviado) console.warn('email de compra não saiu', envio.motivo);
    return envio;
  } catch (e) {
    console.warn('email de compra falhou', String(e).slice(0, 200));
    return { enviado: false, motivo: 'erro' };
  }
}

// Manda a confirmação de um pagamento uma única vez: quem marca primeiro envia.
// Se o envio falhar, a marca sai e a próxima conferência tenta de novo.
async function confirmarPagamento(pagamentoId) {
  const d = getDb(), pid = String(pagamentoId);
  const marca = await d.execute({
    sql: 'UPDATE pagamentos SET confirmacao_em = ? WHERE id = ? AND confirmacao_em IS NULL',
    args: [agora(), pid]
  });
  if (!marca.rowsAffected) return { enviado: false, motivo: 'ja_confirmado' };
  const r = await d.execute({
    sql: `SELECT p.aluno_id, p.meses, p.valor, s.acesso_ate FROM pagamentos p
          LEFT JOIN assinaturas s ON s.aluno_id = p.aluno_id WHERE p.id = ?`,
    args: [pid]
  });
  const p = r.rows[0];
  const reais = Number(p.valor) ? ' de R$ ' + Number(p.valor).toFixed(2).replace('.', ',') : '';
  const envio = await emailDeCompra(p.aluno_id, {
    assunto: 'Pagamento confirmado: seu acesso à PersisteIA está liberado',
    titulo: 'Pagamento confirmado',
    detalhe: `O pagamento${reais} foi aprovado e o seu acesso está liberado por <b>${Number(p.meses)} ${Number(p.meses) === 1 ? 'mês' : 'meses'}</b>, até <b>${dataBr(p.acesso_ate)}</b>. Não há renovação automática.`
  });
  if (!envio.enviado) await d.execute({ sql: 'UPDATE pagamentos SET confirmacao_em = NULL WHERE id = ?', args: [pid] });
  return envio;
}

// compras por período que ainda não receberam a confirmação
async function confirmarPendentes() {
  const r = await getDb().execute("SELECT id FROM pagamentos WHERE meses IS NOT NULL AND confirmacao_em IS NULL AND status = 'aprovado'");
  let enviados = 0;
  for (const x of r.rows) if ((await confirmarPagamento(x.id)).enviado) enviados++;
  return enviados;
}

async function creditarAcesso(pagamentoId, alunoId, meses, valor, meio) {
  const d = getDb();
  const ja = await d.execute({ sql: 'SELECT id FROM pagamentos WHERE id = ?', args: [String(pagamentoId)] });
  if (ja.rows.length) return { creditado: false, motivo: 'ja_creditado' };

  const r = await d.execute({ sql: 'SELECT acesso_ate FROM assinaturas WHERE aluno_id = ?', args: [alunoId] });
  if (!r.rows.length) return { creditado: false, motivo: 'aluno_sem_assinatura' };

  const atual = r.rows[0].acesso_ate;
  const base = (atual && atual > agora()) ? atual : agora();
  const ate = emDias(Math.round(Number(meses) * 30), base);

  await d.execute({
    sql: `INSERT INTO pagamentos (id, aluno_id, meses, valor, meio, status, criado_em) VALUES (?,?,?,?,?,?,?)`,
    args: [String(pagamentoId), alunoId, Number(meses), Number(valor) || null, meio || null, 'aprovado', agora()]
  });
  await d.execute({
    sql: 'UPDATE assinaturas SET acesso_ate = ?, atualizado_em = ? WHERE aluno_id = ?',
    args: [ate, agora(), alunoId]
  });
  await confirmarPagamento(pagamentoId);
  await require('./_acompanha').registrar({ cliente_id: alunoId, tipo: 'pagamento', detalhe: { meses: Number(meses), meio: meio || null } });
  return { creditado: true, acesso_ate: ate };
}

function id() { return crypto.randomUUID(); }

function hashSenha(senha, sal) {
  return crypto.scryptSync(String(senha), sal, 32).toString('hex');
}

async function alunoDoToken(req) {
  const h = req.headers['authorization'] || '';
  const token = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
  if (!token) return null;
  await ensureSchema();
  const r = await getDb().execute({
    sql: `SELECT a.id, a.nome, a.email FROM sessoes s JOIN alunos a ON a.id = s.aluno_id WHERE s.token = ?`,
    args: [token]
  });
  return r.rows[0] || null;
}

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
}

// Modelos por tarefa:
//   GEMINI_MODEL       → qualidade (edital e conteúdo, gerados uma vez e cacheados)
//   GEMINI_MODEL_LEVE  → volume (Persi tira-dúvidas, muitas chamadas por aluno)
// Para economizar ao máximo, basta apontar os dois para o mesmo modelo lite.
const MODELO_PADRAO = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
const MODELO_LEVE = process.env.GEMINI_MODEL_LEVE || 'gemini-2.5-flash-lite';

const espera = ms => new Promise(r => setTimeout(r, ms));

// Fila de modelos: se o primeiro estiver sobrecarregado, tentamos o seguinte.
// GEMINI_MODELOS_RESERVA permite acrescentar outros sem mexer no código.
function filaDeModelos(modelo) {
  const primeiro = modelo || MODELO_PADRAO;
  const reserva = String(process.env.GEMINI_MODELOS_RESERVA || '')
    .split(',').map(m => m.trim()).filter(Boolean);
  // 2.0-flash foi desligado pelo Google em 01/06/2026; 2.5-flash desvia para 3.5-flash-lite desde 01/12/2026
  const padrao = [MODELO_PADRAO, MODELO_LEVE, 'gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.1-flash-lite'];
  const fila = [primeiro, ...reserva, ...padrao];
  return fila.filter((m, i) => m && fila.indexOf(m) === i);
}

// Erros que passam com o tempo (sobrecarga, limite momentâneo, queda de rede)
// merecem outra tentativa; erro de chave ou de pedido malfeito, não.
function ehPassageiro(status, msg) {
  if (status === 429 || status === 408 || (status >= 500 && status <= 599)) return true;
  if (status) return false;
  return /fetch failed|network|timeout|demorou demais|socket|ECONN|EAI_AGAIN|aborted|vazia|incompleta/i.test(String(msg || ''));
}

function corpoGemini(systemText, partes, jsonSchema, op) {
  const body = {
    systemInstruction: { parts: [{ text: systemText }] },
    contents: [{ role: 'user', parts: partes }],
    generationConfig: {
      temperature: 0.3,
      maxOutputTokens: Number(process.env.GEMINI_MAX_TOKENS) || 24576,
      // o raciocínio interno do 2.5 gasta o mesmo orçamento da resposta e é o que
      // vinha cortando o texto no meio da frase; aqui ele fica desligado por padrão
      thinkingConfig: { thinkingBudget: (op && op.raciocinio) || Number(process.env.GEMINI_THINKING || 0) }
    }
  };
  // com raciocínio ligado, o orçamento de resposta cresce junto (o pensar gasta dele)
  if (op && op.raciocinio) body.generationConfig.maxOutputTokens += op.raciocinio;
  if (jsonSchema) {
    body.generationConfig.responseMimeType = 'application/json';
    body.generationConfig.responseSchema = jsonSchema;
  }
  return body;
}

async function umaChamada(model, body, key, op) {
  // Uma única chamada não pode consumir todo o tempo da função no servidor:
  // se passar disso, cortamos nós mesmos e tentamos de novo (ou no outro modelo).
  const limite = (op && op.timeoutMs) || Number(process.env.GEMINI_TIMEOUT_MS) || 38000;
  const corte = new AbortController();
  const alarme = setTimeout(() => corte.abort(), limite);
  let r;
  try {
    r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: corte.signal }
    );
  } catch (e) {
    clearTimeout(alarme);
    if (e && e.name === 'AbortError') throw new Error('O modelo demorou demais para responder (timeout)');
    throw e;
  }
  clearTimeout(alarme);
  if (!r.ok) {
    const e = new Error('Gemini HTTP ' + r.status + ': ' + (await r.text()).slice(0, 200));
    e.status = r.status;
    throw e;
  }
  const data = await r.json();
  const cand = (data.candidates || [])[0] || {};
  const text = (cand.content || {}).parts?.map(p => p.text).join('') || '';
  if (!text) throw new Error('Resposta vazia do modelo');
  // MAX_TOKENS = veio pela metade. Melhor tentar de novo do que gravar no cache
  // um texto que morre no meio da frase.
  if (cand.finishReason && cand.finishReason !== 'STOP') {
    throw new Error('Resposta incompleta do modelo (' + cand.finishReason + ')');
  }
  return text;
}

// Núcleo com paciência: para cada modelo da fila, tenta algumas vezes com
// intervalos crescentes. Sobrecarga do Google deixa de virar erro na tela do
// aluno — ele só espera alguns segundos a mais.
async function geminiComPaciencia(systemText, partes, jsonSchema, modelo, op) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('GEMINI_API_KEY não configurada');
  let body = corpoGemini(systemText, partes, jsonSchema, op);
  const modelos = filaDeModelos(modelo);
  const tentativasPorModelo = Math.max(1, Number(process.env.GEMINI_TENTATIVAS) || 3);
  const pausas = [700, 1800, 4000, 7000];
  // A função tem tempo limitado no servidor: insistir além disso derruba tudo.
  const limite = Date.now() + ((op && op.orcamentoMs) || Number(process.env.GEMINI_ORCAMENTO_MS) || 50000);
  let ultimo = null;

  for (let m = 0; m < modelos.length; m++) {
    let semRaciocinio = false;
    for (let t = 0; t < tentativasPorModelo; t++) {
      try {
        return await umaChamada(modelos[m], body, key, op);
      } catch (e) {
        ultimo = e;
        console.error('[gemini]', modelos[m], String(e && e.message || e).slice(0, 300));
        // modelo novo (família 3) recusa thinkingBudget: manda sem a configuração de raciocínio
        if (e.status === 400 && /thinking/i.test(e.message) && !semRaciocinio) {
          semRaciocinio = true;
          body = { ...body, generationConfig: { ...body.generationConfig } };
          delete body.generationConfig.thinkingConfig;
          t--; continue;
        }
        // modelo desligado/inexistente ou que não aceita o pedido: passa para o próximo da fila
        if ((e.status === 404 || e.status === 400) && m < modelos.length - 1 && /model|not found|not supported|unsupported|thinking/i.test(e.message)) break;
        if (!ehPassageiro(e.status, e.message)) throw e; // chave inválida, pedido malfeito
        const ultimaChance = (m === modelos.length - 1) && (t === tentativasPorModelo - 1);
        const pausa = pausas[Math.min(t, pausas.length - 1)] * (e.status === 429 ? 2 : 1)
                    + Math.floor(Math.random() * 400); // jitter: evita repetir o mesmo instante
        if (ultimaChance || Date.now() + pausa > limite) throw e;
        await espera(pausa);
      }
    }
  }
  throw ultimo || new Error('Falha ao chamar o modelo');
}

// Traduz a falha da IA para algo que o aluno entenda, e devolve 503 quando o
// problema é fila do Google — assim o aplicativo sabe que vale tentar de novo.
function falhaIA(e, mensagemPadrao) {
  const msg = String((e && e.message) || e || '');
  console.error('[falhaIA]', mensagemPadrao, '|', msg.slice(0, 400));
  const congestionado = ehPassageiro(e && e.status, msg);
  if (congestionado) {
    return {
      status: 503,
      corpo: {
        erro: 'A IA está com muita procura neste momento',
        congestionado: true,
        detalhe: 'Tentei algumas vezes automaticamente. É passageiro — em alguns minutos costuma voltar.'
      }
    };
  }
  return { status: 500, corpo: { erro: mensagemPadrao, detalhe: msg.slice(0, 200) } };
}

async function chamarGeminiPartes(systemText, partes, jsonSchema, modelo) {
  return geminiComPaciencia(systemText, partes, jsonSchema, modelo);
}

// op (opcional): { raciocinio: tokens de pensamento, timeoutMs, orcamentoMs }
async function chamarGemini(systemText, userText, jsonSchema, modelo, op) {
  return geminiComPaciencia(systemText, [{ text: userText }], jsonSchema, modelo, op);
}

module.exports = { getDb, ensureSchema, agora, emDias, id, hashSenha, alunoDoToken, cors, chamarGemini, chamarGeminiPartes, falhaIA, MODELO_PADRAO, MODELO_LEVE, acessoDoAluno, iniciarTeste, fimTesteLimite, ehAdmin, avisarGestora, TRIAL_DIAS, PRECO, pacotesAvulsos, pacotePorMeses, creditarAcesso, emailDeCompra, confirmarPendentes, dataBr, editalAtivo, marcarEditalAtivo, definirDataProva, dataValida, diasAte, hojeLocal, diaLocal };
