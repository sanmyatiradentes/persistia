// PersisteIA — Leitura do dia (leitura, técnica e Constituição do dia), trilhas
// de 21 dias e "Ouvir o dia". Conteúdo fixo em conteudo/diario.js: todos veem a
// mesma leitura no mesmo dia. O progresso das trilhas fica no aparelho.
//
// O mesmo bloco aparece no site (antes do cadastro) e na aba Método do app:
// cada lugar tem um <div class="ld-raiz" data-modo="site|app">.

(function () {
  var C = window.PERSIS_DIARIO;
  if (!C) return;

  var MESES = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
  var SEMANA = ['domingo','segunda-feira','terça-feira','quarta-feira','quinta-feira','sexta-feira','sábado'];
  var SITE = 'https://www.persisteia.com.br/#leitura';
  var desloc = 0;            // dias de distância de hoje (setas ‹ ›)
  var trilhaAberta = null;   // id da trilha com o detalhe aberto
  var abertos = {};          // cartões abertos pela pessoa (site, no celular)

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }
  function hojeLocal(d) { d = d || new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
  function chaveData(d) {
    return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
  }
  // Número do dia contado a partir de 1/1/2026 — todos veem o mesmo conteúdo no mesmo dia.
  function numeroDia(d) { return Math.round((hojeLocal(d) - new Date(2026, 0, 1)) / 86400000); }
  function item(lista, n) { return lista[((n % lista.length) + lista.length) % lista.length]; }
  function ler(chave, padrao) {
    try { var v = localStorage.getItem(chave); return v ? JSON.parse(v) : padrao; } catch (e) { return padrao; }
  }
  function gravar(chave, v) { try { localStorage.setItem(chave, JSON.stringify(v)); } catch (e) {} }

  function dataDoDia() { var d = hojeLocal(); d.setDate(d.getDate() + desloc); return d; }
  function conteudo(n) {
    if (n == null) n = numeroDia(dataDoDia());
    return { lt: item(C.leituras, n), tec: item(C.tecnicas, n), cf: item(C.constituicao, n), n: n };
  }
  function noApp(raiz) { return raiz && raiz.getAttribute('data-modo') === 'app'; }

  // --- sequência de dias com a leitura aberta ---
  function registrarVisita() {
    var v = ler('persis_leitura_visitas', { ultimo: null, seq: 0 });
    var hoje = chaveData(hojeLocal());
    if (v.ultimo === hoje) return v.seq;
    var ontem = hojeLocal(); ontem.setDate(ontem.getDate() - 1);
    v.seq = (v.ultimo === chaveData(ontem)) ? v.seq + 1 : 1;
    v.ultimo = hoje;
    gravar('persis_leitura_visitas', v);
    return v.seq;
  }

  function botoes(qual, raiz) {
    return '<div class="ld-botoes">' +
      '<button class="ld-btn" data-ld="ouvir" data-qual="' + qual + '">Ouvir</button>' +
      (noApp(raiz)
        ? '<button class="ld-btn" data-ld="perguntar" data-qual="' + qual + '">Perguntar ao Persi</button>'
        : '') +
      '<button class="ld-btn discreto" data-ld="compartilhar" data-qual="' + qual + '">Compartilhar</button>' +
    '</div>';
  }

  // No site, no celular, os cartões vêm recolhidos (css/leitura.css): abertos, os
  // três somavam 4 mil px no meio da página de apresentação. No app, tudo aberto.
  function cartao(qual, extra, cabeca, corpo, raiz, rotulo) {
    var rec = false;   // 13/12/2026: nada recolhido — os cartões vêm inteiros e deslizam para o lado
    return '<article class="ld-card ld-c-' + qual + (extra ? ' ' + extra : '') + (rec ? ' ld-rec' : '') + (abertos[qual] ? ' aberto' : '') + '">' +
      cabeca + '<div class="ld-corpo">' + corpo + '</div>' +
      (rec ? '<button class="ld-mais" data-ld="abrir-card" data-qual="' + qual + '">' + rotulo + '</button>' : '') +
      botoes(qual, raiz) + '</article>';
  }

  function rotuloDia() {
    return desloc === 0 ? 'Hoje' : (desloc === -1 ? 'Ontem' : (desloc === 1 ? 'Amanhã'
      : (desloc < 0 ? 'Há ' + (-desloc) + ' dias' : 'Daqui a ' + desloc + ' dias')));
  }

  function htmlDia(raiz) {
    var d = dataDoDia(), c = conteudo();
    var lt = c.lt, t = c.tec, cf = c.cf;
    return '' +
      '<div class="ld-topo">' +
        '<div class="ld-nav">' +
          '<button class="ld-seta" data-ld="ant" aria-label="Dia anterior">‹</button>' +
          '<div class="ld-dia"><b>' + rotuloDia() + '</b><span>' + SEMANA[d.getDay()] + ', ' + d.getDate() + ' de ' + MESES[d.getMonth()] + '</span>' +
            (desloc ? '<button class="ld-hoje" data-ld="hoje">voltar para hoje</button>' : '') + '</div>' +
          '<button class="ld-seta" data-ld="prox" aria-label="Próximo dia">›</button>' +
        '</div>' +
        '<div class="ld-extra">' +
          (window.PersisCartoes ? '<button class="ld-btn forte" data-ld="janela">📖 Ler em cartões</button>' : '') +
          '<button class="ld-btn" data-ld="ouvir" data-qual="dia">🎧 Ouvir o dia</button>' +
          (noApp(raiz) ? '' : '<button class="ld-btn sino" data-ld="lembrete">🔔 ' + (lembreteLigado() ? 'Lembrete às ' + lembreteLigado() : 'Lembrete diário') + '</button>') +
          '<span class="ld-seq">' + (SEQ > 1 ? '🔥 ' + SEQ + ' dias seguidos' : 'Comece sua sequência hoje') + '</span></div>' +
        (painelLembrete && !noApp(raiz) ? htmlLembrete() : '') +
      '</div>' +
      '<div class="ld-grade ld-carrossel">' +
        cartao('leitura', 'principal',
          '<div class="ld-tag">Leitura do dia · ' + esc(lt.eixo) + '</div>' +
          '<h3 class="ld-tit">' + esc(lt.tema) + '</h3>' +
          '<div class="ld-autor">' + esc(lt.fonte) + '</div>',
          '<p class="ld-texto">' + esc(lt.ideia) + '</p>' +
          '<div class="ld-acao"><strong>Na prática, hoje</strong><p>' + esc(lt.pratica) + '</p></div>' +
          '<p class="ld-pergunta">' + esc(lt.pergunta) + '</p>' +
          '<p class="ld-frase">' + esc(lt.frase) + '</p>',
          raiz, 'Ler a leitura inteira') +
        '' +
          cartao('tecnica', '',
            '<div class="ld-tag">Técnica do dia</div>' +
            '<h3 class="ld-tit">' + esc(t.nome) + '</h3>' +
            '<div class="ld-autor">' + esc(t.origem) + '</div>',
            '<p class="ld-ideia">' + esc(t.em_uma_frase) + '</p>' +
            '<ol class="ld-passos">' + t.como_usar.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join('') + '</ol>' +
            '<p class="ld-ex">' + esc(t.exemplo) + '</p>' +
            '<div class="ld-alerta"><strong>Cuidado</strong><p>' + esc(t.armadilha) + '</p></div>',
            raiz, 'Ver como usar') +
          cartao('cf', '',
            '<div class="ld-tag">Constituição do dia</div>' +
            '<h3 class="ld-tit">' + esc(cf.tema) + '</h3>' +
            '<a class="ld-ref" href="' + esc(cf.link) + '" target="_blank" rel="noopener">' + esc(cf.dispositivo) + ' <span>· ler no Planalto ↗</span></a>',
            '<p class="ld-ideia">' + esc(cf.o_que_diz) + '</p>' +
            '<div class="ld-acao"><strong>Como cai na prova</strong><p>' + esc(cf.como_cai) + '</p></div>' +
            '<div class="ld-alerta"><strong>Pegadinha</strong><p>' + esc(cf.pegadinha) + '</p></div>',
            raiz, 'Ver como cai na prova') +
      '</div>' +
      '<div class="ld-pontos"><span class="on" style="--pc:#0B9F74"></span><span style="--pc:#6D5BF5"></span><span style="--pc:#E0681F"></span><small>arraste para o lado →</small></div>' +
      (noApp(raiz) ? '' :
        '<div class="ld-cta"><p>Quer isso junto do seu cronograma, com aula, questões e revisão de cada assunto do seu edital?</p>' +
        '<button class="btn small" onclick="abrirConta(\'cadastro\')">Começar meus 7 dias grátis</button></div>') +
      htmlTrilhas();
  }

  var COR_TRILHA = ['#0B9F74', '#6D5BF5', '#E0681F', '#1E88E5', '#E0457B', '#C99A06', '#E2553D', '#0E9AA7', '#7CB342', '#8E5BD0'];

  // --- lembrete diário da leitura, sem conta (modelo InspireIA) ---
  var painelLembrete = false;
  function lembreteLigado() { var l = ler('persis_lembrete_leitura', null); return l && l.on ? l.hora : ''; }
  function htmlLembrete() {
    var l = ler('persis_lembrete_leitura', { on: false, hora: '07:00' });
    var suporta = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    var ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    var instalado = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    var corpo;
    if (ios && !instalado) {
      corpo = '<p>No iPhone, a notificação só funciona com a PersisteIA na tela inicial: toque em <b>Compartilhar ⬆</b> e depois em <b>Adicionar à Tela de Início</b>. Abra pelo ícone e ligue o lembrete aqui.</p>';
    } else if (!suporta) {
      corpo = '<p>Este navegador não recebe notificações. Tente pelo Chrome no Android ou pelo app na tela inicial do iPhone.</p>';
    } else {
      corpo = '<p>Todo dia, no horário que você escolher, chega a Leitura do dia no seu celular. Sem cadastro.</p>' +
        '<div class="ld-lem-linha"><label>Horário <input type="time" id="ldLemHora" value="' + esc(l.hora || '07:00') + '"></label>' +
        '<button class="btn small" data-ld="lem-ligar">' + (l.on ? 'Salvar horário' : 'Ligar lembrete') + '</button>' +
        (l.on ? '<button class="ld-btn discreto" data-ld="lem-desligar">Desligar</button>' : '') + '</div>';
    }
    return '<div class="ld-lembrete"><button class="ld-fechar" data-ld="lembrete" aria-label="Fechar">×</button>' +
      '<b>🔔 Lembrete da Leitura do dia</b>' + corpo + '</div>';
  }
  function avisar(t) { if (typeof window.toast === 'function') window.toast(t); else alert(t); }
  // a ligação do aparelho (e a troca de endereço vencido) está em js/cartoes.js, dividida com os lembretes do aluno
  function conectarLeitura(hora, silencioso) {
    return PersisPush.conectar(function (sub) {
      return [{ acao: 'leitura_salvar', inscricao: sub.toJSON(), hora: hora, silencioso: !!silencioso,
        fuso: Intl.DateTimeFormat().resolvedOptions().timeZone }];
    }).then(function () { PersisPush.aviso('leitura', null); });
  }
  function sincronizarLeitura() {
    var hora = lembreteLigado();
    if (!hora || !window.PersisPush || !PersisPush.suporta) return;
    var religar = function () { return conectarLeitura(lembreteLigado() || hora); };
    if (Notification.permission !== 'granted') { PersisPush.aviso('leitura', religar); return; }
    conectarLeitura(hora, true).catch(function (er) { if (!PersisPush.semRede(er)) PersisPush.aviso('leitura', religar); });
  }
  document.addEventListener('persis:push-novo', function () { setTimeout(sincronizarLeitura, 0); });
  function ligarLembrete() {
    var hora = (document.getElementById('ldLemHora') || {}).value || '07:00';
    Notification.requestPermission().then(function (perm) {
      if (perm !== 'granted') { avisar('Sem permissão, não dá para avisar. Libere as notificações do site nos ajustes.'); return; }
      return navigator.serviceWorker.register('/sw.js').then(function () { return conectarLeitura(hora); }).then(function () {
        gravar('persis_lembrete_leitura', { on: true, hora: hora });
        painelLembrete = false; render();
        avisar('Lembrete ligado: todo dia às ' + hora + ' ✓');
      });
    }).catch(function () { avisar('Não consegui ligar agora. Tente de novo.'); });
  }
  function desligarLembrete() {
    if (window.PersisPush) PersisPush.aviso('leitura', null);
    navigator.serviceWorker.ready.then(function (reg) { return reg.pushManager.getSubscription(); }).then(function (sub) {
      if (sub) fetch('/api/push', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ acao: 'leitura_apagar', inscricao: sub.toJSON() }) });
    }).catch(function () {});
    var l = ler('persis_lembrete_leitura', { hora: '07:00' }); l.on = false;
    gravar('persis_lembrete_leitura', l); painelLembrete = false; render();
    avisar('Lembrete desligado');
  }

  // --- trilhas de 21 dias ---
  function estadoTrilhas() { return ler('persis_trilhas', {}); }
  function diaAtualTrilha(s) {
    if (!s) return 0;
    var n = s.feitos.length;
    if (s.feitos.indexOf(chaveData(hojeLocal())) !== -1) return n - 1;
    return Math.min(n, 20);
  }
  function htmlTrilhas() {
    var est = estadoTrilhas();
    var cards = C.trilhas.map(function (t) {
      var s = est[t.id], feitos = s ? s.feitos.length : 0;
      var status = !s ? 'Começar trilha' : (feitos >= 21 ? '✓ Concluída' : 'Continuar · dia ' + Math.min(feitos + 1, 21));
      return '<div class="ld-trilha' + (s ? ' iniciada' : '') + '" style="--tc:' + COR_TRILHA[C.trilhas.indexOf(t) % COR_TRILHA.length] + '">' +
        '<b>' + esc(t.nome) + '</b>' +
        '<p>' + esc(t.subtitulo) + '</p>' +
        '<small>' + esc(t.para_quem) + '</small>' +
        '<div class="ld-barra"><span style="width:' + Math.round(feitos / 21 * 100) + '%"></span></div>' +
        '<button class="ld-btn" data-ld="trilha" data-id="' + esc(t.id) + '">' + status + '</button>' +
      '</div>';
    }).join('');
    return '<div class="ld-trilhas">' +
      '<h3 class="ld-sub">Trilhas de 21 dias</h3>' +
      '<p class="ld-subtxt">Uma ação pequena por dia. O dia seguinte só libera amanhã — hábito vem de constância, não de pressa.</p>' +
      '<div class="ld-trilhas-grade">' + cards + '</div>' +
      (trilhaAberta ? htmlDetalheTrilha(trilhaAberta) : '') +
    '</div>';
  }
  function htmlDetalheTrilha(id) {
    var t = C.trilhas.filter(function (x) { return x.id === id; })[0];
    if (!t) return '';
    var s = estadoTrilhas()[id] || { feitos: [] };
    var feitos = s.feitos.length;
    var jaFezHoje = s.feitos.indexOf(chaveData(hojeLocal())) !== -1;
    var atual = diaAtualTrilha(s), dia = t.dias[atual];
    var acoes;
    if (feitos >= 21) acoes = '<p class="ld-msg">Você concluiu os 21 dias. Agora é seu — continue sem a trilha.</p>';
    else if (jaFezHoje) acoes = '<p class="ld-msg">✓ Feito hoje. O dia ' + (feitos + 1) + ' libera amanhã.</p>';
    else acoes = '<button class="btn small" data-ld="feito" data-id="' + esc(id) + '">✓ Fiz hoje</button>';
    return '<div class="ld-detalhe">' +
      '<button class="ld-fechar" data-ld="fechar" aria-label="Fechar">×</button>' +
      '<div class="ld-tag">Trilha de 21 dias · ' + feitos + ' de 21</div>' +
      '<h3 class="ld-tit">' + esc(t.nome) + '</h3>' +
      '<div class="ld-barra"><span style="width:' + Math.round(feitos / 21 * 100) + '%"></span></div>' +
      '<div class="ld-diatr"><span class="ld-num">Dia ' + (atual + 1) + '</span>' +
        '<h4>' + esc(dia.titulo) + '</h4><p>' + esc(dia.acao) + '</p>' +
        '<p class="ld-pq"><strong>Por quê:</strong> ' + esc(dia.por_que) + '</p>' + acoes + '</div>' +
      '<div class="ld-mapa">' + t.dias.map(function (d, i) {
        var cls = i < feitos ? 'ok' : (i === atual ? 'agora' : '');
        return '<span class="' + cls + '" title="Dia ' + (i + 1) + ' — ' + esc(d.titulo) + '">' + (i < feitos ? '✓' : i + 1) + '</span>';
      }).join('') + '</div>' +
      '<p class="ld-fontes">Base: ' + esc(t.fontes) + '</p>' +
      '<button class="ld-btn discreto" data-ld="recomecar" data-id="' + esc(id) + '">Recomeçar trilha</button>' +
    '</div>';
  }

  // --- desenhar ---
  var SEQ = 0;
  function render() {
    document.querySelectorAll('.ld-raiz').forEach(function (r) { r.innerHTML = htmlDia(r); });
    var tz = document.getElementById('ldTeaser');
    if (tz) {
      var c = conteudo(numeroDia(new Date()));
      tz.innerHTML = '<p class="eyebrow" style="margin-bottom:4px">Leitura do dia · ' + esc(c.lt.eixo) + '</p>' +
        '<h2 style="font-size:1rem">' + esc(c.lt.tema) + '</h2>' +
        '<p class="muted" style="font-size:.78rem; margin:4px 0 10px">Mais a técnica e a Constituição do dia · cerca de 5 min</p>' +
        '<button class="btn ghost small" data-ld="abrir-app">Ler agora</button>';
    }
  }

  // --- ouvir (voz do navegador) ---
  var falando = false;
  function vozPt() {
    var vozes = speechSynthesis.getVoices().filter(function (v) { return /^pt(-|_)BR/i.test(v.lang); });
    var pref = ['Luciana', 'Google português do Brasil', 'Francisca', 'Thalita', 'Microsoft Maria'];
    for (var i = 0; i < pref.length; i++) {
      var v = vozes.filter(function (x) { return x.name.indexOf(pref[i]) === 0; })[0];
      if (v) return v;
    }
    return vozes[0] || null;
  }
  function falar(blocos, botao) {
    if (!('speechSynthesis' in window)) { alert('Seu navegador não tem leitura em voz alta.'); return; }
    if (falando) { pararFala(); return; }
    var frases = [];
    blocos.forEach(function (b) {
      (String(b).match(/[^.!?…]+[.!?…]*/g) || []).forEach(function (f) { f = f.trim(); if (f) frases.push(f); });
    });
    var voz = vozPt();
    falando = true;
    botao.dataset.rotulo = botao.textContent; botao.textContent = 'Parar'; botao.classList.add('falando');
    frases.forEach(function (f, i) {
      var u = new SpeechSynthesisUtterance(f);
      u.lang = 'pt-BR'; u.rate = 1;
      if (voz) u.voice = voz;
      if (i === frases.length - 1) u.onend = pararFala;
      speechSynthesis.speak(u);
    });
  }
  function pararFala() {
    if (window.PersisCartoes) PersisCartoes.pararFala();
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    falando = false;
    document.querySelectorAll('.ld-btn.falando').forEach(function (b) {
      b.classList.remove('falando'); if (b.dataset.rotulo) { b.textContent = b.dataset.rotulo; delete b.dataset.rotulo; }
    });
  }
  function paraVoz(s) {
    return String(s).replace(/\bArts?\.\s*/g, 'artigo ').replace(/§§?\s*/g, 'parágrafo ').replace(/\bCF\/88\b/g, 'Constituição Federal');
  }
  function roteiro(qual, c) {
    c = c || conteudo();
    if (qual === 'leitura') return ['Leitura do dia. ' + c.lt.tema + '.', c.lt.ideia, 'Na prática, hoje. ' + c.lt.pratica, 'Para pensar. ' + c.lt.pergunta, c.lt.frase];
    if (qual === 'tecnica') return ['Técnica do dia. ' + c.tec.nome + '.', c.tec.em_uma_frase, 'Como usar.'].concat(c.tec.como_usar).concat([c.tec.exemplo, 'Cuidado. ' + c.tec.armadilha]);
    if (qual === 'cf') return ['Constituição do dia. ' + c.cf.tema + '. ' + paraVoz(c.cf.dispositivo) + '.', paraVoz(c.cf.o_que_diz), 'Como cai na prova. ' + paraVoz(c.cf.como_cai), 'Pegadinha. ' + paraVoz(c.cf.pegadinha)];
    var d = dataDoDia();
    return ['Olá! Aqui é a Persiste I A, com a leitura do dia. ' + SEMANA[d.getDay()] + ', ' + d.getDate() + ' de ' + MESES[d.getMonth()] + '.']
      .concat(roteiro('leitura', c), roteiro('tecnica', c), roteiro('cf', c))
      .concat(['Isso é tudo por hoje. Um pouco todo dia vence muito de vez em quando. Até amanhã!']);
  }

  function textoPergunta(qual) {
    var c = conteudo();
    if (qual === 'leitura') return 'Li a leitura de hoje, "' + c.lt.tema + '". Como aplico isso na minha rotina de estudo? ';
    if (qual === 'tecnica') return 'Como uso a técnica "' + c.tec.nome + '" nos assuntos do meu edital? ';
    return 'Explique o ' + c.cf.dispositivo + ' (' + c.cf.tema + ') e me dê um exemplo de como a banca cobra. ';
  }
  function perguntar(qual) {
    if (typeof openChat !== 'function' || !document.getElementById('cInput')) return;
    openChat();
    var inp = document.getElementById('cInput');
    inp.value = textoPergunta(qual);
    setTimeout(function () { inp.focus(); }, 200);
  }
  function compartilhar(qual) {
    var c = conteudo(), texto;
    if (qual === 'leitura') texto = c.lt.tema + '\n\n' + c.lt.ideia + '\n\nNa prática, hoje: ' + c.lt.pratica;
    else if (qual === 'tecnica') texto = 'Técnica do dia: ' + c.tec.nome + '\n\n' + c.tec.em_uma_frase + '\n\nCuidado: ' + c.tec.armadilha;
    else texto = 'Constituição do dia: ' + c.cf.dispositivo + ' — ' + c.cf.tema + '\n\n' + c.cf.o_que_diz + '\n\nPegadinha: ' + c.cf.pegadinha + '\n\nTexto oficial: ' + c.cf.link;
    texto += '\n\nLeitura do dia do concurseiro na PersisteIA: ' + SITE;
    if (navigator.share) navigator.share({ title: 'PersisteIA — Leitura do dia', text: texto }).catch(function () {});
    else window.open('https://wa.me/?text=' + encodeURIComponent(texto), '_blank', 'noopener');
  }

  // --- eventos ---
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-ld]');
    if (!b) return;
    var acao = b.getAttribute('data-ld'), raiz = b.closest('.ld-raiz');
    if (acao === 'ant') { desloc--; abertos = {}; pararFala(); render(); }
    else if (acao === 'prox') { desloc++; abertos = {}; pararFala(); render(); }
    else if (acao === 'hoje') { desloc = 0; abertos = {}; pararFala(); render(); }
    else if (acao === 'abrir-card') { abertos[b.dataset.qual] = true; b.closest('.ld-card').classList.add('aberto'); }
    else if (acao === 'ouvir') {
      if (window.PersisCartoes && window.TOKEN) { pararFala(); if (!b.dataset.rotulo) b.dataset.rotulo = b.textContent; PersisCartoes.ouvir(b, roteiro(b.dataset.qual).join(' ')); }
      else falar(roteiro(b.dataset.qual), b);
    }
    else if (acao === 'perguntar') perguntar(b.dataset.qual);
    else if (acao === 'compartilhar') compartilhar(b.dataset.qual);
    else if (acao === 'trilha') { trilhaAberta = b.dataset.id; render(); rolarDetalhe(raiz); }
    else if (acao === 'fechar') { trilhaAberta = null; render(); }
    else if (acao === 'feito') {
      var est = estadoTrilhas(), id = b.dataset.id, hoje = chaveData(hojeLocal());
      var s = est[id] = est[id] || { inicio: hoje, feitos: [] };
      if (s.feitos.indexOf(hoje) === -1 && s.feitos.length < 21) s.feitos.push(hoje);
      gravar('persis_trilhas', est); render(); rolarDetalhe(raiz);
    }
    else if (acao === 'recomecar') {
      if (!confirm('Recomeçar esta trilha do dia 1? O progresso atual será zerado.')) return;
      var est2 = estadoTrilhas(); delete est2[b.dataset.id]; gravar('persis_trilhas', est2); render(); rolarDetalhe(raiz);
    }
    else if (acao === 'abrir-app' && window.PersisCartoes) abrirLeituraCartoes();
    else if (acao === 'janela') abrirLeituraCartoes();
    else if (acao === 'lembrete') { painelLembrete = !painelLembrete; render(); }
    else if (acao === 'lem-ligar') ligarLembrete();
    else if (acao === 'lem-desligar') desligarLembrete();
    else if ((acao === 'abrir-app' || acao === 'ver-metodo') && document.body.classList.contains('sitemode')) {
      if (window.PersisCartoes) PersisCartoes.fechar();
      setTimeout(function () { var r = document.querySelector('.ld-raiz[data-modo="site"] .ld-trilhas'); if (r) r.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 120);
    }
    else if (acao === 'abrir-app' || acao === 'ver-metodo') {
      if (window.PersisCartoes) PersisCartoes.fechar();
      var tab = document.querySelector('.tab[data-scr="metodo"]');
      if (typeof nav === 'function' && tab) nav('metodo', tab);
      setTimeout(function () { var r = document.querySelector('.ld-raiz[data-modo="app"]'); if (r) r.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 120);
    }
  });
  // --- a Leitura do dia em cartões (janela de js/cartoes.js) ---
  function trilhaDeHoje() {
    var est = estadoTrilhas(), hoje = chaveData(hojeLocal());
    for (var i = 0; i < C.trilhas.length; i++) {
      var t = C.trilhas[i], s = est[t.id];
      if (s && s.feitos.length < 21) return { t: t, s: s, feitoHoje: s.feitos.indexOf(hoje) !== -1 };
    }
    return null;
  }
  function htmlTrilhaCartao() {
    var x = trilhaDeHoje();
    if (!x) return '<p>Quer criar um hábito novo? As <b>trilhas de 21 dias</b> trazem uma ação pequena por dia.</p>';
    var n = x.s.feitos.length, dia = x.t.dias[diaAtualTrilha(x.s)];
    return '<div class="pc-caixa" style="text-align:left; color:var(--ink)"><strong>' + esc(x.t.nome) + ' · ' + n + ' de 21</strong>' +
      (x.feitoHoje ? '<p>✓ Feito hoje. O dia ' + (n + 1) + ' libera amanhã.</p>'
        : '<p><b>Dia ' + (n + 1) + ': ' + esc(dia.titulo) + '.</b> ' + esc(dia.acao) + '</p>' +
          '<button class="pc-btn p" style="margin-top:8px; width:100%" data-ldc="feito" data-id="' + esc(x.t.id) + '">✓ Fiz hoje</button>') + '</div>';
  }
  var ultLembrete = 0;
  window.abrirLeituraDoLembrete = function () {
    if (Date.now() - ultLembrete < 6000) return;   // notificação chega por dois caminhos (bilhete e endereço)
    ultLembrete = Date.now();
    abrirLeituraCartoes();
  };
  window.abrirLeituraCartoes = function () {
    if (!window.PersisCartoes) return;
    pararFala();
    var d = hojeLocal(), c = conteudo(numeroDia(d)), lt = c.lt, t = c.tec, cf = c.cf;
    var cards = [
      { classe: 'pc-c-ldcapa', ouvir: roteiro('dia', c)[0],
        html: '<img src="/icone-192.png" alt="" width="64" height="64"><p class="pc-sub">Leitura do dia · ' + SEMANA[d.getDay()] + ', ' + d.getDate() + ' de ' + MESES[d.getMonth()] + '</p>' +
          '<h2>' + esc(lt.tema) + '</h2><p>Uma ideia com base em pesquisa, uma técnica e um artigo da Constituição. Cerca de 5 minutos.</p>' +
          '<p><b>' + (SEQ > 1 ? '🔥 ' + SEQ + ' dias seguidos' : '🔥 Primeiro dia da sua sequência') + '</b></p><p class="pc-dica">Deslize → ou toque em 🎧 Ouvir tudo</p>' },
      { classe: 'pc-c-ldleitura', estilo: '--tg:var(--accent)', ouvir: roteiro('leitura', c).join(' '),
        html: '<span class="pc-tag">📖 ' + esc(lt.eixo) + '</span><h3>' + esc(lt.tema) + '</h3><p class="pc-fonte">' + esc(lt.fonte) + '</p>' +
          '<p>' + esc(lt.ideia) + '</p>' },
      { classe: 'pc-c-ldpratica', estilo: '--tg:var(--warm)', ouvir: ['Na prática, hoje. ' + lt.pratica, 'Para pensar. ' + lt.pergunta, lt.frase].join(' '),
        html: '<span class="pc-tag">✅ Na prática, hoje</span><h3>' + esc(lt.pratica) + '</h3>' +
          '<p class="pc-destaque">' + esc(lt.pergunta) + '</p><p class="pc-frase">' + esc(lt.frase) + '</p>' +
          '<div class="pc-acoes">' + (window.TOKEN ? '<button class="pc-btn" data-ldc="perguntar" data-qual="leitura">💬 Perguntar ao Persi</button>' : '') +
          '<button class="pc-btn discreto" data-ldc="compartilhar" data-qual="leitura">Compartilhar</button></div>' },
      { classe: 'pc-c-ldtecnica', estilo: '--tg:var(--violet)', ouvir: roteiro('tecnica', c).join(' '),
        html: '<span class="pc-tag">🧠 Técnica do dia</span><h3>' + esc(t.nome) + '</h3><p class="pc-fonte">' + esc(t.origem) + '</p>' +
          '<p><b>' + esc(t.em_uma_frase) + '</b></p><ol class="pc-passos">' + t.como_usar.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join('') + '</ol>' +
          '<p>' + esc(t.exemplo) + '</p><div class="pc-caixa alerta"><strong>Cuidado</strong><p>' + esc(t.armadilha) + '</p></div>' +
          (window.TOKEN ? '<div class="pc-acoes"><button class="pc-btn" data-ldc="perguntar" data-qual="tecnica">💬 Como usar no meu edital?</button></div>' : '') },
      { classe: 'pc-c-ldcf', estilo: '--tg:var(--d5)', ouvir: roteiro('cf', c).join(' '),
        html: '<span class="pc-tag">⚖️ Constituição do dia</span><h3>' + esc(cf.tema) + '</h3>' +
          '<a class="pc-ref" href="' + esc(cf.link) + '" target="_blank" rel="noopener">' + esc(cf.dispositivo) + ' · ler no Planalto ↗</a>' +
          '<p>' + esc(cf.o_que_diz) + '</p><div class="pc-caixa"><strong>Como cai na prova</strong><p>' + esc(cf.como_cai) + '</p></div>' +
          '<div class="pc-caixa alerta"><strong>Pegadinha</strong><p>' + esc(cf.pegadinha) + '</p></div>' +
          (window.TOKEN ? '<div class="pc-acoes"><button class="pc-btn" data-ldc="perguntar" data-qual="cf">💬 Pedir um exemplo de questão</button></div>' : '') },
      { classe: 'pc-c-fim', ouvir: 'Isso é tudo por hoje. Um pouco todo dia vence muito de vez em quando. Até amanhã!',
        html: '<div class="pc-fogo">🌱</div><h2>Leitura feita!</h2><p>Um pouco todo dia vence muito de vez em quando.</p>' +
          '<div id="ldcTrilha" style="width:100%">' + htmlTrilhaCartao() + '</div>' +
          '<div class="pc-acoes"><button class="pc-btn branco" data-ld="ver-metodo">Ver as trilhas de 21 dias</button></div>' }
    ];
    PersisCartoes.abrir(cards, { fimRotulo: 'Concluir' });
  };
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-ldc]'); if (!b) return;
    var a = b.dataset.ldc;
    if (a === 'perguntar') { PersisCartoes.fechar(); setTimeout(function () { perguntar(b.dataset.qual); }, 80); }
    else if (a === 'compartilhar') compartilhar(b.dataset.qual);
    else if (a === 'feito') {
      var est = estadoTrilhas(), id = b.dataset.id, hoje = chaveData(hojeLocal());
      var s = est[id] = est[id] || { inicio: hoje, feitos: [] };
      if (s.feitos.indexOf(hoje) === -1 && s.feitos.length < 21) s.feitos.push(hoje);
      gravar('persis_trilhas', est);
      var box = document.getElementById('ldcTrilha'); if (box) box.innerHTML = htmlTrilhaCartao();
      render();
    }
  });

  function rolarDetalhe(raiz) {
    var alvo = (raiz || document).querySelector('.ld-detalhe');
    if (alvo) alvo.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  document.addEventListener('scroll', function (e) {
    var g = e.target; if (!g.classList || !g.classList.contains('ld-carrossel')) return;
    var cards = g.querySelectorAll('.ld-card'), i = 0, melhor = 1e9;
    cards.forEach(function (c, k) { var d = Math.abs(c.offsetLeft - g.scrollLeft - g.offsetLeft); if (d < melhor) { melhor = d; i = k; } });
    var pts = g.parentNode.querySelectorAll('.ld-pontos span');
    pts.forEach(function (p, k) { p.classList.toggle('on', k === i); });
  }, true);
  document.addEventListener('click', function (e) {
    var p = e.target.closest('.ld-pontos span'); if (!p) return;
    var pts = Array.prototype.slice.call(p.parentNode.querySelectorAll('span')), k = pts.indexOf(p);
    var g = p.parentNode.parentNode.querySelector('.ld-carrossel'), c = g && g.querySelectorAll('.ld-card')[k];
    if (c) g.scrollTo({ left: c.offsetLeft - g.offsetLeft, behavior: 'smooth' });
  });

  function iniciar() {
    SEQ = registrarVisita();
    render();
    // veio da notificação do lembrete: abre a leitura em cartões (só neste caso a janela abre sozinha)
    if (/[?&]leitura=1/.test(location.search)) {
      setTimeout(function () {
        try { history.replaceState(history.state, '', location.pathname + '#leitura'); } catch (x) {}
        window.abrirLeituraDoLembrete();
      }, 700);
    }
    if ('speechSynthesis' in window) speechSynthesis.getVoices();
    setTimeout(sincronizarLeitura, 6000);   // se o aparelho perdeu a ligação, refaz sozinho (ou avisa)
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
})();
