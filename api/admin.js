// Painel da gestora. Só responde a e-mails listados em ADMIN_EMAILS.
// GET                                   → métricas + lista de alunos
// POST {aluno_id, acao:'cortesia', dias} → libera acesso sem cobrança
// POST {aluno_id, acao:'bloquear'|'liberar'}
// POST {aluno_id, acao:'resetar_teste', dias}
// POST {aluno_id, acao:'editar', nome?, email?}
// POST {aluno_id, acao:'nova_senha'}            → manda o link de nova senha
// POST {aluno_id, acao:'senha_provisoria'}      → define uma senha na hora e devolve para repassar
// POST {acao:'avisar', assunto, mensagem, para} → aviso por e-mail (todos ou um grupo)
// POST {acao:'testar_email', para?}             → confere se o Resend está ligado
const { getDb, ensureSchema, agora, emDias, alunoDoToken, cors, ehAdmin, hashSenha, PRECO, TRIAL_DIAS, fimTesteLimite, confirmarPendentes, editalAtivo } = require('./_lib');
const { semRepetidas, marcarPedacos, totaisDosAlunos } = require('./_plano');
const { distinguir } = require('./_partes');
const { assuntosRepetidos } = require('./_repetidos');
const { semRepetidosNaAula, tituloDoEdital } = require('./_semelhanca');
const { funil, umaPorAssunto, umaPorQuestao } = require('./_painel');
const { enviarEmail, remetente, remetenteProprio } = require('./_email');
const crypto = require('crypto');
const { conferirMercadoPago } = require('./_mp');

function siteUrl(req) {
  if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/$/, '');
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'persisteia.com.br';
  return 'https://' + host;
}

// um item do Painel pode juntar cópias da mesma aula
const chavesDe = b => (Array.isArray(b.chaves) && b.chaves.length ? b.chaves.slice(0, 100) : [b.chave]).map(x => String(x || '')).filter(Boolean);

