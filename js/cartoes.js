// PersisteIA — janela de cartões (como a InspireIA): o estudo do dia, as questões, a revisão
// e a Leitura do dia abrem por cima da tela, um cartão por vez, deslizando com o dedo.
// Cada cartão tem 🎧 Ouvir (voz natural gravada na primeira vez que alguém toca, guardada
// para todos; sem conta ou sem internet, a voz do aparelho) e o topo tem 🎧 Ouvir tudo.
// Aqui também ficam os lembretes por notificação (painel 🔔) e o botão claro/escuro.
// Usa o que o app já tem carregado: CONT (aula), REAL (plano), REV (revisão), TOKEN.

(function () {
  function $(id) { return document.getElementById(id); }
  function e(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function ler(k, p) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : p; } catch (x) { return p; } }
  function gravar(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (x) {} }
  function hojeChave() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function g(nome) { return typeof window[nome] === 'function' ? window[nome] : null; }
  function mdx(t) { var f = g('md'); return f ? f(t) : e(t); }
  function sem(t) { var f = g('semMd'); return f ? f(t) : String(t || '').replace(/[*_#`]/g, ''); }
  function aviso(t) { var f = g('toast'); if (f) f(t); }
  var instalado = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  var modoApp = instalado || /[?&]app=1/.test(location.search);
  var ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  // ---------- tema claro/escuro ----------
  function escuroAgora() {
    var t = document.documentElement.dataset.theme;
    return t === 'dark' || (t !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  }
  function pintarTema() {
    var esc = escuroAgora();
    var b = $('temaBtn'); if (b) { b.textContent = esc ? '☀' : '☾'; b.title = esc ? 'Usar o claro' : 'Usar o escuro'; }
    var m = document.querySelector('meta[name="theme-color"]');
    if (m && !document.body.classList.contains('sitemode')) m.setAttribute('content', esc ? '#0A0F0D' : '#0B9F74');
  }
  window.alternarTema = function () {
    var novo = escuroAgora() ? 'light' : 'dark';
    document.documentElement.dataset.theme = novo;
    try { localStorage.setItem('persis_tema', novo); } catch (x) {}
    pintarTema();
    try { if (g('desenharInfografico')) desenharInfografico(); } catch (x) {}
  };
  try { window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', pintarTema); } catch (x) {}

  // ---------- progresso no cartão do assunto ----------
  window.progressoHero = function (n) {
    n = Math.max(0, Math.min(8, Number(n) || 0));
    var b = $('hnBarra'); if (b) b.style.width = Math.round(n / 8 * 100) + '%';
    var t = $('hnProgTxt'); if (t) t.textContent = n + ' de 8 verbos feitos';
    var c = $('hnComecar'); if (c) c.textContent = n ? '▶ Continuar' : '▶ Começar o estudo';
  };
  window.atalhoRevisao = function () {
    if (window.REV && ((REV.questoes || []).length || REV.fc_vencidos || (REV.caderno || {}).ativos)) abrirEstudoCartoes('revisao');
    else if (g('irRevisar')) irRevisar();
  };
  function pintarAtalhos() {
    var el = $('atRev'); if (!el || !window.REV) return;
    var nq = (REV.questoes || []).length, fc = REV.fc_vencidos || 0;
    fc = fc ? qtdCartoes(fc) : '';   // a dose do dia e o total, como nas outras telas
    el.textContent = nq ? nq + (nq === 1 ? ' questão' : ' questões') + (fc ? ' · ' + fc : '') : (fc ? fc + ' para hoje' : 'em dia ✓');
  }

  // ---------- 🎧 voz ----------
  var SILENCIO = 'data:audio/mpeg;base64,//NAxAAAAANIAAAAAExBTUUDAAkIAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD/80LEAAAAA0gAAAAATEFNRQMACQgABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD/80DEAAAAA0gAAAAATEFNRQMACQgABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAP/zQsQAAAADSAAAAABMQU1FAwAJCAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAP/zQMQAAAADSAAAAABMQU1FAwAJCAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
  var elAudio = null;   // um tocador só: o iPhone só deixa tocar o que foi liberado num toque
  function tocador() { if (!elAudio) { elAudio = new Audio(); elAudio.preload = 'auto'; } return elAudio; }
  var memo = ler('persis_voz_memo', {});   // texto (resumido) → endereço do MP3
  function chaveMemo(t) { var h = 0; for (var i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; return t.length + ':' + h; }
  function pedacos(t) {
    var frases = String(t).match(/[^.!?…]+[.!?…]*\s*/g) || [String(t)], out = [], at = '';
    frases.forEach(function (f) { if ((at + f).length > 1800 && at) { out.push(at.trim()); at = f; } else at += f; });
    if (at.trim()) out.push(at.trim());
    return out;
  }
  function paraVoz(t) {
    return String(t || '').replace(/\bArts?\.\s*/g, 'artigo ').replace(/§§?\s*/g, 'parágrafo ').replace(/\bCF\/88\b/g, 'Constituição Federal')
      .replace(/\bEC\b/g, 'Emenda Constitucional').replace(/\s+/g, ' ').trim();
  }
  function urlDaVoz(texto) {
    var k = chaveMemo(texto);
    if (memo[k]) return Promise.resolve(memo[k]);
    if (!window.TOKEN) return Promise.reject('sem conta');
    return fetch('/api/voz', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + TOKEN }, body: JSON.stringify({ texto: texto }) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok || !j.url) throw j.erro || r.status; return j.url; }); })
      .then(function (u) { memo[k] = u; var ks = Object.keys(memo); if (ks.length > 400) delete memo[ks[0]]; gravar('persis_voz_memo', memo); return u; });
  }
  function vozPt() {
    var vs = speechSynthesis.getVoices().filter(function (v) { return /^pt(-|_)BR/i.test(v.lang); });
    var boa = vs.filter(function (x) { return /aprimorad|enhanced|premium|natural|neural/i.test(x.name); })[0];
    if (boa) return boa;
    var pref = ['Luciana', 'Google português do Brasil', 'Francisca', 'Thalita', 'Microsoft Maria'];
    for (var i = 0; i < pref.length; i++) { var v = vs.filter(function (x) { return x.name.indexOf(pref[i]) === 0; })[0]; if (v) return v; }
    return vs[0] || null;
  }
  if ('speechSynthesis' in window) speechSynthesis.getVoices();

  var fala = null;   // {botao, parado}
  function rotular(b, t, ativo) { if (!b) return; b.textContent = t; b.classList.toggle('falando', !!ativo); }
  function pararFala() {
    if (fala) { fala.parado = true; rotular(fala.botao, fala.rotulo, false); }
    fala = null;
    if (elAudio) { elAudio.pause(); elAudio.onended = elAudio.onerror = null; }
    if ('speechSynthesis' in window) speechSynthesis.cancel();
  }
  // texto: o que ler; aoFim: usado pelo "Ouvir tudo" para passar ao próximo cartão
  function ouvir(botao, texto, aoFim) {
    var era = fala && fala.botao === botao;
    pararFala();
    if (era || !texto) return;
    var st = fala = { botao: botao, rotulo: botao.dataset.rotulo || '🎧 Ouvir', parado: false };
    var partes = pedacos(paraVoz(texto)), i = 0;
    function fim() { if (st.parado) return; rotular(botao, st.rotulo, false); fala = null; if (aoFim) aoFim(); }
    function aparelho(resto) {
      if (st.parado) return;
      if (!('speechSynthesis' in window)) { fim(); return; }
      rotular(botao, '⏹ Parar', true);
      var frases = (resto.match(/[^.!?…]+[.!?…]*/g) || [resto]).map(function (f) { return f.trim(); }).filter(Boolean);
      var voz = vozPt();
      frases.forEach(function (f, k) {
        var u = new SpeechSynthesisUtterance(f); u.lang = 'pt-BR'; u.rate = 1; if (voz) u.voice = voz;
        if (k === frases.length - 1) u.onend = fim;
        speechSynthesis.speak(u);
      });
    }
    if (!window.TOKEN) { aparelho(partes.join(' ')); return; }
    // libera o tocador dentro do toque (o iPhone recusa tocar depois de uma espera)
    var a = tocador();
    try { a.src = SILENCIO; a.play().catch(function () {}); } catch (x) {}
    rotular(botao, '⏳ Preparando a voz…', true);
    (function seguinte() {
      if (st.parado) return;
      if (i >= partes.length) { fim(); return; }
      urlDaVoz(partes[i]).then(function (url) {
        if (st.parado) return;
        a.onended = function () { i++; seguinte(); };
        a.onerror = function () { aparelho(partes.slice(i).join(' ')); };
        a.src = url;
        rotular(botao, '⏹ Parar', true);
        a.play().catch(function () { aparelho(partes.slice(i).join(' ')); });
        if (partes[i + 1]) urlDaVoz(partes[i + 1]).catch(function () {});
      }).catch(function () { aparelho(partes.slice(i).join(' ')); });
    })();
  }

  // ---------- janela de cartões ----------
  var CARDS = [], tudo = false, aoFecharJanela = null;
  function montarJanela() {
    if ($('pc')) return;
    var d = document.createElement('div');
    d.id = 'pc'; d.hidden = true; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true');
    d.innerHTML = '<div class="pc-janela">' +
      '<div class="pc-topo"><div class="pc-pontos" id="pcPontos"></div>' +
      '<button class="pc-mini" id="pcTudo">🎧 Ouvir tudo</button><button class="pc-mini pc-x" id="pcFechar" aria-label="Fechar">×</button></div>' +
      '<div class="pc-trilho" id="pcTrilho"></div>' +
      '<div class="pc-rodape"><button class="pc-nav" id="pcAnt">‹ Voltar</button><button class="pc-nav p" id="pcProx">Próximo</button></div>' +
      '</div>';
    document.body.appendChild(d);
    $('pcTrilho').addEventListener('scroll', function () { posicao(atual()); }, { passive: true });
    d.addEventListener('click', function (ev) { if (ev.target === d) fechar(); });
    $('pcFechar').onclick = fechar;
    $('pcAnt').onclick = function () { ir(-1); };
    $('pcProx').onclick = function () { if (atual() >= CARDS.length - 1) fechar(); else ir(1); };
    $('pcTudo').onclick = ouvirTudo;
  }
  function atual() { var t = $('pcTrilho'), w = t.clientWidth; return w ? Math.round(t.scrollLeft / w) : 0; }
  function posicao(i) {
    [].forEach.call($('pcPontos').children, function (p, k) { p.classList.toggle('f', k <= i); });
    $('pcAnt').style.visibility = i === 0 ? 'hidden' : '';
    $('pcProx').textContent = i >= CARDS.length - 1 ? (CARDS.fimRotulo || 'Concluir') : 'Próximo';
    $('pcTudo').style.display = CARDS.some(function (c) { return c.ouvir; }) ? '' : 'none';
  }
  function ir(delta) { var t = $('pcTrilho'); t.scrollBy({ left: delta * t.clientWidth, behavior: 'smooth' }); }
  function irPara(i) { var t = $('pcTrilho'); t.scrollTo({ left: i * t.clientWidth, behavior: 'smooth' }); }

  // cards: [{html, ouvir (texto), classe, estilo}]
  function abrir(cards, op) {
    op = op || {};
    montarJanela(); pararTudo(); pararFala();
    CARDS = cards; CARDS.fimRotulo = op.fimRotulo; aoFecharJanela = op.aoFechar || null;
    $('pcTrilho').innerHTML = cards.map(function (c, i) {
      return '<section class="pc-card ' + (c.classe || '') + '"' + (c.estilo ? ' style="' + c.estilo + '"' : '') + ' data-i="' + i + '">' +
        (c.ouvir ? '<button class="pc-ouvir" data-pc-ouvir="' + i + '">🎧 Ouvir</button>' : '') + c.html + '</section>';
    }).join('');
    $('pcPontos').innerHTML = cards.map(function () { return '<i></i>'; }).join('');
    $('pc').hidden = false;
    document.body.classList.add('pc-aberto');
    var t = $('pcTrilho'), ini = op.inicio || 0;
    t.style.scrollBehavior = 'auto'; t.scrollLeft = ini * t.clientWidth; t.style.scrollBehavior = '';
    posicao(ini);
    if (op.depois) op.depois();
    try { if (!history.state || !history.state.cartoes) history.pushState({ tela: g('telaAtual') ? telaAtual() : 'hoje', cartoes: true }, '', location.hash || '#hoje'); } catch (x) {}
  }
  function fechar(doVoltar) {
    if (!$('pc') || $('pc').hidden) return;
    pararTudo(); pararFala();
    $('pc').hidden = true;
    document.body.classList.remove('pc-aberto');
    if (doVoltar !== 'popstate') { try { if (history.state && history.state.cartoes) history.back(); } catch (x) {} }
    var f = aoFecharJanela; aoFecharJanela = null; if (f) f();
  }
  window.addEventListener('popstate', function (ev) { if ($('pc') && !$('pc').hidden && !(ev.state && ev.state.cartoes)) fechar('popstate'); });
  document.addEventListener('keydown', function (ev) {
    if (!$('pc') || $('pc').hidden) return;
    if (ev.key === 'Escape') fechar();
    if (ev.key === 'ArrowRight') ir(1);
    if (ev.key === 'ArrowLeft') ir(-1);
  });
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-pc-ouvir]');
    if (b) { pararTudo(); var c = CARDS[Number(b.dataset.pcOuvir)]; ouvir(b, c && c.ouvir); }
  });

  function botaoTudo(at) { var b = $('pcTudo'); if (b) { b.textContent = at ? '⏹ Parar' : '🎧 Ouvir tudo'; b.classList.toggle('falando', at); } }
  function pararTudo() { if (tudo) { tudo = false; botaoTudo(false); } }
  function ouvirTudo() {
    if (tudo) { pararTudo(); pararFala(); return; }
    var i = atual();
    tudo = true; botaoTudo(true);
    (function seguir() {
      if (!tudo || $('pc').hidden) return;
      while (i < CARDS.length && !CARDS[i].ouvir) i++;
      if (i >= CARDS.length) { pararTudo(); return; }
      var k = i++;
      irPara(k);
      ouvir(document.querySelector('[data-pc-ouvir="' + k + '"]'), CARDS[k].ouvir, seguir);
    })();
  }
  window.PersisCartoes = { abrir: abrir, fechar: fechar, ouvir: ouvir, pararFala: pararFala };

  // ---------- o estudo do dia em cartões ----------
  function cardTarefa(id, rotulo) {
    return '<button class="pc-btn" data-pc-tarefa="' + id + '">' + rotulo + '</button>';
  }
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-pc-tarefa], [data-pc-acao]');
    if (!b) return;
    var id = b.dataset.pcTarefa, acao = b.dataset.pcAcao;
    // a Leitura troca os cartões na mesma janela (fechar e reabrir faria o "voltar" fechar a nova)
    if (acao === 'leitura' && g('abrirLeituraCartoes')) { abrirLeituraCartoes(); return; }
    // O "voltar" dos cartões chega depois, em tempo que varia: se a tela nova abrisse antes, ele a fechava.
    var volta = !!(history.state && history.state.cartoes), foi = false;
    var abrirTela = function () {
      if (foi) return; foi = true;
      if (id) { if (g('tg')) tg(id, true); var el = $(id); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
      else if (acao === 'leitor' && g('openLeitor')) openLeitor();
      else if (acao === 'cine' && g('abrirCine')) abrirCine();
      else if (acao === 'revisao' && g('abrirRevisao')) abrirRevisao();
      else if (acao === 'cartoes' && g('irRevisar')) irRevisar();
      else if (acao === 'caderno' && g('abrirCaderno')) abrirCaderno();
      else if (acao === 'lembretes') abrirLembretes();
    };
    if (volta) window.addEventListener('popstate', function () { setTimeout(abrirTela, 30); }, { once: true });
    fechar();
    setTimeout(abrirTela, volta ? 700 : 60);
  });

  function cardRevisao() {
    var R = window.REV; if (!R) return null;
    var nq = (R.questoes || []).length, fc = R.fc_vencidos || 0, cad = (R.caderno || {}).ativos || 0;
    if (!nq && !fc && !cad) return null;
    var lista = (R.assuntos || []).slice(0, 4).map(function (a) { return '<li>' + e(a.topico + (g('qualAula') ? qualAula(a, true) : '')) + (a.reforco ? ' <small>(reforço)</small>' : '') + '</li>'; }).join('');
    return {
      classe: 'pc-c-revisao',
      html: '<span class="pc-tag" style="--tg:var(--warm)">🔁 Revisão de hoje' + (R.minutos ? ' · ~' + R.minutos + ' min' : '') + '</span>' +
        '<h3>Antes do assunto novo, relembre</h3>' +
        '<p>Relembrar no ponto certo é o que impede o esquecimento, e leva poucos minutos.</p>' +
        (lista ? '<ul class="pc-lista">' + lista + '</ul>' : '') +
        '<div class="pc-acoes">' +
        (nq ? '<button class="pc-btn p" data-pc-acao="revisao">Começar a revisão (' + nq + ')</button>' : '') +
        (fc ? '<button class="pc-btn" data-pc-acao="cartoes">Revisar ' + qtdCartoes(fc) + '</button>' : '') +
        (cad ? '<button class="pc-btn" data-pc-acao="caderno">Caderno de erros (' + cad + ')</button>' : '') + '</div>'
    };
  }

  // questões dentro do cartão, uma por vez
  var QZ = null;
  function cardQuestoes(C) {
    var conferindo = window.API && window.TOKEN && !C.conferido_em && !window.CONFERENCIA_FALHOU;
    var fmt = (window.Q_FMT === 'me' && (C.questoes_me || []).length) ? 'me' : 'ce';
    var lista = fmt === 'me' ? (C.questoes_me || []) : (C.questoes || []);
    if (!lista.length && !conferindo) return null;
    QZ = { fmt: fmt, lista: lista, i: 0, certas: 0, feitas: 0 };
    return {
      classe: 'pc-c-quiz',
      html: '<span class="pc-tag" style="--tg:var(--d5)">✍️ Treinar · questões no estilo da banca</span>' +
        (conferindo
          ? '<h3>Conferindo as questões</h3><p>Cada questão é resolvida de novo e, quando envolve lei, comparada com o texto oficial. A que deixar dúvida sai. Elas aparecem na tela Hoje.</p>' + cardTarefa('t-raciocinar', 'Ver as questões')
          : '<div id="pcQuiz"></div>')
    };
  }
  function pintarQuiz() {
    var box = $('pcQuiz'); if (!box || !QZ) return;
    if (QZ.i >= QZ.lista.length) {
      var pct = QZ.feitas ? Math.round(100 * QZ.certas / QZ.feitas) : 0;
      box.innerHTML = '<h3>' + (pct >= 70 ? '🎯 ' : '') + QZ.certas + ' de ' + QZ.feitas + ' certas</h3>' +
        '<p>' + (QZ.certas === QZ.feitas ? 'Gabaritou! Nenhum erro para o caderno hoje. Essas questões voltam na revisão no dia certo para fixar.' : pct >= 70 ? 'Muito bem. O que você errou já está no caderno de erros e volta na revisão.' : 'Os erros foram para o caderno de erros: eles voltam na revisão até você acertar duas vezes seguidas.') + '</p>' +
        cardTarefa('t-raciocinar', 'Ver todas as questões');
      return;
    }
    var q = QZ.lista[QZ.i];
    var alts = QZ.fmt === 'me'
      ? (q.alternativas || []).map(function (a, k) { return '<button class="pc-alt" data-pc-resp="' + k + '">' + String.fromCharCode(65 + k) + ') ' + e(a) + '</button>'; }).join('')
      : '<button class="pc-alt" data-pc-resp="1">Certo</button><button class="pc-alt" data-pc-resp="0">Errado</button>';
    box.innerHTML = '<p class="pc-sub">Questão ' + (QZ.i + 1) + ' de ' + QZ.lista.length + ' · ' + (QZ.fmt === 'me' ? 'múltipla escolha' : 'certo ou errado') + (g('seloDaQuestao') ? seloDaQuestao(q) : '') + '</p>' +
      (g('mesmoTextoDe') && mesmoTextoDe(QZ.lista, QZ.i) >= 0 ? enunciadoHtml(QZ.lista, QZ.i) : '<h3 class="pc-enun">' + e(q.enunciado) + '</h3>') + '<div class="pc-alts' + (QZ.fmt === 'ce' ? ' ce' : '') + '">' + alts + '</div>' + (g('fonteDaQuestao') ? fonteDaQuestao(q) : '') + '<div id="pcFb"></div>';
  }
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-pc-resp]');
    if (b && QZ && !b.disabled) {
      var q = QZ.lista[QZ.i], esc = Number(b.dataset.pcResp), ok, certa;
      if (QZ.fmt === 'me') { ok = esc === q.correta; certa = 'A correta é a ' + String.fromCharCode(65 + q.correta) + ').'; }
      else { ok = (esc === 1) === !!q.gabarito; certa = 'O gabarito é ' + (q.gabarito ? 'Certo' : 'Errado') + '.'; }
      document.querySelectorAll('#pcQuiz [data-pc-resp]').forEach(function (x) {
        x.disabled = true;
        var v = Number(x.dataset.pcResp);
        if (QZ.fmt === 'me' ? v === q.correta : (v === 1) === !!q.gabarito) x.classList.add('ok');
      });
      if (!ok) b.classList.add('no');
      QZ.feitas++; if (ok) QZ.certas++;
      $('pcFb').innerHTML = '<div class="pc-fb ' + (ok ? 'ok' : 'no') + '"><b>' + (ok ? 'Você acertou!' : certa) + '</b> ' + mdx(q.comentario || '') + (g('fonteDaQuestao') ? fonteDaQuestao(q, true) : '') +
        (ok ? '' : '<small>↳ foi para o seu caderno de erros e volta na revisão</small>') + '</div>' +
        '<button class="pc-btn p" data-pc-qprox="1">' + (QZ.i + 1 < QZ.lista.length ? 'Próxima questão' : 'Ver resultado') + '</button>';
      try { if (g('registrarResposta')) registrarResposta(QZ.fmt, QZ.i, q, ok); } catch (x) {}
      try {
        if (g('evento')) evento('questao', 'raciocinar', QZ.fmt === 'me' ? { n: QZ.i + 1, formato: 'me', respondeu_certo: ok } : { n: QZ.i + 1, respondeu_certo: ok },
          QZ.i + 1 >= QZ.lista.length ? 'concluido' : 'em_andamento');
      } catch (x) {}
      return;
    }
    if (ev.target.closest('[data-pc-qprox]') && QZ) { QZ.i++; pintarQuiz(); var c = ev.target.closest('.pc-card'); if (c) c.scrollTop = 0; }
  });

  // parágrafo com trecho apontado pela checagem leva o aviso logo abaixo, também nesta janela
  function comAviso(p, campo) {
    var t = sem(p), l = ((window.CONT && CONT.revisar) || []).filter(function (x) { return x.campo === campo && t.indexOf(x.trecho) >= 0; });
    return '<p' + (l.length ? ' class="rev-tr" data-rev="' + e(l.map(function (x) { return x.motivo; }).join('; ')) + '"' : '') + '>' + mdx(p) + '</p>';
  }
  function macete(a) {
    a = a || {};
    var rev = ((window.CONT && CONT.revisar) || []).filter(function (x) { return x.campo === 'macete'; });
    var itens = (a.itens || []).map(function (x) { return String(x || '').trim(); }).filter(Boolean);
    if (!a.sigla && !itens.length) return null;
    return {
      classe: 'pc-c-macete',
      ouvir: 'Macete. ' + (a.sigla ? String(a.sigla).split('').join(', ') + '. ' : '') + itens.join('. '),
      html: '<span class="pc-tag" style="--tg:var(--d6)">💡 Macete</span>' +
        (a.sigla ? '<div class="pc-sigla">' + e(a.sigla) + '</div>' : '') +
        '<ul class="pc-lista">' + itens.map(function (t) { return '<li>' + mdx(t) + '</li>'; }).join('') + '</ul>' +
        rev.map(function (x) { return '<p class="pc-sub">⚠ A conferir: “' + e(x.trecho) + '”, ' + e(x.motivo) + '.</p>'; }).join('')
    };
  }

  window.abrirEstudoCartoes = function (modo) {
    modo = modo || 'tudo';
    var C = window.CONT, it = g('itemAtivo') ? itemAtivo() : null;
    if (modo !== 'revisao' && !C) { aviso('A aula ainda está sendo preparada' + (window.ESPERA_AULA && ESPERA_AULA.mostrou ? ' · ' + ESPERA_AULA.pct + '%' : '') + '. Tente de novo em instantes.'); return; }
    var cards = [], topico = (C && C.topico) || (it && it.topico) || 'Assunto do dia';
    var parte = C && Number(C.partes) > 1 ? ' · parte ' + C.parte + ' de ' + C.partes + (C.subtitulo ? ': ' + C.subtitulo : '') : '';
    if (modo === 'revisao') {
      var r = cardRevisao(); if (r) cards.push(r);
    } else if (modo === 'questoes') {
      var qq = cardQuestoes(C); if (qq) cards.push(qq);
    } else {
      if (!ler('persis_capa_vista', false)) {
        cards.push({ classe: 'pc-c-capa', html: '<img src="/icone-192.png" alt="" width="64" height="64"><p class="pc-sub">Seu estudo de hoje</p>' +
          '<h2>' + e(topico) + '</h2>' + (parte ? '<p class="pc-sub">' + e(parte.slice(3)) + '</p>' : '') + '<p>Revisão, teoria, macete, Cinema mental e questões, um cartão por vez. Toque em 🎧 Ouvir para escutar.</p><p class="pc-dica">Deslize →</p>' });
        gravar('persis_capa_vista', true);
      }
      // Revisão antes do assunto novo só na 1ª abertura do dia; no "Continuar" a aluna
      // cai direto na aula e a revisão fica no fim (menos toques, 13/12/2026).
      var diaHoje = new Date(Date.now() - 4 * 3600000).toISOString().slice(0, 10);   // meia-noite de Manaus
      var rv = cardRevisao(), revDepois = false;
      if (rv && ler('persis_rev_dia', '') === diaHoje) revDepois = true;
      else if (rv) { cards.push(rv); gravar('persis_rev_dia', diaHoje); }
      var paras = String(C.resumo || '').split(/\n+/).filter(function (x) { return x.trim(); });
      if (paras.length) cards.push({
        classe: 'pc-c-teoria', ouvir: topico + '. ' + sem(paras.join(' ')),
        html: '<span class="pc-tag" style="--tg:var(--accent)">📘 Ler · teoria</span><h3>' + e(topico) + '<small>' + e(parte) + '</small></h3>' +
          '<div class="pc-texto">' + paras.map(function (p) { return comAviso(p, 'aula'); }).join('') + '</div>' +
          '<div class="pc-acoes"><button class="pc-btn" data-pc-acao="leitor">Abrir no Leitor (lei seca e palavras-chave)</button></div>'
      });
      var simp = String(C.explicacao_simples || '').trim();
      if (simp) cards.push({
        classe: 'pc-c-simples', ouvir: 'Explicando como se você tivesse doze anos. ' + sem(simp),
        html: '<span class="pc-tag" style="--tg:var(--warm)">🧒 Entender antes de decorar</span><h3>Como se você tivesse 12 anos</h3>' +
          '<div class="pc-texto">' + simp.split(/\n+/).filter(function (x) { return x.trim(); }).map(function (p) { return comAviso(p, 'simples'); }).join('') + '</div>'
      });
      var m = macete(C.acronimo); if (m) cards.push(m);
      var cenas = (C.cenas || []).filter(function (c) { return c && c.rotulos && c.rotulos.length; });
      if (cenas.length && g('svgCena')) cards.push({
        classe: 'pc-c-cine', ouvir: 'Cinema mental. ' + cenas.map(function (c) { return (c.manchete || [c.titulo]).join(' '); }).join('. '),
        html: '<span class="pc-tag" style="--tg:var(--violet)">🎬 Cinema mental</span><div class="pc-cena">' + svgCena(cenas[0]) + '</div>' +
          '<div class="pc-acoes"><button class="pc-btn p" data-pc-acao="cine">▶ Assistir o vídeo do assunto</button></div>'
      });
      var qz = cardQuestoes(C); if (qz) cards.push(qz);
      var fey = (C.feynman || [])[0];
      cards.push({
        classe: 'pc-c-falar', ouvir: fey ? 'Agora, com suas palavras. ' + fey.pergunta : null,
        html: '<span class="pc-tag" style="--tg:var(--d7)">🗣️ Falar e escrever</span><h3>Agora, com suas palavras</h3>' +
          (fey ? '<p class="pc-destaque">' + e(fey.pergunta) + '</p>' : '<p>Explicar em voz alta é o teste de quem aprendeu de verdade.</p>') +
          '<div class="pc-acoes">' + cardTarefa('t-falar', '🎙️ Explicar em voz alta') + cardTarefa('t-escrever', '✍️ Mapa mental de memória') + cardTarefa('t-treinar', '🃏 Flashcards do assunto') + '</div>'
      });
      if (revDepois) cards.push(rv);
      var seq = (document.getElementById('streakN') || {}).textContent || '';
      cards.push({
        classe: 'pc-c-fim',
        html: '<div class="pc-fogo">🔥</div><h2>Bom estudo!</h2>' +
          '<p>' + (seq ? 'Sua sequência: <b>' + e(seq) + '</b>. ' : '') + 'O que você marcar como feito conta nos 8 verbos e volta na revisão no dia certo.</p>' +
          '<div class="pc-acoes">' +
          '<button class="pc-btn branco" data-pc-acao="lembretes">🔔 Lembretes no celular</button></div>'
      });
    }
    if (!cards.length) { aviso(modo === 'revisao' ? 'Nada para revisar agora ✓' : 'Ainda não há questões conferidas neste assunto.'); return; }
    abrir(cards, { fimRotulo: 'Voltar ao Hoje', depois: pintarQuiz });
  };

  // ---------- 🔔 lembretes ----------
  var suporta = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  var TIPOS = [
    { id: 'estudo', nome: '⏰ Hora de estudar', expl: 'O assunto do dia. Não avisa se você já concluiu.', hora: '19:00' },
    { id: 'revisao', nome: '🔁 Revisões do dia', expl: 'Só quando há revisão, erro do caderno ou cartão vencendo.', hora: '07:00' },
    { id: 'sequencia', nome: '🔥 Não quebre a sequência', expl: 'À noite, só se você ainda não estudou hoje.', hora: '21:00' },
    { id: 'prova', nome: '📅 Contagem para a prova', expl: 'Uma vez por semana: quantos dias faltam.', hora: '08:00' }
  ];
  // um lembrete por verbo: começa desligado; só avisa se o verbo ainda não foi feito hoje
  var VERBOS = [
    { id: 'ouvir', nome: '🎧 Ouvir', hora: '07:30' }, { id: 'ler', nome: '📘 Ler', hora: '12:30' },
    { id: 'raciocinar', nome: '🧩 Raciocinar', hora: '19:30' }, { id: 'treinar', nome: '🃏 Treinar', hora: '20:00' },
    { id: 'falar', nome: '🗣️ Falar', hora: '20:30' }, { id: 'digitar', nome: '⌨️ Digitar', hora: '20:45' },
    { id: 'escrever', nome: '✍️ Escrever', hora: '21:00' }, { id: 'perguntar', nome: '💬 Perguntar', hora: '21:15' }
  ];
  var DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
  function cfg() {
    var c = ler('persis_lembretes', {}) || {}, o = {};
    TIPOS.forEach(function (t) { o[t.id] = { on: !c[t.id] || c[t.id].on !== false, hora: (c[t.id] && c[t.id].hora) || t.hora }; });
    o.prova.dia = c.prova && c.prova.dia != null ? Number(c.prova.dia) : 1;
    var cv = c.verbos || {}; o.verbos = {};
    VERBOS.forEach(function (v) { o.verbos[v.id] = { on: !!(cv[v.id] && cv[v.id].on), hora: (cv[v.id] && cv[v.id].hora) || v.hora }; });
    return o;
  }
  function b64(s) { var p = '='.repeat((4 - s.length % 4) % 4), bin = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')), o = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) o[i] = bin.charCodeAt(i); return o; }
  function api(corpo) {
    return fetch('/api/push', { method: corpo ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + (window.TOKEN || '') }, body: corpo ? JSON.stringify(corpo) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var er = new Error(j.erro || 'erro ' + r.status); er.refazer = !!j.refazer; throw er; } return j; }); });
  }
  function inscricao() { return suporta ? navigator.serviceWorker.ready.then(function (r) { return r.pushManager.getSubscription(); }) : Promise.resolve(null); }

  // Ligação do aparelho com o servidor, dividida entre os lembretes do aluno e o da Leitura do dia
  // (js/leitura.js): o aparelho tem um endereço só. Se ele morreu (a Apple/Google invalidou), joga
  // fora e cria outro; reenviar o velho diria "pronto" sem nunca chegar nada.
  var fila = Promise.resolve();
  function obter(morto) {
    return navigator.serviceWorker.ready.then(function (reg) {
      return reg.pushManager.getSubscription().then(function (i) {
        return i && morto === i.endpoint ? i.unsubscribe().then(function () { return null; }) : i;
      }).then(function (i) {
        return i || api().then(function (j) { return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(j.chave) }); });
      });
    });
  }
  // montar(insc) devolve os corpos a enviar, em ordem; se o endereço estiver vencido, refaz uma vez
  function conectar(montar) {
    function tentar(morto) {
      return obter(morto).then(function (i) {
        return montar(i).reduce(function (p, corpo) { return p.then(function () { return api(corpo); }); }, Promise.resolve())
          .then(function () { if (morto) document.dispatchEvent(new CustomEvent('persis:push-novo')); return i; })
          .catch(function (er) { if (er.refazer && !morto) return tentar(i.endpoint); throw er; });
      });
    }
    var p = fila.then(function () { return tentar(null); });
    fila = p.catch(function () {});
    return p;
  }
  function semRede(er) { return navigator.onLine === false || er instanceof TypeError; }

  // Aviso de que os lembretes pararam, com um botão que religa em um toque.
  var parados = {};   // {aluno: fn, leitura: fn}: o que religar
  function avisoReligar(quem, religar) {
    if (religar) parados[quem] = religar; else delete parados[quem];
    var d = $('pcReligar');
    if (!Object.keys(parados).length) { if (d) d.remove(); return; }
    if (d) return;
    d = document.createElement('div'); d.id = 'pcReligar';
    d.innerHTML = '<span>🔔 Seus lembretes pararam de chegar.</span><button class="pc-btn p" data-religar="1">Religar</button><button class="pc-mini" data-religar="x" aria-label="Dispensar">×</button>';
    document.body.appendChild(d);
    d.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-religar]'); if (!b) return;
      if (b.dataset.religar === 'x') { d.remove(); parados = {}; return; }
      // o pedido de permissão tem de ser a primeira coisa do toque
      var pedido = Notification.permission === 'granted' ? Promise.resolve('granted') : Notification.requestPermission();
      b.disabled = true; b.textContent = 'Religando…';
      pedido.then(function (perm) {
        if (perm !== 'granted') throw new Error('As notificações estão bloqueadas. No iPhone: Ajustes › Notificações › PersisteIA › Permitir. No Android: cadeado ao lado do endereço › Notificações › Permitir.');
        return Object.keys(parados).reduce(function (p, q) { var fn = parados[q]; return p.then(fn).then(function () { delete parados[q]; }); }, Promise.resolve());
      }).then(function () { d.remove(); aviso('Lembretes religados ✓'); })
        .catch(function (er) { b.disabled = false; b.textContent = 'Religar'; aviso(er.message || 'Não consegui religar agora. Tente de novo.'); });
    });
  }
  window.PersisPush = { suporta: suporta, conectar: conectar, aviso: avisoReligar, semRede: semRede };

  // A pessoa ligou os lembretes do aluno neste aparelho? (antes de 31/12/2026 não havia a marca)
  function alunoLigou(insc) {
    var m = ler('persis_lembretes_ligado', null);
    return m === true || (m === null && !!insc && !!ler('persis_lembretes', null));
  }
  function conectarAluno(confirmar) {
    return conectar(function (i) {
      return [corpoSalvar(i, cfg())].concat(confirmar ? [{ acao: 'teste', inscricao: i.toJSON(), confirmar: true }] : []);
    }).then(function (i) { gravar('persis_lembretes_ligado', true); avisoReligar('aluno', null); return i; });
  }
  // A cada visita: fuso em dia e, se o aparelho perdeu a ligação, refaz sozinho (ou avisa).
  function sincronizarAluno() {
    if (!suporta || !window.TOKEN) return;
    var religar = function () { return conectarAluno(true); };
    inscricao().then(function (i) {
      if (!alunoLigou(i)) {
        if (ler('persis_lembretes_ligado', null) === null && ler('persis_lembretes', null) && Notification.permission === 'granted') avisoReligar('aluno', religar);
        return;
      }
      if (Notification.permission !== 'granted') { avisoReligar('aluno', religar); return; }
      return conectarAluno(false);
    }).catch(function (er) { if (!semRede(er)) avisoReligar('aluno', religar); });
  }
  document.addEventListener('persis:push-novo', function () { setTimeout(sincronizarAluno, 0); });

  function corpoSalvar(insc, c) {
    var o = { acao: 'salvar', inscricao: insc.toJSON(), fuso: Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Manaus' };
    TIPOS.forEach(function (t) { o[t.id] = { on: c[t.id].on, hora: c[t.id].hora }; });
    o.prova.dia = c.prova.dia;
    o.verbos = c.verbos || {};
    return o;
  }

  function abrirLembretes() {
    if (!$('pcLb')) { var d = document.createElement('div'); d.id = 'pcLb'; d.hidden = true; document.body.appendChild(d);
      d.addEventListener('click', function (ev) { if (ev.target === d) d.hidden = true; }); }
    var c = cfg();
    inscricao().catch(function () { return null; }).then(function (insc) {
      var ligado = !!insc && Notification.permission === 'granted' && alunoLigou(insc);
      var avisoTxt = '';
      if (!suporta && ios && !instalado) avisoTxt = 'No iPhone, os lembretes só funcionam com a PersisteIA <b>instalada na tela de início</b>: no Safari, toque em <b>Compartilhar</b> ⬆️ e em <b>Adicionar à Tela de Início</b>. Abra pelo ícone e volte aqui.';
      else if (!suporta) avisoTxt = 'Este navegador não recebe notificações. No celular, use o Chrome (Android) ou instale a PersisteIA na tela de início (iPhone).';
      else if (Notification.permission === 'denied') avisoTxt = 'As notificações estão bloqueadas. No iPhone: Ajustes › Notificações › PersisteIA › Permitir. No Android: toque no cadeado ao lado do endereço › Notificações › Permitir.';
      $('pcLb').innerHTML = '<div class="lb-caixa"><button class="pc-mini pc-x lb-x" data-lb="fechar" aria-label="Fechar">×</button>' +
        '<img src="/icone-192.png" alt="" width="48" height="48"><h3>Lembretes no celular</h3>' +
        '<p class="lb-sub">Cada lembrete no horário que você escolher. Ligue só os que quiser.</p>' +
        (avisoTxt ? '<p class="lb-aviso">' + avisoTxt + '</p>' : '') +
        TIPOS.map(function (t) {
          return '<div class="lb-bloco"><label class="lb-liga"><input type="checkbox" id="lb-' + t.id + '-on"' + (c[t.id].on ? ' checked' : '') + '> <b>' + t.nome + '</b></label>' +
            '<p class="lb-expl">' + t.expl + '</p><div class="lb-campos"><label>Horário <input type="time" id="lb-' + t.id + '-hora" value="' + e(c[t.id].hora) + '"></label>' +
            (t.id === 'prova' ? '<label>Dia <select id="lb-prova-dia">' + DIAS.map(function (n, i) { return '<option value="' + i + '"' + (i === c.prova.dia ? ' selected' : '') + '>' + n + '</option>'; }).join('') + '</select></label>' : '') +
            '</div></div>';
        }).join('') +
        '<div class="lb-bloco"><b>📚 Cada verbo no seu horário</b><p class="lb-expl" style="margin-left:0">Ligue os verbos que quiser lembrar. Só avisa se você ainda não fez aquele verbo hoje, e o toque abre direto nele.</p>' +
        VERBOS.map(function (v) {
          return '<div class="lb-verbo"><label class="lb-liga"><input type="checkbox" id="lbv-' + v.id + '-on"' + (c.verbos[v.id].on ? ' checked' : '') + '> ' + v.nome + '</label>' +
            '<input type="time" id="lbv-' + v.id + '-hora" value="' + e(c.verbos[v.id].hora) + '" aria-label="Horário de ' + v.id + '"></div>';
        }).join('') + '</div>' +
        '<p class="lb-estado" id="lbEstado">' + (ligado ? '🔔 Lembretes ligados neste aparelho.' : 'Lembretes desligados neste aparelho.') + '</p>' +
        '<div class="lb-botoes">' + (suporta ? '<button class="pc-btn p" data-lb="salvar">' + (ligado ? 'Salvar' : '🔔 Ligar lembretes') + '</button>' : '') +
        (ligado ? '<button class="pc-btn" data-lb="teste">Enviar um teste agora</button><button class="pc-btn discreto" data-lb="desligar">Desligar tudo</button>' : '') + '</div>' +
        '<p class="lb-priv">Guardamos só os horários, o fuso e o endereço de entrega deste aparelho, ligados à sua conta. Desligar apaga tudo.</p></div>';
      $('pcLb').hidden = false;
    });
  }
  window.abrirLembretes = abrirLembretes;
  function estado(t, erro) { var el = $('lbEstado'); if (el) { el.textContent = t; el.classList.toggle('erro', !!erro); } }

  document.addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-lb]'); if (!b) return;
    var a = b.dataset.lb;
    if (a === 'fechar') { $('pcLb').hidden = true; return; }
    if (a === 'salvar') {
      var c = {};
      TIPOS.forEach(function (t) { c[t.id] = { on: $('lb-' + t.id + '-on').checked, hora: $('lb-' + t.id + '-hora').value || t.hora }; });
      c.prova.dia = Number($('lb-prova-dia').value);
      c.verbos = {};
      VERBOS.forEach(function (v) { c.verbos[v.id] = { on: $('lbv-' + v.id + '-on').checked, hora: $('lbv-' + v.id + '-hora').value || v.hora }; });
      if (!TIPOS.some(function (t) { return c[t.id].on; }) && !VERBOS.some(function (v) { return c.verbos[v.id].on; })) { estado('Ligue pelo menos um lembrete (ou toque em "Desligar tudo").', true); return; }
      // o pedido de permissão tem de ser a primeira coisa do toque (o iPhone recusa em silêncio se esperar)
      var pedido = Notification.permission === 'granted' ? Promise.resolve('granted') : Notification.requestPermission();
      gravar('persis_lembretes', c);
      b.disabled = true; estado('Ligando…');
      pedido.then(function (perm) {
          if (perm !== 'granted') throw new Error('As notificações foram bloqueadas. No iPhone: Ajustes › Notificações › PersisteIA › Permitir. No Android: cadeado ao lado do endereço › Notificações › Permitir. Depois tente de novo.');
          return conectarAluno(true);   // só diz "Pronto!" se a notificação de confirmação for aceita
        })
        .then(function () {
          var r = TIPOS.filter(function (t) { return c[t.id].on; }).map(function (t) { return t.nome.split(' ')[0] + ' ' + c[t.id].hora; })
            .concat(VERBOS.filter(function (v) { return c.verbos[v.id].on; }).map(function (v) { return v.nome.split(' ')[0] + ' ' + c.verbos[v.id].hora; }));
          estado('🔔 Pronto! ' + r.join(' · ') + '.' + ' Enviamos uma notificação confirmando os horários.');
          setTimeout(function () { $('pcLb').hidden = true; }, 2200);
        })
        .catch(function (er) { estado(er.message || String(er), true); })
        .then(function () { b.disabled = false; });
    }
    if (a === 'teste') {
      b.disabled = true; estado('Enviando…');
      inscricao().then(function (i) { return api({ acao: 'teste', inscricao: i.toJSON() }); })
        .then(function () { estado('Enviado. A notificação deve aparecer em alguns segundos.'); })
        .catch(function (er) { estado('Não consegui enviar: ' + er.message, true); })
        .then(function () { b.disabled = false; });
    }
    if (a === 'desligar') {
      gravar('persis_lembretes_ligado', false); avisoReligar('aluno', null);
      // o lembrete da Leitura do dia usa o mesmo endereço: se estiver ligado, o endereço fica
      var leitura = (ler('persis_lembrete_leitura', null) || {}).on;
      inscricao().then(function (i) { if (!i) return; return api({ acao: 'apagar', inscricao: i.toJSON() }).catch(function () {}).then(function () { return leitura ? null : i.unsubscribe(); }); })
        .then(function () { estado('Lembretes desligados. Os dados deste aparelho foram apagados.'); setTimeout(abrirLembretes, 1400); });
    }
  });

  // ---------- abrir pela notificação, pelo endereço ou pelo ícone do app ----------
  function lerBilhete() {
    if (!('caches' in window)) return Promise.resolve(null);
    return caches.open('persisteia-bilhetes').then(function (c) {
      return c.match('/__abrir').then(function (r) {
        if (!r) return null;
        return r.json().then(function (j) { return c.delete('/__abrir').then(function () { return j && Date.now() - j.em < 180000 ? j.destino : null; }); });
      });
    }).catch(function () { return null; });
  }
  function quandoPronto(fn, espera) {
    var t0 = Date.now();
    (function tentar() {
      var logado = window.TOKEN && document.querySelector('#scr-hoje.active, .screen.active');
      if (logado && window.REAL && (window.CONT || espera === 'revisao')) return fn();
      if (Date.now() - t0 < 25000) setTimeout(tentar, 400);
    })();
  }
  function abrirDestino(dest) {
    if (!dest) return;
    if (dest === 'leitura') { setTimeout(function () { if (g('abrirLeituraDoLembrete')) abrirLeituraDoLembrete(); }, 700); return; }
    if (dest === 'evolucao') { quandoPronto(function () { var tab = document.querySelector('.tab[data-scr="evolucao"]'); if (g('nav') && tab) nav('evolucao', tab); }, 'revisao'); return; }
    if (dest === 'estudo-revisao') { quandoPronto(function () { setTimeout(function () { abrirEstudoCartoes(window.REV ? 'revisao' : 'tudo'); }, 600); }, 'revisao'); return; }
    var mv = /^verbo-([a-z]+)$/.exec(dest);
    if (mv) { quandoPronto(function () { fechar(); var id = 't-' + mv[1], el = $(id); if (!el) return; if (g('tg')) tg(id, true); setTimeout(function () { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 120); }); return; }
    if (/^estudo/.test(dest)) quandoPronto(function () { abrirEstudoCartoes('tudo'); });
  }
  function iniciar() {
    pintarTema();
    var h = (location.hash || '').slice(1), dest = /^(estudo(-revisao)?|evolucao|verbo-[a-z]+)$/.test(h) ? h : null;
    if (dest) { try { history.replaceState(null, '', location.pathname + '#hoje'); } catch (x) {} }
    lerBilhete().then(function (b) {
      var alvo = b || dest;
      if (alvo) abrirDestino(alvo);
      // pelo ícone do app (nunca no site pelo navegador): abre o estudo uma vez por dia
      else if (modoApp && ler('persis_estudo_aberto', '') !== hojeChave()) {
        quandoPronto(function () {
          if ($('scr-hoje').classList.contains('primeiro')) return;   // primeira aula: quem conduz é o "Comece aqui"
          gravar('persis_estudo_aberto', hojeChave()); if (!document.querySelector('.modal.open, #leitor.open, #chat.open')) abrirEstudoCartoes('tudo'); });
      }
    });
    if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', function (ev) { if (ev.data && ev.data.abrir) abrirDestino(ev.data.abrir); });
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') lerBilhete().then(abrirDestino); });
    // atalho das revisões acompanha a revisão do dia
    setInterval(pintarAtalhos, 3000); pintarAtalhos();
    // mantém o fuso e a ligação do aparelho em dia no servidor
    setTimeout(sincronizarAluno, 8000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
})();
