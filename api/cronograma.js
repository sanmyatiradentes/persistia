// Cronograma vivo do aluno.
// POST {gerar:true}        → (re)gera o cronograma a partir do último edital + config
// POST {concluir: id}      → marca um item como concluído
// GET                      → {hoje, proximos, resumo}
const { getDb, ensureSchema, agora, id, alunoDoToken, cors, editalAtivo, hojeLocal, diasAte } = require('./_lib');
const { agendarRevisao } = require('./_revisao');
const { EPS, limitarHoras, limitarDias, calendario, semRepetidas, marcarPedacos, totais, cobertura, replanejar, lerAtrasadas, guardarAtrasadas } = require('./_plano');
const { distinguir } = require('./_partes');
const { assuntosRepetidos, tamanhoDoAssunto } = require('./_repetidos');

const hojeISO = hojeLocal;

module.exports = async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  await ensureSchema();
  const aluno = await alunoDoToken(req);
  if (!aluno) return res.status(401).json({ erro: 'Entre na sua conta' });
  const db = getDb();

  try {
    // Trabalha sempre sobre o edital que o aluno escolheu estudar. Vários
    // editais convivem na mesma conta, cada um com seu cronograma e seu progresso.
    const edital = await editalAtivo(db, aluno.id);
    if (!edital) return res.status(200).json({ sem_edital: true });

    // desfazer "assunto concluído" (apertou sem querer): volta a pendente e sai da revisão espaçada
    if (req.method === 'POST' && (req.body || {}).reabrir) {
      const r = (await db.execute({ sql: 'SELECT topico_id, parte FROM cronograma WHERE id = ? AND aluno_id = ?', args: [String(req.body.reabrir), aluno.id] })).rows[0];
      if (!r) return res.status(404).json({ erro: 'Sessão não encontrada' });
      await db.execute({ sql: "UPDATE cronograma SET status = 'pendente' WHERE id = ? AND aluno_id = ?", args: [String(req.body.reabrir), aluno.id] });
      await db.execute({ sql: 'DELETE FROM revisoes WHERE aluno_id = ? AND topico_id = ? AND parte = ? AND feitas = 0', args: [aluno.id, r.topico_id, r.parte || 1] }).catch(() => {});
      return res.status(200).json({ ok: true });
    }
    if (req.method === 'POST' && (req.body || {}).concluir) {
      // adiantou um assunto de outro dia: ele conta para hoje, que é quando foi
      // estudado, e as horas daquele dia ficam livres para o resto do plano
      const hojeC = hojeISO();
      await db.execute({
        sql: "UPDATE cronograma SET status='concluido', data = CASE WHEN data > ? THEN ? ELSE data END WHERE id = ? AND aluno_id = ?",
        args: [hojeC, hojeC, String(req.body.concluir), aluno.id]
      });
      // Assunto dividido em partes: a parte seguinte vem logo depois desta.
      // Antes ela ficava onde a fila tinha posto — às vezes seis semanas
      // adiante —, e a aluna terminava a parte 1 sem achar a parte 2.
      // Aqui ela vira a primeira sessão do próximo dia de estudo (o resto do
      // dia de hoje não perde a vez), e o app oferece seguir para ela já.
      let proximo = null;
      const feita = (await db.execute({
        sql: 'SELECT topico_id, edital_id, ordem, parte, partes, data FROM cronograma WHERE id = ? AND aluno_id = ?',
        args: [String(req.body.concluir), aluno.id]
      })).rows[0];
      // a sessão entra na revisão espaçada (volta amanhã); com a nota das
      // questões, um assunto abaixo de 70% já entra marcado como reforço
      if (feita) {
        const nota = req.body.nota;
        await agendarRevisao(db, aluno.id, feita.edital_id, feita.topico_id, feita.parte || 1, feita.partes || 1,
          nota == null ? null : Number(nota));
      }
      if (feita && Number(feita.partes) > 1 && Number(feita.parte) < Number(feita.partes)) {
        const seg = (await db.execute({
          sql: `SELECT id, ordem, status, data FROM cronograma
                WHERE aluno_id = ? AND edital_id = ? AND topico_id = ? AND parte = ?`,
          args: [aluno.id, feita.edital_id, feita.topico_id, Number(feita.parte) + 1]
        })).rows[0];
        if (seg && seg.status !== 'concluido') {
          proximo = seg.id;
          // Ela abre o próximo dia de estudo e o resto da fila anda para o lado, sempre
          // dentro das horas do dia. Antes a parte 2 era somada ao dia seguinte, por
          // cima do que já estava marcado, e o dia crescia a cada conclusão.
          const doPlano = edital.id === feita.edital_id ? edital
            : (await db.execute({ sql: 'SELECT id, data_prova FROM editais WHERE id = ? AND aluno_id = ?', args: [feita.edital_id, aluno.id] })).rows[0] || edital;
          await replanejar(db, aluno.id, doPlano,
            { forcar: true, puxar: { id: seg.id, topico: feita.topico_id } }).catch(e => console.warn('[plano] concluir', String(e).slice(0, 200)));
        }
      }
      return res.status(200).json({ ok: true, proximo });
    }

    // Reorganizar com um toque: muda só os dias. As aulas (e o que já foi escrito e feito nelas) são as mesmas.
    if (req.method === 'POST' && (req.body || {}).reorganizar) {
      const h = Number(req.body.horas_dia), d = Number(req.body.dias_semana);
      if (h > 0 || (d >= 1 && d <= 7)) {
        await db.execute({
          sql: `INSERT INTO config (aluno_id, horas_dia, dias_semana, atualizado_em) VALUES (?,?,?,?)
                ON CONFLICT(aluno_id) DO UPDATE SET horas_dia = COALESCE(excluded.horas_dia, config.horas_dia),
                  dias_semana = COALESCE(excluded.dias_semana, config.dias_semana), atualizado_em = excluded.atualizado_em`,
          args: [aluno.id, h > 0 ? limitarHoras(h) : null, d >= 1 && d <= 7 ? Math.round(d) : null, agora()]
        });
      }
      const rp = await replanejar(db, aluno.id, edital, { forcar: true });
      await guardarAtrasadas(db, aluno.id, []);
      const c = (await db.execute({ sql: 'SELECT horas_dia, dias_semana FROM config WHERE aluno_id = ?', args: [aluno.id] })).rows[0] || {};
      return res.status(200).json({ ok: true, horas_dia: limitarHoras(c.horas_dia), dias_semana: limitarDias(c.dias_semana), termina_em: rp ? rp.termina_em : null, nao_coube: rp ? rp.nao_coube : 0 });
    }

    if (req.method === 'POST' && (req.body || {}).gerar) {
      // As horas podem vir no próprio pedido. Antes só vinham da tabela config,
      // e quem já tinha uma configuração antiga via a escolha nova ser ignorada
      // em silêncio: a aluna marcava 6 h por dia e o plano continuava montado
      // com as 3 h de antes, um assunto por dia. Agora o que ela escolher manda,
      // e fica gravado.
      const pedidoHoras = Number((req.body || {}).horas_dia);
      const pedidoDias = Number((req.body || {}).dias_semana);
      if (isFinite(pedidoHoras) && pedidoHoras > 0) {
        await db.execute({
          sql: `INSERT INTO config (aluno_id, horas_dia, dias_semana, atualizado_em)
                VALUES (?,?,?,?)
                ON CONFLICT(aluno_id) DO UPDATE SET
                  horas_dia = excluded.horas_dia,
                  dias_semana = COALESCE(excluded.dias_semana, config.dias_semana),
                  atualizado_em = excluded.atualizado_em`,
          args: [aluno.id, limitarHoras(pedidoHoras),
                 (isFinite(pedidoDias) && pedidoDias >= 1 && pedidoDias <= 7) ? pedidoDias : null, agora()]
        });
      }
      const cfg = await db.execute({ sql: 'SELECT horas_dia, dias_semana, ordem_estudo FROM config WHERE aluno_id = ?', args: [aluno.id] });
      const horasDia = limitarHoras((cfg.rows[0] || {}).horas_dia);
      const dias = limitarDias((cfg.rows[0] || {}).dias_semana);
      const hojeG = hojeISO(), provaG = edital.data_prova || null;

      const tops = await db.execute({
        sql: `SELECT t.id AS topico_id, t.nome, t.peso, t.incidencia, t.ordem AS t_ordem,
                     d.id AS disc_id, d.nome AS disciplina, d.ordem AS d_ordem, d.questoes
              FROM topicos t JOIN disciplinas d ON d.id = t.disciplina_id
              WHERE d.edital_id = ? ORDER BY d.ordem, t.ordem`,
        args: [edital.id]
      });
      // assunto que o edital traz duas vezes na mesma disciplina entra uma vez no plano
      const ocultos = await assuntosRepetidos(db, aluno.id);
      tops.rows = tops.rows.filter(t => !ocultos.has(t.topico_id));
      if (!tops.rows.length) return res.status(422).json({ erro: 'Edital sem tópicos' });
      const nAssuntos = tops.rows.length;
      // Refazer não apaga o que o aluno já fez (31/12/2026): assunto com sessão concluída fica como está,
      // inclusive as partes que faltam dele; só o que ainda não começou é montado de novo.
      // Aula começada (algum verbo feito) também fica, para o aluno achar tudo como deixou.
      const mexidas = (await db.execute({ sql: 'SELECT DISTINCT assunto FROM progresso WHERE aluno_id = ?', args: [aluno.id] })).rows.map(r => String(r.assunto || ''));
      const comecados = JSON.stringify(mexidas.length ? tops.rows.filter(t => mexidas.some(a => a === t.nome + ' — ' + t.disciplina ||
        (a.startsWith(t.nome + ' (parte ') && a.endsWith(' — ' + t.disciplina)))).map(t => t.topico_id) : []);
      const FICAM = `(SELECT topico_id FROM cronograma WHERE aluno_id = ? AND edital_id = ? AND (status = 'concluido' OR topico_id IN (SELECT value FROM json_each(?))))`;
      const guardadas = (await db.execute({
        sql: 'SELECT topico_id, ordem FROM cronograma WHERE aluno_id = ? AND edital_id = ? AND topico_id IN ' + FICAM,
        args: [aluno.id, edital.id, aluno.id, edital.id, comecados]
      })).rows;
      const iniciados = new Set(guardadas.map(r => r.topico_id));
      tops.rows = tops.rows.filter(t => !iniciados.has(t.topico_id));

      // ---- ORDEM DE ESTUDO ----------------------------------------------
      // Quando o edital não cabe inteiro antes da prova, o que fica de fora não
      // pode ser "o que por acaso estava no fim do documento". Aqui os assuntos
      // são ordenados pelo que mais cai: a incidência estimada do tópico, com
      // peso maior para as disciplinas que têm mais questões na prova.
      // Quem preferir seguir o documento escolhe 'edital' e nada é reordenado.
      const ordemEscolhida = String((req.body || {}).ordem_estudo ||
        (cfg.rows[0] || {}).ordem_estudo || 'prioridade');
      if ((req.body || {}).ordem_estudo) {
        await db.execute({
          sql: `INSERT INTO config (aluno_id, ordem_estudo, atualizado_em) VALUES (?,?,?)
                ON CONFLICT(aluno_id) DO UPDATE SET ordem_estudo = excluded.ordem_estudo,
                                                    atualizado_em = excluded.atualizado_em`,
          args: [aluno.id, ordemEscolhida, agora()]
        });
      }

      // peso da disciplina: proporcional às questões que ela tem na prova.
      // Sem esse dado no edital, todas valem igual (1).
      const questoesPorDisc = {};
      for (const t of tops.rows) {
        const q = Number(t.questoes);
        if (isFinite(q) && q > 0) questoesPorDisc[t.disc_id] = q;
      }
      const listaQ = Object.values(questoesPorDisc);
      const mediaQ = listaQ.length ? listaQ.reduce((a, b) => a + b, 0) / listaQ.length : 0;
      function pesoDisciplina(discId) {
        const q = questoesPorDisc[discId];
        if (!q || !mediaQ) return 1;
        // entre 0,5× e 2×: nenhuma disciplina some, nenhuma domina o plano inteiro
        return Math.min(2, Math.max(0.5, q / mediaQ));
      }
      function prioridade(t) {
        // sem estimativa de incidência (editais antigos), tudo vale 5 — e a
        // ordem acaba caindo no peso da disciplina + ordem do edital
        const inc = isFinite(Number(t.incidencia)) ? Number(t.incidencia) : 5;
        return inc * pesoDisciplina(t.disc_id);
      }

      // 1) cada tópico vira uma ou mais SESSÕES, do tamanho do assunto.
      //    Assunto que não cabe no dia é dividido em partes (2 de 3, 3 de 3...).
      const sessoesPorDisc = new Map();
      for (const t of tops.rows) {
        const peso = tamanhoDoAssunto(t.peso);
        // nunca deixa uma sessão passar do dia do aluno; blocos de no máximo 2h
        const tetoSessao = Math.min(horasDia, 2);
        const partes = Math.max(1, Math.ceil(peso / tetoSessao - 0.001));
        const horasParte = Math.round((peso / partes) * 100) / 100;
        if (!sessoesPorDisc.has(t.disc_id)) sessoesPorDisc.set(t.disc_id, []);
        for (let k = 1; k <= partes; k++) {
          sessoesPorDisc.get(t.disc_id).push({
            topico_id: t.topico_id, nome: t.nome, parte: k, partes: partes, horas: horasParte,
            disc_id: t.disc_id, disciplina: t.disciplina,
            prioridade: prioridade(t), incidencia: t.incidencia, ordemEdital: [t.d_ordem, t.t_ordem]
          });
        }
      }

      // 2) monta os dias.
      //
      // Na ordem 'edital', as disciplinas se revezam e o edital é seguido como
      // está escrito. Na ordem 'prioridade', existe UMA fila só, do que mais cai
      // para o que menos cai: assim, se o prazo cortar o plano, o corte cai
      // sobre o rabo da fila — o que menos aparece na prova. O rodízio por
      // disciplina, que existia antes, dava vaga igual a todas e fazia uma
      // disciplina periférica ocupar o mesmo espaço da que vale mais questões.
      //
      // Duas partes do mesmo tópico nunca caem no mesmo dia, e um dia não fica
      // inteiro de uma disciplina só (no máximo metade das sessões do dia),
      // para a rotina não virar maratona de um assunto.
      const plano = [];
      let guarda = 0;

      if (ordemEscolhida === 'edital') {
        const filas = Array.from(sessoesPorDisc.values());
        let restam = filas.reduce((n, f) => n + f.length, 0);
        let ontemEd = new Set();
        while (restam > 0 && guarda++ < 20000) {
          const dia = [];
          let usadas = 0, topicosNoDia = new Set(), avancou = true;
          // a continuação de ontem abre o dia (ver o comentário no modo prioridade)
          for (const fila of filas) {
            const s = fila[0];
            if (s && s.parte > 1 && ontemEd.has(s.topico_id + ':' + (s.parte - 1)) &&
                (!dia.length || usadas + s.horas <= horasDia + EPS)) {
              fila.shift(); dia.push(s); usadas += s.horas; topicosNoDia.add(s.topico_id); restam--;
            }
          }
          while (avancou) {
            avancou = false;
            for (let i = 0; i < filas.length; i++) {
              const fila = filas[(guarda + i) % filas.length];
              if (!fila.length) continue;
              const s = fila[0];
              if (topicosNoDia.has(s.topico_id)) continue;
              if (dia.length && usadas + s.horas > horasDia + EPS) continue;
              fila.shift(); dia.push(s); usadas += s.horas; topicosNoDia.add(s.topico_id);
              restam--; avancou = true;
              if (usadas >= horasDia - 0.25) break;
            }
            if (usadas >= horasDia - 0.25) break;
          }
          if (!dia.length) break;
          plano.push(dia);
          ontemEd = new Set(dia.map(s => s.topico_id + ':' + s.parte));
        }
      } else {
        // Fila única, montada em duas camadas:
        //
        //  1) DENTRO de cada disciplina, o que mais cai vem primeiro.
        //  2) ENTRE as disciplinas, cada uma avança em proporção ao peso que tem
        //     na prova (as questões que o edital dá a ela).
        //
        // Ordenar só pela incidência bruta parecia melhor, mas no teste ele
        // apagava uma disciplina inteira do prazo — inclusive uma que valia 15
        // questões. Para pontuar, é melhor cobrir o topo de TODAS as disciplinas,
        // na proporção do que cada uma vale, do que esgotar duas e zerar outra.
        for (const f of sessoesPorDisc.values()) {
          f.sort((a, b) => (b.prioridade - a.prioridade)
            || (a.ordemEdital[0] - b.ordemEdital[0]) || (a.ordemEdital[1] - b.ordemEdital[1])
            || (a.parte - b.parte));
          // partes do mesmo tópico voltam à ordem natural (1, depois 2)
          f.forEach((s, i) => { s.posDisc = i; });
        }
        const fila = [];
        for (const f of sessoesPorDisc.values()) {
          const cota = pesoDisciplina(f.length ? f[0].disc_id : null);
          for (const s of f) { s.chave = s.posDisc / cota; fila.push(s); }
        }
        // avança em paralelo: a disciplina que vale mais entrega mais sessões
        // no mesmo trecho do plano, e nenhuma fica de fora por completo
        fila.sort((a, b) => (a.chave - b.chave) || (b.prioridade - a.prioridade)
          || (a.ordemEdital[0] - b.ordemEdital[0]) || (a.parte - b.parte));

        let ontem = new Set();
        while (fila.length && guarda++ < 20000) {
          const dia = [];
          let usadas = 0;
          const topicosNoDia = new Set(), porDisc = {};
          // teto de sessões da mesma disciplina no dia: metade, no mínimo 1
          const tetoDisc = Math.max(1, Math.ceil(Math.max(1, horasDia / 2) / 2));
          // A continuação abre o dia: a parte seguinte de um tópico estudado
          // ontem vem antes de tudo. Sem isso, as outras disciplinas passavam
          // na frente e a parte 2 caía dias (às vezes semanas) depois da parte 1.
          for (let i = 0; i < fila.length; ) {
            const s = fila[i];
            const cabe = !dia.length || usadas + s.horas <= horasDia + 0.25;
            if (s.parte > 1 && cabe && ontem.has(s.topico_id + ':' + (s.parte - 1))) {
              fila.splice(i, 1); dia.push(s); usadas += s.horas;
              topicosNoDia.add(s.topico_id);
              porDisc[s.disc_id] = (porDisc[s.disc_id] || 0) + 1;
            } else i++;
          }
          for (let i = 0; i < fila.length; ) {
            const s = fila[i];
            const cheio = dia.length && usadas + s.horas > horasDia + 0.25;
            const repetido = topicosNoDia.has(s.topico_id);
            const demaisDaMesma = (porDisc[s.disc_id] || 0) >= tetoDisc && dia.length;
            if (cheio || repetido || demaisDaMesma) { i++; continue; }
            fila.splice(i, 1);
            dia.push(s); usadas += s.horas;
            topicosNoDia.add(s.topico_id);
            porDisc[s.disc_id] = (porDisc[s.disc_id] || 0) + 1;
            if (usadas >= horasDia - 0.25) break;
          }
          // com prova marcada, hora livre vale mais que variedade: completa o dia
          // mesmo que a disciplina se repita
          if (provaG && provaG > hojeG) {
            for (let i = 0; i < fila.length; ) {
              const s = fila[i];
              if (usadas + s.horas > horasDia + EPS || topicosNoDia.has(s.topico_id) ||
                  fila.findIndex(x => x.topico_id === s.topico_id) < i) { i++; continue; }
              fila.splice(i, 1); dia.push(s); usadas += s.horas; topicosNoDia.add(s.topico_id);
            }
          }
          // nada coube com as restrições: relaxa o teto por disciplina
          if (!dia.length) {
            const s = fila.shift();
            dia.push(s);
          }
          plano.push(dia);
          ontem = new Set(dia.map(s => s.topico_id + ':' + s.parte));
        }
      }

      // os dias vão de hoje à véspera da prova; o que passar disso continua depois
      // dela, e a cobertura diz o que ficou de fora
      const proximoDia = calendario(hojeG, provaG && provaG >= hojeG ? provaG : null, dias);
      const listaDatas = plano.map(() => proximoDia());
      // Apaga só o cronograma DESTE edital, e grava o novo no mesmo pacote: dois pedidos
      // ao mesmo tempo gravavam o plano duas vezes, com as horas em dobro.
      const ordem0 = guardadas.reduce((m, r) => Math.max(m, (Number(r.ordem) || 0) + 1), 0);
      let ordem = ordem0, totalHoras = 0;
      const comandos = [{ sql: 'DELETE FROM cronograma WHERE aluno_id = ? AND edital_id = ? AND topico_id NOT IN ' + FICAM, args: [aluno.id, edital.id, aluno.id, edital.id, comecados] }];
      for (let i = 0; i < plano.length; i++) {
        for (const s of plano[i]) {
          comandos.push({
            sql: 'INSERT INTO cronograma (id, aluno_id, edital_id, topico_id, data, ordem, status, parte, partes, horas) VALUES (?,?,?,?,?,?,?,?,?,?)',
            args: [id(), aluno.id, edital.id, s.topico_id, listaDatas[i], ordem++, 'pendente', s.parte, s.partes, s.horas]
          });
          s.data = listaDatas[i]; totalHoras += s.horas;
        }
      }
      await db.batch(comandos, 'write');
      await guardarAtrasadas(db, aluno.id, []);
      const contaDaProva = { dataProva: provaG, hoje: hojeG, horasDia, diasSemana: dias };
      let cob = cobertura(plano.flat(), contaDaProva), fim = listaDatas[listaDatas.length - 1], nDias = plano.length;
      // ficou algo de fora: tenta aproveitar cada hora livre antes da prova
      if (cob.fora || iniciados.size) {
        const rp = await replanejar(db, aluno.id, edital, iniciados.size ? { forcar: true } : { forcar: true, soSeMelhorar: cob.fora }).catch(() => null);
        if (rp || iniciados.size) {
          const at = await db.execute({ sql: `SELECT c.id, c.topico_id, c.data, c.status, c.parte, c.horas, t.nome AS topico, t.incidencia, d.nome AS disciplina
            FROM cronograma c JOIN topicos t ON t.id = c.topico_id JOIN disciplinas d ON d.id = t.disciplina_id
            WHERE c.aluno_id = ? AND c.edital_id = ? ORDER BY c.ordem`, args: [aluno.id, edital.id] });
          cob = cobertura(at.rows, contaDaProva);
          if (iniciados.size) { fim = (rp && rp.termina_em) || fim; nDias = new Set(at.rows.filter(r => r.status !== 'concluido').map(r => r.data)).size; }
        }
      }
      return res.status(200).json({
        ok: true, itens: ordem - ordem0 + guardadas.length, sessoes: ordem - ordem0 + guardadas.length, assuntos: nAssuntos, dias: nDias,
        horas_totais: Math.round(totalHoras * 10) / 10,
        // a primeira sessão: o site já pede a aula dela enquanto a pessoa espera o plano
        primeira: plano[0] && plano[0][0] ? { topico_id: plano[0][0].topico_id, parte: plano[0][0].parte } : null,
        horas_dia: horasDia, dias_semana: dias,
        ordem_estudo: ordemEscolhida,
        // quanto o dia realmente ficou cheio — é isto que a aluna quer conferir
        sessoes_por_dia: plano.length ? Math.round(((ordem - ordem0) / plano.length) * 10) / 10 : 0,
        termina_em: fim,
        data_prova: provaG, dias_para_prova: diasAte(provaG),
        cobertura: cob
      });
    }

    // GET — visão do dia
    // Antes de mostrar qualquer coisa, o plano se acerta com a realidade:
    // o que ficou para trás volta para os dias que ainda existem.
    let replano = null;
    try { replano = await replanejar(db, aluno.id, edital); } catch (e) { console.error('[plano]', String(e).slice(0, 200)); /* nunca derruba a tela */ }

    const rows = await db.execute({
      sql: `SELECT c.id AS cron_id, c.data, c.ordem, c.status, c.parte, c.partes, c.horas,
                   t.id AS topico_id, t.nome AS topico, t.peso, t.incidencia, d.nome AS disciplina
            FROM cronograma c
            JOIN topicos t ON t.id = c.topico_id
            JOIN disciplinas d ON d.id = t.disciplina_id
            WHERE c.aluno_id = ? AND c.edital_id = ? ORDER BY c.ordem`,
      args: [aluno.id, edital.id]
    });
    if (!rows.rows.length) return res.status(200).json({ sem_cronograma: true, edital: edital.titulo });

    const todos = await distinguir(db, marcarPedacos(semRepetidas(rows.rows, await assuntosRepetidos(db, aluno.id))));
    // o que distingue uma linha de outra com o mesmo nome, igual em toda lista da tela
    const qual = r => ({ parte: r.parte || 1, partes: r.partes || 1, subtitulo: r.subtitulo, pedaco: r.pedaco, pedacos: r.pedacos, homonimo: r.homonimo });
    const hoje = todos.find(r => r.status !== 'concluido') || todos[todos.length - 1];
    const proximos = todos.filter(r => r.ordem > hoje.ordem).slice(0, 12);

    const porDisc = {};
    for (const r of todos) {
      porDisc[r.disciplina] = porDisc[r.disciplina] || { total: 0, concluidos: 0 };
      porDisc[r.disciplina].total++;
      if (r.status === 'concluido') porDisc[r.disciplina].concluidos++;
    }
    const foraDoPrazo = r => r.status !== 'concluido' && !!edital.data_prova && edital.data_prova >= hojeISO() && r.data >= edital.data_prova;
    const tot = totais(todos);

    const cfgD = await db.execute({ sql: 'SELECT horas_dia, dias_semana, ordem_estudo FROM config WHERE aluno_id = ?', args: [aluno.id] });
    // a data da prova tem uma fonte só: editalAtivo (ver _lib.js)
    const dataProvaFinal = edital.data_prova || null;
    const horasDiaAtual = limitarHoras((cfgD.rows[0] || {}).horas_dia);
    const diasSemanaAtual = limitarDias((cfgD.rows[0] || {}).dias_semana);

    const incOk = await db.execute({
      sql: `SELECT COUNT(*) AS com, (SELECT COUNT(*) FROM topicos t2 JOIN disciplinas d2 ON d2.id = t2.disciplina_id WHERE d2.edital_id = ?) AS tudo
            FROM topicos t JOIN disciplinas d ON d.id = t.disciplina_id
            WHERE d.edital_id = ? AND t.incidencia IS NOT NULL`,
      args: [edital.id, edital.id]
    });
    const prioridadePronta = {
      com_nota: Number((incOk.rows[0] || {}).com) || 0,
      total: Number((incOk.rows[0] || {}).tudo) || 0
    };

    // verbos concluídos de cada aula: a tela mostra o que foi feito, e não 8 de 8 porque a aula acabou
    const nomeDaAula = r => r.topico + (Number(r.partes) > 1 ? ' (parte ' + r.parte + ')' : '') + ' — ' + r.disciplina, verbosDe = {};
    for (const p of (await db.execute({ sql: "SELECT assunto, verbo FROM progresso WHERE aluno_id = ? AND status = 'concluido'", args: [aluno.id] })).rows) (verbosDe[p.assunto] = verbosDe[p.assunto] || []).push(p.verbo);

    const assuntoHoje = hoje.topico + (Number(hoje.partes) > 1 ? ' (parte ' + hoje.parte + ')' : '') + ' — ' + hoje.disciplina;
    const prog = await db.execute({
      sql: 'SELECT verbo, status FROM progresso WHERE aluno_id = ? AND assunto = ?',
      args: [aluno.id, assuntoHoje]
    });

    // Últimas aulas que a aluna abriu: o replanejamento empurra para a frente o que não
    // foi concluído e a aula de ontem "sumia" dos dias anteriores (13/12/2026).
    let recentes = [];
    try {
      const ab = await db.execute({
        sql: `SELECT json_extract(detalhe, '$.cron_id') AS cron_id, MAX(criado_em) AS quando FROM eventos
              WHERE aluno_id = ? AND tipo = 'abriu_aula' GROUP BY 1 ORDER BY quando DESC LIMIT 8`,
        args: [aluno.id]
      });
      const porId = {}; todos.forEach(r => { porId[r.cron_id] = r; });
      let ids = ab.rows.map(x => x.cron_id).filter(id => porId[id]);
      // quem estudou antes deste registro: completa com o histórico dos verbos feitos
      if (ids.length < 6) {
        const nome = r => r.topico + (Number(r.partes) > 1 ? ' (parte ' + r.parte + ')' : '') + ' — ' + r.disciplina;
        const porAssunto = {}; todos.forEach(r => { porAssunto[nome(r)] = r.cron_id; });
        const pr = await db.execute({
          sql: 'SELECT assunto, MAX(atualizado_em) AS q FROM progresso WHERE aluno_id = ? GROUP BY assunto ORDER BY q DESC LIMIT 20',
          args: [aluno.id]
        });
        pr.rows.forEach(x => { const id = porAssunto[x.assunto]; if (id && !ids.includes(id)) ids.push(id); });
      }
      recentes = ids.slice(0, 8).map(id => porId[id]).filter(Boolean).map(r => ({
        cron_id: r.cron_id, topico: r.topico, disciplina: r.disciplina, ...qual(r), status: r.status
      }));
    } catch (_) {}

    // quantas aulas atrasadas ainda faltam e em quantos dias de estudo elas ficam em dia
    let atraso = null;
    try {
      const ids = new Set(await lerAtrasadas(db, aluno.id));
      const l = ids.size ? todos.filter(r => ids.has(r.cron_id) && r.status !== 'concluido') : [];
      if (l.length) { const ds = [...new Set(l.map(r => r.data))].sort(); atraso = { aulas: l.length, dias: ds.length, ate: ds[ds.length - 1] }; }
    } catch (_) {}

    return res.status(200).json({
      atraso, recentes,
      edital: edital.titulo, edital_id: edital.id, banca: edital.banca || null, data_prova: dataProvaFinal, dias_para_prova: diasAte(dataProvaFinal),
      formato: (() => { try { return edital.formato ? JSON.parse(edital.formato) : null; } catch (_) { return null; } })(),
      // o app precisa saber com que ritmo o plano foi montado, para mostrar e
      // deixar a aluna corrigir sem refazer o edital inteiro
      horas_dia: horasDiaAtual, dias_semana: diasSemanaAtual,
      ordem_estudo: (cfgD.rows[0] || {}).ordem_estudo || 'prioridade',
      // o que cabe até a prova e o que ficou para depois dela, com os assuntos
      cobertura: cobertura(todos, { dataProva: dataProvaFinal, hoje: hojeISO(), horasDia: horasDiaAtual, diasSemana: diasSemanaAtual }),
      // quantos tópicos já têm nota de incidência: sem isso a ordem é só o edital
      prioridade_pronta: prioridadePronta,
      verbos_hoje: prog.rows.map(r => ({ verbo: r.verbo, status: r.status })),
      // fora_da_prova: não cabe até a véspera. A tela mostra sem data, para não parecer aula marcada depois da prova
      itens: todos.map(r => ({ verbos: verbosDe[nomeDaAula(r)] || [], fora_da_prova: foraDoPrazo(r), cron_id: r.cron_id, topico_id: r.topico_id, topico: r.topico, disciplina: r.disciplina, data: r.data, status: r.status, ordem: r.ordem, ...qual(r), horas: r.horas || null, incidencia: r.incidencia == null ? null : Number(r.incidencia) })),
      hoje: { fora_da_prova: foraDoPrazo(hoje), cron_id: hoje.cron_id, topico_id: hoje.topico_id, topico: hoje.topico, disciplina: hoje.disciplina, data: hoje.data, ...qual(hoje), horas: hoje.horas || null, atrasado: hoje.data < hojeISO() },
      dia_de_hoje: todos.filter(r => r.data === hoje.data).map(r => ({ cron_id: r.cron_id, topico_id: r.topico_id, topico: r.topico, disciplina: r.disciplina, ...qual(r), horas: r.horas || null, status: r.status })),
      proximos: proximos.map(r => ({ topico: r.topico, disciplina: r.disciplina, data: r.data, status: r.status, ...qual(r), horas: r.horas || null })),
      replano,
      resumo: {
        assuntos: tot.assuntos, assuntos_concluidos: tot.assuntos_concluidos, total: tot.sessoes, concluidos: tot.concluidas,
        termina_em: tot.termina_em || '', dias: tot.dias, horas_totais: tot.horas,
        por_disciplina: Object.keys(porDisc).map(nome => ({ nome, total: porDisc[nome].total, concluidos: porDisc[nome].concluidos }))
      }
    });
  } catch (e) {
    return res.status(500).json({ erro: 'Erro interno', detalhe: String(e).slice(0, 200) });
  }
};