module.exports = async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  await ensureSchema();
  const aluno = await alunoDoToken(req);
  if (!aluno) return res.status(401).json({ erro: 'Entre na sua conta' });
  if (!ehAdmin(aluno.email)) return res.status(403).json({ erro: 'Área restrita' });
  const db = getDb();

  try {
    if (req.method === 'POST' && (req.body || {}).acao === 'restaurar_questao') {
      // a mesma questão denunciada em cópias da aula é um item só no Painel: volta em todas
      for (const ch of chavesDe(req.body)) await db.execute({ sql: 'UPDATE questoes_denunciadas SET restaurada = 1 WHERE chave = ?', args: [ch] });
      return res.status(200).json({ ok: true });
    }
    // aula com frase apontada: apaga o conteúdo guardado; a próxima abertura escreve de novo
    if (req.method === 'POST' && (req.body || {}).acao === 'refazer_aula') {
      const chaves = chavesDe(req.body);
      if (!chaves.length) return res.status(400).json({ erro: 'chave é obrigatória' });
      for (const ch of chaves) {
        await db.execute({ sql: 'DELETE FROM conteudos WHERE topico_id = ? OR topico_id LIKE ?', args: [ch, ch + '::%'] });
        try { await db.execute({ sql: 'DELETE FROM audios WHERE topico_id = ?', args: [ch] }); } catch (_) {}
      }
      return res.status(200).json({ ok: true });
    }
    // conserta agora as aulas com aviso, sem esperar o aluno abrir (6 por vez: limite de 60 s)
    if (req.method === 'POST' && (req.body || {}).acao === 'consertar_aulas') {
      const { corrigirAula } = require('./_questoes');
      const { anexoDasLeis } = require('./_artigos');
      const r = await db.execute(`SELECT c.topico_id, c.json, t.nome AS topico, d.nome AS disciplina,
            (SELECT modo FROM normas_locais n WHERE n.topico_id = t.id LIMIT 1) AS norma
          FROM conteudos c LEFT JOIN topicos t ON t.id = (CASE WHEN instr(c.topico_id, ':') > 0 THEN substr(c.topico_id, 1, instr(c.topico_id, ':') - 1) ELSE c.topico_id END)
          LEFT JOIN disciplinas d ON d.id = t.disciplina_id
          WHERE json_array_length(c.json, '$.alertas_aula') > 0 AND json_extract(c.json, '$.consertar_tentou') IS NULL LIMIT 6`);
      const feitas = await Promise.all(r.rows.map(async row => {
        let p = JSON.parse(row.json);
        const contexto = `Disciplina: ${row.disciplina || ''}\nTópico: ${row.topico || p.topico || ''}\n`;
        // aula feita de material ou lei local: o texto enviado não está aqui; fica para o conserto ao abrir
        if (row.norma) { p.consertar_tentou = agora(); }
        else {
          p.corrigido_em = null;
          p = await corrigirAula(p, { contexto, anexo: anexoDasLeis(p, contexto).anexo });
          if ((p.alertas_aula || []).length) p.consertar_tentou = agora();   // não tenta em laço
        }
        await db.execute({ sql: 'UPDATE conteudos SET json = ? WHERE topico_id = ?', args: [JSON.stringify(p), row.topico_id] });
        return (p.alertas_aula || []).length ? 0 : 1;
      }));
      const resta = await db.execute(`SELECT COUNT(*) AS n FROM conteudos
        WHERE json_array_length(json, '$.alertas_aula') > 0 AND json_extract(json, '$.consertar_tentou') IS NULL`);
      return res.status(200).json({ ok: true, consertadas: feitas.reduce((a, b) => a + b, 0), tentadas: feitas.length, restantes: Number(resta.rows[0].n) });
    }
    // macetes já salvos em que a letra não é a inicial do que ela diz (28/12/2026). {contar:true} só mostra.
    if (req.method === 'POST' && (req.body || {}).acao === 'consertar_macetes') {
      const { problemaDoMacete, maceteFraco, refazerMacete } = require('./_macete');
      const r = await db.execute("SELECT topico_id, json_extract(json, '$.acronimo') AS ac, json_extract(json, '$.macete_antes') AS velho FROM conteudos WHERE json_extract(json, '$.acronimo.sigla') IS NOT NULL AND json_extract(json, '$.resumo') IS NOT NULL");
      const grupos = {};   // a mesma aula em vários editais tem o mesmo macete: conserta uma vez
      for (const x of r.rows) { let ac = null; try { ac = JSON.parse(x.ac); } catch (_) {} const pq = problemaDoMacete(ac) || (x.velho && maceteFraco(ac) && 'difícil de falar ou com termo repetido'); if (pq) (grupos[x.ac] = grupos[x.ac] || { ac, pq, chaves: [] }).chaves.push(x.topico_id); }
      const lista = Object.values(grupos);
      if (req.body.contar) return res.status(200).json({ ok: true, com_macete: r.rows.length, aulas: lista.reduce((n, g) => n + g.chaves.length, 0), macetes: lista.length, exemplos: lista.slice(0, 200).map(g => g.ac.sigla + ': ' + g.pq) });
      const feitos = await Promise.all(lista.slice(0, 8).map(async g => {
        const c = await db.execute({ sql: 'SELECT json FROM conteudos WHERE topico_id = ?', args: [g.chaves[0]] });
        const p = JSON.parse(c.rows[0].json);
        const novo = await refazerMacete({ topico: p.topico, disciplina: p.disciplina, resumo: p.resumo, antigo: g.ac });
        for (const ch of g.chaves) {
          await db.execute({ sql: "UPDATE conteudos SET json = json_set(json, '$.acronimo', json(?), '$.macete_antes', json(COALESCE(json_extract(json, '$.macete_antes'), ?))) WHERE topico_id = ?", args: [JSON.stringify(novo), JSON.stringify(g.ac), ch] });
          // a página ilustrada tinha o macete velho desenhado: sai, e a próxima abertura desenha a nova
          try { await db.execute({ sql: 'DELETE FROM ilustracoes WHERE chave = ?', args: [ch] }); } catch (_) {}
        }
        return { antes: g.ac.sigla, depois: novo, aulas: g.chaves.length };
      }));
      return res.status(200).json({ ok: true, feitos, restantes: Math.max(0, lista.length - feitos.length) });
    }
    // revisão de grafia das aulas salvas: lê aos poucos (a gestora vê a lista) e só troca o que for mandado de volta
    if (req.method === 'POST' && (req.body || {}).acao === 'revisar_grafia') {
      const { textosDe, trocarGrafia, revisarGrafia } = require('./_grafia');
      // só leitura: a aula como está guardada, sem mandar escrever nada
      if (Array.isArray(req.body.ver)) return res.status(200).json({ ok: true, aulas: await Promise.all(req.body.ver.slice(0, 30).map(async ch => { const r = (await db.execute({ sql: 'SELECT json FROM conteudos WHERE topico_id = ?', args: [String(ch)] })).rows[0]; return { chave: ch, aula: r ? JSON.parse(r.json) : null }; })) });
      if (Array.isArray(req.body.trocas)) {
        const feitas = [];
        for (const g of req.body.trocas.slice(0, 60)) for (const ch of g.chaves || []) {
          const r = (await db.execute({ sql: 'SELECT json FROM conteudos WHERE topico_id = ?', args: [String(ch)] })).rows[0]; if (!r) continue;
          const p = JSON.parse(r.json), n = trocarGrafia(p, g.lista, g.tudo ? Object.keys(p).filter(k => k !== 'correcoes_grafia') : null); if (!n) continue;
          p.correcoes_grafia = (p.correcoes_grafia || []).concat(g.lista.map(t => ({ de: t.de, para: t.para })));
          const u = await db.execute({ sql: 'UPDATE conteudos SET json = ? WHERE topico_id = ? AND json = ?', args: [JSON.stringify(p), String(ch), r.json] });
          feitas.push({ chave: ch, trocas: n, gravou: u.rowsAffected });
        }
        return res.status(200).json({ ok: true, feitas });
      }
      // a mesma aula em vários editais é lida uma vez só
      const desde = String(req.body.desde || ''), rs = (await db.execute({ sql: "SELECT topico_id, json FROM conteudos WHERE topico_id > ? AND json_extract(json, '$.mapa') IS NOT NULL ORDER BY topico_id LIMIT 20", args: [desde] })).rows, grupos = {};
      for (const x of rs) { const p = JSON.parse(x.json), k = textosDe(p).join('\n'); (grupos[k] = grupos[k] || { p, chaves: [] }).chaves.push(x.topico_id); }
      const lidas = await Promise.all(Object.values(grupos).map(async g => { try { return { chaves: g.chaves, lista: await revisarGrafia(g.p) }; } catch (e) { return { chaves: g.chaves, falhou: String(e && e.message).slice(0, 100) }; } }));
      return res.status(200).json({ ok: true, lidas: rs.length, ultima: rs.length ? rs[rs.length - 1].topico_id : null, achados: lidas.filter(x => x.falhou || x.lista.length) });
    }
    // palavra errada no mapa, nas cenas ou no macete da aula: troca em todas as cópias e pede página nova
    if (req.method === 'POST' && (req.body || {}).acao === 'trocar_palavra') {
      const { de, para, contar } = req.body;
      if (String(de || '').length < 8 || !para || /["\\\n]/.test(String(de) + para)) return res.status(400).json({ erro: 'Informe o trecho e o texto novo' });
      const l = (await db.execute({ sql: 'SELECT topico_id, json FROM conteudos WHERE instr(json, ?) > 0', args: [String(de)] })).rows;
      const onde = l.map(x => ({ chave: x.topico_id, vezes: x.json.split(de).length - 1, exemplo: x.json.substr(Math.max(0, x.json.indexOf(de) - 60), 160) }));
      if (!contar) for (const x of l) {
        const novo = x.json.split(de).join(para); JSON.parse(novo);
        await db.execute({ sql: 'UPDATE conteudos SET json = ? WHERE topico_id = ? AND json = ?', args: [novo, x.topico_id, x.json] });
      }
      return res.status(200).json({ ok: true, onde, trocado: !contar });
    }
    // desfaz um conserto automático (volta o trecho de antes) ou troca um trecho à mão
    if (req.method === 'POST' && ['desfazer_correcao', 'trocar_trecho'].includes((req.body || {}).acao)) {
      const { acao, chave, i, de, para } = req.body;
      const g = await db.execute({ sql: 'SELECT json FROM conteudos WHERE topico_id = ?', args: [String(chave || '')] });
      if (!g.rows.length) return res.status(404).json({ erro: 'Aula não encontrada' });
      const p = JSON.parse(g.rows[0].json);
      const lista = Array.isArray(p.correcoes_aula) ? p.correcoes_aula : [];
      let velho, novo;
      if (acao === 'desfazer_correcao') {
        const c = lista[Number(i)];
        if (!c || c.resultado !== 'corrigido') return res.status(400).json({ erro: 'Correção não encontrada' });
        velho = c.depois; novo = c.antes; c.resultado = 'desfeito';
      } else {
        velho = String(de || ''); novo = String(para || '');
        if (velho.length < 10 || !novo) return res.status(400).json({ erro: 'Informe o trecho e o texto novo' });
        lista.push({ antes: velho, depois: novo, motivo: 'troca feita pela gestora', resultado: 'corrigido', manual: true });
      }
      if (!String(p.resumo || '').includes(velho)) return res.status(400).json({ erro: 'O trecho não está mais na aula' });
      p.resumo = String(p.resumo).replace(velho, novo);
      if (p.explicacao_simples && String(p.explicacao_simples).includes(velho)) p.explicacao_simples = String(p.explicacao_simples).replace(velho, novo);
      p.correcoes_aula = lista;
      await db.execute({ sql: 'UPDATE conteudos SET json = ? WHERE topico_id = ?', args: [JSON.stringify(p), String(chave)] });
      return res.status(200).json({ ok: true });
    }
    if (req.method === 'POST' && (req.body || {}).acao === 'manter_aula') {
      for (const ch of chavesDe(req.body)) await db.execute({ sql: "UPDATE conteudos SET json = json_set(json, '$.alertas_aula', json('[]')) WHERE topico_id = ?", args: [ch] });
      return res.status(200).json({ ok: true });
    }
    if (req.method === 'POST') {
      const { aluno_id, acao, dias } = req.body || {};
      if (!aluno_id || !acao) return res.status(400).json({ erro: 'Informe aluno_id e acao' });

      if (acao === 'cortesia') {
        const n = Math.min(3650, Math.max(1, Number(dias) || 30));
        await db.execute({
          sql: `INSERT INTO assinaturas (aluno_id, estado, cortesia_ate, valor, atualizado_em)
                VALUES (?,?,?,?,?)
                ON CONFLICT(aluno_id) DO UPDATE SET cortesia_ate = excluded.cortesia_ate, atualizado_em = excluded.atualizado_em`,
          args: [aluno_id, 'teste', emDias(n), PRECO, agora()]
        });
        return res.status(200).json({ ok: true, cortesia_dias: n });
      }
      if (acao === 'resetar_teste') {
        const n = Math.min(365, Math.max(1, Number(dias) || TRIAL_DIAS));
        await db.execute({
          sql: `INSERT INTO assinaturas (aluno_id, estado, inicio_teste, fim_teste, valor, atualizado_em)
                VALUES (?,?,?,?,?,?)
                ON CONFLICT(aluno_id) DO UPDATE SET estado='teste', inicio_teste=excluded.inicio_teste,
                  fim_teste=excluded.fim_teste, atualizado_em=excluded.atualizado_em`,
          args: [aluno_id, 'teste', agora(), emDias(n), PRECO, agora()]
        });
        return res.status(200).json({ ok: true, teste_dias: n });
      }
      if (acao === 'bloquear' || acao === 'liberar') {
        await db.execute({
          sql: `INSERT INTO assinaturas (aluno_id, estado, valor, atualizado_em) VALUES (?,?,?,?)
                ON CONFLICT(aluno_id) DO UPDATE SET estado = excluded.estado, atualizado_em = excluded.atualizado_em`,
          args: [aluno_id, acao === 'bloquear' ? 'bloqueada' : 'teste', PRECO, agora()]
        });
        return res.status(200).json({ ok: true });
      }

      // ----- corrigir nome e e-mail do aluno -----
      if (acao === 'editar') {
        const { nome, email } = req.body || {};
        const campos = [], valores = [];
        if (nome != null && String(nome).trim()) { campos.push('nome = ?'); valores.push(String(nome).trim().slice(0, 120)); }
        if (email != null && String(email).trim()) {
          const mail = String(email).trim().toLowerCase();
          if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) return res.status(400).json({ erro: 'E-mail inválido' });
          const ja = await db.execute({ sql: 'SELECT id FROM alunos WHERE email = ? AND id <> ?', args: [mail, aluno_id] });
          if (ja.rows.length) return res.status(409).json({ erro: 'Já existe outra conta com esse e-mail' });
          campos.push('email = ?'); valores.push(mail);
        }
        if (!campos.length) return res.status(400).json({ erro: 'Nada para alterar' });
        valores.push(aluno_id);
        await db.execute({ sql: 'UPDATE alunos SET ' + campos.join(', ') + ' WHERE id = ?', args: valores });
        const r = await db.execute({ sql: 'SELECT nome, email FROM alunos WHERE id = ?', args: [aluno_id] });
        return res.status(200).json({ ok: true, aluno: r.rows[0] || null });
      }

      // ----- mandar o link de nova senha para o aluno -----
      // A gestora nunca vê nem escolhe a senha de ninguém: o aluno recebe um
      // link e cria a dele. Se o e-mail não sair, devolvemos o link para você
      // passar por WhatsApp.
      if (acao === 'nova_senha') {
        const r = await db.execute({ sql: 'SELECT id, nome, email FROM alunos WHERE id = ?', args: [aluno_id] });
        const al = r.rows[0];
        if (!al) return res.status(404).json({ erro: 'Aluno não encontrado' });

        const chave = crypto.randomBytes(24).toString('hex');
        await db.execute({
          sql: 'INSERT INTO tokens_senha (token, aluno_id, expira_em, usado, criado_em) VALUES (?,?,?,0,?)',
          args: [chave, al.id, emDias(2), agora()]
        });
        const link = siteUrl(req) + '/?nova-senha=' + chave;

        const envio = await enviarEmail({
          para: al.email,
          assunto: 'Link para criar sua nova senha da PersisteIA',
          titulo: 'Crie uma nova senha',
          corpo: `<p style="margin:0 0 14px">Oi, ${al.nome ? String(al.nome).split(' ')[0] : 'tudo bem'}!</p>
                  <p style="margin:0 0 14px">Geramos um link para você criar uma senha nova e voltar a estudar.</p>
                  <p style="margin:0">Ele vale por <b>48 horas</b> e pode ser usado uma vez só.</p>`,
          botao: { texto: 'Criar minha nova senha', url: link },
          rodape: 'Se você não pediu isso, avise a gente respondendo este e-mail.',
          texto: 'Crie sua nova senha em: ' + link
        });

        return res.status(200).json({
          ok: true, email: al.email, enviado: !!envio.enviado,
          motivo: envio.motivo || null,
          // o link volta sempre: é a saída quando o e-mail falha
          link
        });
      }

      // ----- aviso por e-mail -----
      if (acao === 'avisar') {
        const { assunto, mensagem, para } = req.body || {};
        if (!assunto || !mensagem) return res.status(400).json({ erro: 'Informe assunto e mensagem' });

        let destinos = [];
        if (aluno_id && aluno_id !== 'todos') {
          const r = await db.execute({ sql: 'SELECT nome, email FROM alunos WHERE id = ?', args: [aluno_id] });
          destinos = r.rows;
        } else {
          const r = await db.execute('SELECT a.nome, a.email, a.criado_em, s.estado, s.fim_teste, s.cortesia_ate, s.acesso_ate FROM alunos a LEFT JOIN assinaturas s ON s.aluno_id = a.id LIMIT 500');
          const hoje2 = agora();
          // teste ainda não iniciado (sem fim_teste) vale até o limite de espera
          const fimEf = x => x.fim_teste || ((x.estado || 'teste') === 'teste' ? fimTesteLimite(x.criado_em) : null);
          destinos = r.rows.filter(x => {
            if (para === 'assinantes') return x.estado === 'ativa' || (x.acesso_ate && x.acesso_ate > hoje2);
            if (para === 'teste') return (x.estado || 'teste') === 'teste' && fimEf(x) && fimEf(x) > hoje2;
            if (para === 'expirados') {
              const vivo = x.estado === 'ativa' || (x.acesso_ate && x.acesso_ate > hoje2) ||
                           (x.cortesia_ate && x.cortesia_ate > hoje2) || (fimEf(x) && fimEf(x) > hoje2);
              return !vivo;
            }
            return true;
          });
        }

        let enviados = 0, falhas = 0;
        for (const d of destinos) {
          const nomeCurto = d.nome ? String(d.nome).split(' ')[0] : 'tudo bem';
          const corpoHtml = '<p style="margin:0 0 14px">Oi, ' + nomeCurto + '!</p>' +
            String(mensagem).split(/\n{2,}/).map(par =>
              '<p style="margin:0 0 14px">' + String(par).replace(/\n/g, '<br>') + '</p>').join('');
          const envio = await enviarEmail({
            para: d.email,
            assunto: String(assunto).slice(0, 160),
            titulo: String(assunto).slice(0, 160),
            corpo: corpoHtml,
            botao: { texto: 'Abrir a PersisteIA', url: siteUrl(req) },
            whatsapp: true,
            rodape: 'Você recebeu este aviso porque tem conta na PersisteIA.'
          });
          if (envio.enviado) enviados++; else falhas++;
        }
        return res.status(200).json({ ok: true, destinatarios: destinos.length, enviados, falhas });
      }

      // ----- definir uma senha provisória na hora -----
      // O caminho preferido continua sendo o link ("nova_senha"): ninguém, nem
      // você, precisa saber a senha de um aluno. Mas quando o e-mail não chega
      // ou o aluno está no telefone com você, isto resolve na hora. A senha é
      // sorteada pelo sistema, aparece UMA vez para você repassar, e todas as
      // sessões antigas daquele aluno caem.
      if (acao === 'senha_provisoria') {
        const r = await db.execute({ sql: 'SELECT id, nome, email FROM alunos WHERE id = ?', args: [aluno_id] });
        const al = r.rows[0];
        if (!al) return res.status(404).json({ erro: 'Aluno não encontrado' });

        // fácil de ditar por telefone: sem caracteres que se confundem
        const alfabeto = 'abcdefghjkmnpqrstuvwxyz23456789';
        let senha = '';
        const sorteio = crypto.randomBytes(10);
        for (let i = 0; i < 10; i++) senha += alfabeto[sorteio[i] % alfabeto.length];

        const sal = crypto.randomBytes(16).toString('hex');
        await db.execute({
          sql: 'UPDATE alunos SET senha_hash = ?, sal = ? WHERE id = ?',
          args: [hashSenha(senha, sal), sal, al.id]
        });
        await db.execute({ sql: 'DELETE FROM sessoes WHERE aluno_id = ?', args: [al.id] });
        await db.execute({ sql: 'UPDATE tokens_senha SET usado = 1 WHERE aluno_id = ? AND usado = 0', args: [al.id] });

        // avisa o aluno de que a senha mudou — trocar senha sem avisar é feio
        enviarEmail({
          para: al.email,
          assunto: 'Sua senha da PersisteIA foi redefinida',
          titulo: 'Definimos uma senha provisória',
          corpo: '<p style="margin:0 0 14px">Oi, ' + (al.nome ? String(al.nome).split(' ')[0] : 'tudo bem') + '!</p>' +
                 '<p style="margin:0 0 14px">A pedido do suporte, criamos uma senha provisória para a sua conta. ' +
                 'Ela foi passada a você diretamente.</p>' +
                 '<p style="margin:0">Assim que entrar, troque por uma senha sua em “Esqueci minha senha”.</p>',
          botao: { texto: 'Entrar na PersisteIA', url: siteUrl(req) },
          rodape: 'Se não foi você que pediu, responda este e-mail imediatamente.'
        }).catch(function () {});

        return res.status(200).json({ ok: true, email: al.email, nome: al.nome, senha });
      }

      // ----- conferir se o e-mail está mesmo saindo -----
      if (acao === 'testar_email') {
        const destino = String((req.body || {}).para || aluno.email).trim();
        const envio = await enviarEmail({
          para: destino,
          assunto: 'Teste de e-mail da PersisteIA',
          titulo: 'O envio está funcionando',
          corpo: '<p style="margin:0 0 14px">Se você está lendo isto, o Resend está ligado corretamente ao PersisteIA.</p>' +
                 '<p style="margin:0">A partir de agora, o “esqueci minha senha”, as boas-vindas e os avisos chegam por aqui.</p>',
          rodape: 'Mensagem de teste enviada pelo painel da gestora.'
        });
        return res.status(200).json({
          ok: true,
          destino,
          enviado: !!envio.enviado,
          motivo: envio.motivo || null,
          detalhe: envio.detalhe || null,
          remetente: remetente(),
          dominio_proprio: remetenteProprio(),
          chave_configurada: !!process.env.RESEND_API_KEY
        });
      }

      return res.status(400).json({ erro: 'Ação não reconhecida' });
    }

    const q = new URL(req.url, 'http://x').searchParams;

    // ----- ver o que o aluno vê: o material gerado para ele -----
    // Só o conteúdo de estudo. Anotações no texto, gravações de voz e mensagens
    // continuam sendo do aluno: nada disso passa por aqui.
    if (q.get('aluno')) {
      const alunoId = q.get('aluno');
      const dono = await db.execute({ sql: 'SELECT id, nome, email FROM alunos WHERE id = ?', args: [alunoId] });
      if (!dono.rows.length) return res.status(404).json({ erro: 'Aluno não encontrado' });

      // o edital que o aluno está estudando, com a mesma data de prova que ele vê
      const ed = await editalAtivo(db, alunoId);
      if (!ed) return res.status(200).json({ aluno: dono.rows[0], edital: null, itens: [] });

      const itens = await db.execute({
        sql: `SELECT c.id AS cron_id, c.data, c.status, c.parte, c.partes, c.horas,
                     t.id AS topico_id, t.nome AS topico, t.ordem AS ordem_topico,
                     d.nome AS disciplina, d.ordem AS ordem_disc,
                     (SELECT COUNT(*) FROM conteudos k
                       WHERE k.topico_id = CASE WHEN c.partes > 1 THEN t.id || ':' || c.parte || '/' || c.partes ELSE t.id END
                          OR k.topico_id = CASE WHEN c.partes > 1 THEN t.id || ':' || c.parte || '/' || c.partes ELSE t.id END || '::texto') AS pacotes
              FROM cronograma c
              JOIN topicos t ON t.id = c.topico_id
              JOIN disciplinas d ON d.id = t.disciplina_id
              WHERE c.aluno_id = ? AND c.edital_id = ?
              ORDER BY d.ordem, t.ordem, c.parte`,
        args: [alunoId, ed.id]
      });

      return res.status(200).json({
        aluno: dono.rows[0],
        edital: { id: ed.id, titulo: ed.titulo, banca: ed.banca, data_prova: ed.data_prova },
        itens: (await distinguir(db, marcarPedacos(semRepetidas(itens.rows, await assuntosRepetidos(db, alunoId))))).map(r => ({
          cron_id: r.cron_id, data: r.data, status: r.status,
          parte: Number(r.parte) || 1, partes: Number(r.partes) || 1, subtitulo: r.subtitulo, pedaco: r.pedaco, pedacos: r.pedacos, horas: r.horas,
          topico_id: r.topico_id, topico: r.topico, disciplina: r.disciplina,
          gerado: Number(r.pacotes) > 0
        }))
      });
    }

    // ----- o pacote gerado de um tópico, como o aluno recebeu -----
    if (q.get('conteudo')) {
      const topicoId = q.get('conteudo');
      // a chave do cache é a mesma que o gerador usa: "topico:2/3" quando o
      // assunto foi dividido em partes
      const parte = Math.max(1, Number(q.get('parte')) || 1);
      const partes = Math.max(1, Number(q.get('partes')) || 1);
      const chave = partes > 1 ? topicoId + ':' + parte + '/' + partes : topicoId;
      const r = await db.execute({
        sql: 'SELECT json, criado_em FROM conteudos WHERE topico_id = ?', args: [chave]
      });
      // Aula ainda não juntada num pacote só (os 4 blocos ficaram guardados soltos):
      // mostra o que existe em vez de dizer "não gerado" (13/12/2026).
      if (!r.rows.length) {
        const soltos = await db.execute({ sql: 'SELECT topico_id, json, criado_em FROM conteudos WHERE topico_id LIKE ?', args: [chave + '::%'] });
        if (soltos.rows.length) {
          const pacote = {};
          let criado = null;
          for (const b of ['texto', 'apoio', 'midia', 'pratica']) {
            const linha = soltos.rows.find(x => x.topico_id === chave + '::' + b);
            if (!linha) continue;
            try { Object.assign(pacote, JSON.parse(linha.json)); } catch (_) {}
            criado = criado || linha.criado_em;
          }
          if (pacote.resumo) return res.status(200).json({ pacote: semRepetidosNaAula(pacote), criado_em: criado, em_blocos: true });
        }
        return res.status(404).json({ erro: 'Este assunto ainda não foi gerado — o material nasce quando o aluno abre o dia.' });
      }
      let pacote = null;
      try { pacote = JSON.parse(r.rows[0].json); } catch (_) {}
      return res.status(200).json({ pacote: semRepetidosNaAula(pacote), criado_em: r.rows[0].criado_em });
    }

    // Abrir o Painel já acerta as contas com o Mercado Pago: o que foi pago e
    // não chegou por aviso entra aqui, sem botão nenhum. Se o MP demorar ou
    // falhar, o Painel abre do mesmo jeito.
    let conferencia = null;
    if (process.env.MP_ACCESS_TOKEN) {
      try {
        conferencia = await Promise.race([
          conferirMercadoPago(db),
          new Promise((_, rej) => setTimeout(() => rej(new Error('demorou')), 8000))
        ]);
      } catch (e) { console.warn('admin: conferência do MP', String(e).slice(0, 200)); }
    }

    // confirmação por e-mail de compra que ainda não recebeu: nunca segura o Painel
    let confirmacoes = 0;
    try { confirmacoes = await confirmarPendentes(); } catch (e) { console.warn('admin: confirmações', String(e).slice(0, 200)); }

    const alunos = await db.execute(`
      SELECT a.id, a.nome, a.email, a.criado_em, a.origem, a.telefone,
             (SELECT COUNT(*) FROM eventos e WHERE e.aluno_id = a.id AND e.tipo = 'viu_preco') AS viu_preco,
             (SELECT COUNT(*) FROM eventos e WHERE e.aluno_id = a.id AND e.tipo = 'clicou_pagar') AS clicou_pagar,
             s.estado, s.fim_teste, s.cortesia_ate, s.proxima_cobranca, s.acesso_ate,
             (SELECT COUNT(*) FROM eventos e WHERE e.aluno_id = a.id) AS eventos,
             (SELECT MAX(criado_em) FROM eventos e WHERE e.aluno_id = a.id) AS ultimo_evento,
             (SELECT tipo FROM eventos e WHERE e.aluno_id = a.id ORDER BY criado_em DESC LIMIT 1) AS ultimo_tipo,
             (SELECT detalhe FROM eventos e WHERE e.aluno_id = a.id AND e.tipo = 'espera_aula' ORDER BY criado_em LIMIT 1) AS primeira_espera,
             (SELECT COUNT(*) FROM eventos e WHERE e.aluno_id = a.id AND e.tipo = 'saiu_esperando') AS saidas_esperando,
             (SELECT ed.titulo FROM editais ed LEFT JOIN config g ON g.aluno_id = ed.aluno_id WHERE ed.aluno_id = a.id ORDER BY (ed.id = g.edital_ativo) DESC, ed.criado_em DESC LIMIT 1) AS edital,
             (SELECT COUNT(DISTINCT date(e.criado_em, '-4 hours')) FROM eventos e WHERE e.aluno_id = a.id) AS dias_ativos,
             (SELECT COUNT(*) FROM eventos e WHERE e.aluno_id = a.id AND e.tipo = 'revisao_concluida') AS revisoes
      FROM alunos a LEFT JOIN assinaturas s ON s.aluno_id = a.id
      ORDER BY a.criado_em DESC LIMIT 500`);

    // o plano que a pessoa vê, com a mesma conta das telas dela: antes somava as cópias e os assuntos repetidos
    const planos = await totaisDosAlunos(db);
    const hoje = agora();
    const esperaSeg = det => {
      try { const ms = Number(JSON.parse(det || '{}').ms); return ms > 0 ? Math.round(ms / 1000) : null; } catch (_) { return null; }
    };
    const lista = alunos.rows.map(r => {
      const plano = planos[r.id] || {};
      const cortesia = r.cortesia_ate && r.cortesia_ate > hoje;
      // com estado 'teste' e sem fim_teste, o aluno ainda não estudou: o relógio não começou
      const naoIniciado = r.estado === 'teste' && !r.fim_teste;
      const fimNaoIniciado = naoIniciado ? fimTesteLimite(r.criado_em) : null;
      const emTeste = (r.estado || 'teste') === 'teste' &&
        (naoIniciado ? fimNaoIniciado > hoje : (r.fim_teste && r.fim_teste > hoje));
      let situacao = 'expirado';
      if (r.estado === 'bloqueada') situacao = 'bloqueado';
      else if (r.estado === 'ativa' || (r.acesso_ate && r.acesso_ate > hoje)) situacao = 'assinante';
      else if (cortesia) situacao = 'cortesia';
      else if (emTeste) situacao = 'teste';
      else if (!r.estado) situacao = 'novo';
      const fim = cortesia ? r.cortesia_ate : r.fim_teste;
      return {
        id: r.id, nome: r.nome, email: r.email, criado_em: r.criado_em,
        origem: r.origem || null, telefone: r.telefone || null, viu_preco: Number(r.viu_preco) || 0, clicou_pagar: Number(r.clicou_pagar) || 0,
        situacao,
        teste_nao_iniciado: situacao === 'teste' && naoIniciado,
        dias_restantes: fim ? Math.max(0, Math.ceil((new Date(fim) - new Date()) / 86400000)) : null,
        proxima_cobranca: r.proxima_cobranca || null,
        // pagou por período (Pix, boleto, cartão à vista), sem renovação
        plano: r.estado === 'ativa' ? 'mensal' : (situacao === 'assinante' ? 'avulso' : null),
        acesso_ate: r.acesso_ate || null,
        edital: r.edital ? tituloDoEdital(r.edital) : null,
        assuntos: plano.assuntos || 0, sessoes: plano.sessoes || 0, concluidas: plano.concluidas || 0,
        // para as etapas do Painel vale o que ela já fez em qualquer edital
        sessoes_sempre: plano.sessoes_sempre || 0, concluidas_sempre: plano.concluidas_sempre || 0,
        // em quantos dias diferentes ela usou o app: voltar no 2º dia é o
        // que separa quem experimentou de quem adotou
        dias_ativos: Number(r.dias_ativos) || 0,
        revisoes: Number(r.revisoes) || 0,
        eventos: Number(r.eventos) || 0,
        ultimo_evento: r.ultimo_evento || null,
        // o que a aluna fez por último e quanto esperou a primeira aula aparecer
        ultimo_tipo: r.ultimo_tipo || null,
        primeira_espera_s: esperaSeg(r.primeira_espera),
        saidas_esperando: Number(r.saidas_esperando) || 0
      };
    });

    /* ---------- funil: em qual degrau as pessoas param ----------
       Com poucas adesões, a pergunta que importa não é "quantos entraram" e sim
       "onde eles param". Cada degrau abaixo é um passo que o aluno precisa dar
       para chegar à assinatura; a queda entre dois degraus é o vazamento. A conta está em _painel.js. */
    const dias = n => Date.now() - n * 86400000;
    const novos30 = lista.filter(a => new Date(a.criado_em) >= dias(30));
    // de onde vêm e até onde chegam (contas antigas não têm origem registrada)
    function porOrigem(base) {
      const mapa = {};
      for (const a of base) {
        const k = a.origem || 'sem registro';
        const o = mapa[k] = mapa[k] || { origem: k, cadastros: 0, dia2: 0, viu_preco: 0, pagaram: 0 };
        o.cadastros++;
        if (a.dias_ativos >= 2) o.dia2++;
        if (a.viu_preco > 0) o.viu_preco++;
        if (a.situacao === 'assinante') o.pagaram++;
      }
      return Object.values(mapa).sort((x, y) => y.cadastros - x.cadastros);
    }

    const cont = k => lista.filter(a => a.situacao === k).length;
    const esperas = lista.map(a => a.primeira_espera_s).filter(v => v != null).sort((x, y) => x - y);
    const espera_mediana_s = esperas.length ? esperas[Math.floor(esperas.length / 2)] : null;
    const sairam_esperando = lista.filter(a => a.saidas_esperando > 0).length;
    const ativos7 = lista.filter(a => a.ultimo_evento && (Date.now() - new Date(a.ultimo_evento)) < 7 * 86400000).length;
    // qualidade: questões denunciadas por alunos e aulas com frase apontada pela conferência
    let denuncias = [], alertas = [];
    try {
      denuncias = (await db.execute(`SELECT q.chave, q.enunciado, q.motivo, q.vezes, q.criado_em, t.nome AS topico
        FROM questoes_denunciadas q LEFT JOIN topicos t ON t.id = q.topico_id
        WHERE q.restaurada = 0 ORDER BY q.criado_em DESC LIMIT 50`)).rows;
      alertas = (await db.execute(`SELECT topico_id, json_extract(json, '$.topico') AS topico, json_extract(json, '$.disciplina') AS disciplina, json_extract(json, '$.alertas_aula') AS alertas
        FROM conteudos WHERE json_array_length(json, '$.alertas_aula') > 0 ORDER BY criado_em DESC LIMIT 30`)).rows
        .map(r => ({ chave: r.topico_id, topico: r.topico, disciplina: r.disciplina, alertas: JSON.parse(r.alertas || '[]') }));
    } catch (_) {}
    // aulas consertadas sozinhas (ver corrigirAula em _questoes.js): antes/depois para conferir
    let correcoes = [];
    try {
      correcoes = (await db.execute(`SELECT topico_id, json_extract(json, '$.topico') AS topico, json_extract(json, '$.disciplina') AS disciplina, json_extract(json, '$.correcoes_aula') AS c,
          json_extract(json, '$.corrigido_em') AS em
        FROM conteudos WHERE json_array_length(json, '$.correcoes_aula') > 0 ORDER BY json_extract(json, '$.corrigido_em') DESC LIMIT 30`)).rows
        .map(r => ({ chave: r.topico_id, topico: r.topico, disciplina: r.disciplina, em: r.em, correcoes: JSON.parse(r.c || '[]') }));
    } catch (_) {}

    const pagos = await db.execute(`
      SELECT p.id, p.meses, p.valor, p.meio, p.criado_em, p.confirmacao_em, a.nome, a.email
      FROM pagamentos p LEFT JOIN alunos a ON a.id = p.aluno_id
      ORDER BY p.criado_em DESC LIMIT 100`);
    const conteudos = await db.execute('SELECT COUNT(*) AS n FROM conteudos');
    let audios = 0;
    try { audios = Number((await db.execute('SELECT COUNT(*) AS n FROM audios')).rows[0].n); } catch (_) {}

    return res.status(200).json({
      pagamentos: pagos.rows,
      denuncias: umaPorQuestao(denuncias), alertas: umaPorAssunto(alertas, 'alertas'), correcoes: umaPorAssunto(correcoes, 'correcoes'),
      conferencia,
      confirmacoes,
      metricas: {
        alunos: lista.length,
        assinantes: cont('assinante'),
        em_teste: cont('teste') + cont('novo'),
        cortesia: cont('cortesia'),
        expirados: cont('expirado'),
        bloqueados: cont('bloqueado'),
        ativos_7d: ativos7,
        receita_mensal: Math.round(lista.filter(a => a.plano === 'mensal').length * PRECO * 100) / 100,
        recebido_total: Math.round(pagos.rows.reduce((n, p) => n + (Number(p.valor) || 0), 0) * 100) / 100,
        preco: PRECO,
        catalogo_conteudos: Number(conteudos.rows[0].n) || 0,
        catalogo_audios: audios,
        espera_mediana_s,
        sairam_esperando,
        medidos_espera: esperas.length
      },
      funil: { sempre: funil(lista), ultimos_30: funil(novos30) },
      origens: { sempre: porOrigem(lista), ultimos_30: porOrigem(novos30) },
      alunos: lista
    });
  } catch (e) {
    return res.status(500).json({ erro: 'Erro interno', detalhe: String(e).slice(0, 200) });
  }
};
