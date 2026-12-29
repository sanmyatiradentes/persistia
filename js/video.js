// Cinema mental em vídeo (28/12/2026): toca o que api/video.js preparou. Seis cenas desenhadas, narração
// com trilha num áudio só, legendas e título em cada cena. O desenho acompanha o relógio do áudio: não sai
// de sincronia. Enquanto o vídeo é feito, ou se não der certo, ficam os slides de sempre.
(function () {
  var W = 1080, H = 1920, FUNDO = ['#0B5D47', '#1E4F9C', '#4B3BC2', '#B94710', '#0B5F6B', '#9C2752'], AMARELO = '#FFD24A';
  var TIT = '"Bricolage Grotesque", "Albert Sans", sans-serif', TXT = '"Albert Sans", sans-serif';
  var V = null, vez = 0, quadro = null, GUARDA = {};
  function el(id) { return document.getElementById(id); }
  function msg(t) { el('cineMsg').textContent = t || ''; }
  function chave(it) { return it.topico_id + ':' + (it.parte || 1) + '/' + (it.partes || 1); }
  function corta(x) { return Math.max(0, Math.min(1, x)); }
  function suave(x) { return 1 - Math.pow(1 - corta(x), 3); }
  function salta(x) { x = corta(x); return 1 + 2.4 * Math.pow(x - 1, 3) + 1.4 * Math.pow(x - 1, 2); }

  /* ---------- legendas: a fala em pedaços curtos, no tempo em que é dita ---------- */
  function legendas(c) {
    var ps = String(c.fala).split(/\s+/), l = [], a = '';
    ps.forEach(function (p, i) {
      if (a && (a + ' ' + p).length > 27) { l.push(a); a = p; } else a = a ? a + ' ' + p : p;
      if (/[.!?:;]$/.test(p) || (/,$/.test(p) && a.length > 13)) { l.push(a); a = ''; }
      else if (i === ps.length - 1 && a) l.push(a);
    });
    // palavra sozinha gruda na linha anterior, se couber
    for (var k = l.length - 1; k > 0; k--) if (l[k].length < 7 && (l[k - 1] + ' ' + l[k]).length <= 31) { l[k - 1] += ' ' + l[k]; l.splice(k, 1); }
    var peso = l.map(function (x) { return x.length + (/[.!?]$/.test(x) ? 7 : /[,:;]$/.test(x) ? 4 : 0); });
    peso[peso.length - 1] = l[l.length - 1].length;
    var tudo = peso.reduce(function (s, x) { return s + x; }, 0), t = c.de;
    return l.map(function (x, i) { var r = { t: t, x: x }; t += (c.ate - c.de) * peso[i] / tudo; return r; });
  }

  /* ---------- desenho de um quadro ---------- */
  function cabe(c, t, tam, peso, familia, larg) { do { c.font = peso + ' ' + tam + 'px ' + familia; tam -= 3; } while (tam > 30 && c.measureText(t).width > larg); }
  function caixa(c, x, y, w, h, r) { c.beginPath(); if (c.roundRect) c.roundRect(x, y, w, h, r); else c.rect(x, y, w, h); }
  function marca(c, y) {
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = '800 40px ' + TIT; c.fillStyle = 'rgba(255,255,255,.85)'; c.fillText('PersisteIA', W / 2, y);
  }
  function pintar(t) {
    if (!V) return;
    var c = el('cineCv').getContext('2d'), v = V.v, n = v.cenas.length, i = 0, k;
    c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.textBaseline = 'middle';
    if (t >= v.fim) { fecho(c, t - v.fim); c.restore(); return; }
    for (k = 0; k < n; k++) if (t >= v.cenas[k].inicio) i = k;
    var s = v.cenas[i], fim = i + 1 < n ? v.cenas[i + 1].inicio : v.fim, u = t - s.inicio, x = u / (fim - s.inicio);
    c.fillStyle = FUNDO[i % 6]; c.fillRect(0, 0, W, H);
    // bolas do fundo
    [[90, 430, 210], [1010, 700, 150], [980, 1690, 260], [70, 1560, 130]].forEach(function (b, j) {
      c.fillStyle = 'rgba(255,255,255,' + (j % 2 ? .05 : .08) + ')'; c.beginPath(); c.arc(b[0] + 22 * Math.sin(t * .8 + j * 2), b[1] + 22 * Math.cos(t * .7 + j), b[2], 0, 6.3); c.fill();
    });
    marca(c, 110);
    // título em duas linhas: branco e amarelo
    [[s.titulo, '#FFFFFF', 245, 0], [s.destaque, AMARELO, 365, .16]].forEach(function (l) {
      var e = suave((u - l[3]) / .4); c.globalAlpha = e; c.fillStyle = l[1]; c.textAlign = 'center';
      cabe(c, l[0], 104, 800, TIT, 960); c.fillText(l[0], W / 2, l[2] + 60 * (1 - e));
    });
    c.globalAlpha = 1;
    // desenho: entra saltando e segue num zoom lento
    var L = 960, z = .82 + .18 * salta(u / .45), px = W / 2, py = 985, col = i % 2, lin = Math.floor(i / 2);
    var cw = V.img.naturalWidth / 2, ch = V.img.naturalHeight / 3, b = 7, zoom = 1 + .09 * x, sw = (cw - 2 * b) / zoom, sh = (ch - 2 * b) / zoom;
    c.save(); c.translate(px, py + 8 * Math.sin(t * 1.3)); c.scale(z, z); c.rotate((i % 2 ? 1 : -1) * .012 * Math.cos(t * .8));
    c.fillStyle = 'rgba(0,0,0,.25)'; caixa(c, -L / 2 + 6, -L / 2 + 20, L, L, 64); c.fill();
    c.save(); caixa(c, -L / 2, -L / 2, L, L, 60); c.clip();
    c.drawImage(V.img, col * cw + b + (cw - 2 * b - sw) * (.5 + .3 * Math.sin(i * 2)), lin * ch + b + (ch - 2 * b - sh) / 2, sw, sh, -L / 2, -L / 2, L, L); c.restore();
    c.strokeStyle = '#FFFFFF'; c.lineWidth = 10; caixa(c, -L / 2, -L / 2, L, L, 60); c.stroke(); c.restore();
    // brilhos
    for (k = 0; k < 8; k++) {
      var a = k * .785 + i + t * .22, r = 7 + 5 * Math.sin(t * 3 + k);
      c.fillStyle = ['#FFD24A', '#FFFFFF', '#F49AB8'][k % 3]; c.beginPath(); c.arc(W / 2 + 505 * Math.cos(a), py + 545 * Math.sin(a), Math.max(1, r), 0, 6.3); c.fill();
    }
    // legenda
    var g = null; s._l.forEach(function (o) { if (o.t <= t + .05) g = o; });
    if (g && t <= s.ate + .3) {
      var p = .94 + .06 * salta((t - g.t + .05) / .2);
      c.save(); c.translate(W / 2, 1610); c.scale(p, p); c.fillStyle = 'rgba(0,0,0,.42)'; caixa(c, -490, -66, 980, 132, 34); c.fill();
      c.fillStyle = '#FFFFFF'; c.textAlign = 'center'; cabe(c, g.x, 62, 700, TXT, 910); c.fillText(g.x, 0, 3); c.restore();
    }
    // em que cena está
    for (k = 0; k < n; k++) { c.fillStyle = k === i ? AMARELO : 'rgba(255,255,255,.35)'; caixa(c, W / 2 - n * 30 + k * 60 + 6, 1765, 48, 12, 6); c.fill(); }
    c.restore();
  }
  function fecho(c, u) {
    c.fillStyle = '#0B9F74'; c.fillRect(0, 0, W, H);
    [[120, 330, 250, '#0C8D68'], [1000, 560, 180, '#F2B705'], [960, 1500, 260, '#0B5D47'], [90, 1540, 130, '#6D5BF5']].forEach(function (b, j) {
      c.fillStyle = b[3]; c.beginPath(); c.arc(b[0] + 20 * Math.sin(u + j * 2), b[1] + 20 * Math.cos(u + j), b[2], 0, 6.3); c.fill();
    });
    var z = Math.max(.02, salta(u / .45)); c.textAlign = 'center'; c.textBaseline = 'middle';
    c.save(); c.translate(W / 2, 780); c.scale(z, z); c.fillStyle = '#FFFFFF'; c.font = '800 150px ' + TIT; c.fillText('PersisteIA', 0, 0); c.restore();
    c.globalAlpha = suave((u - .25) / .4); c.fillStyle = '#FFFFFF'; c.font = '700 66px ' + TXT; c.fillText('Persistir é o método.', W / 2, 950);
    if (u > .5) { c.fillStyle = '#FFFFFF'; caixa(c, 190, 1080, 700, 122, 61); c.fill(); c.fillStyle = '#0B5D47'; c.font = '800 54px ' + TXT; c.fillText('persisteia.com.br', W / 2, 1143); }
    c.globalAlpha = 1;
  }

  /* ---------- espera ---------- */
  function espera(t0, topico) {
    var minha = vez, FR = ['Escrevendo o roteiro da aula…', 'Conferindo cada frase com a aula…', 'Desenhando as cenas…', 'Gravando a narração…', 'Juntando a trilha…'];
    (function anda() {
      if (minha !== vez || V) return;
      var c = el('cineCv').getContext('2d'), u = (Date.now() - t0) / 1000, p = 1 - Math.exp(-u / 28);
      c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = '#4B3BC2'; c.fillRect(0, 0, W, H);
      for (var k = 0; k < 6; k++) { c.fillStyle = ['#0B9F74', '#1E88E5', '#FFD24A', '#E0681F', '#19A7B8', '#E0457B'][k]; c.beginPath(); c.arc(W / 2 + 210 * Math.cos(k * 1.047 + u), 700 + 210 * Math.sin(k * 1.047 + u), 46 + 14 * Math.sin(u * 2 + k), 0, 6.3); c.fill(); }
      c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = '150px ' + TXT; c.fillText('🎬', W / 2, 710);
      c.fillStyle = '#FFFFFF'; c.font = '800 76px ' + TIT; c.fillText('Montando o seu vídeo', W / 2, 1090);
      c.fillStyle = 'rgba(255,255,255,.88)'; c.font = '500 46px ' + TXT; c.fillText(FR[Math.min(4, Math.floor(u / 9))], W / 2, 1180);
      c.fillStyle = 'rgba(255,255,255,.22)'; caixa(c, 190, 1260, 700, 22, 11); c.fill(); c.fillStyle = AMARELO; caixa(c, 190, 1260, Math.max(22, 700 * Math.min(.97, p)), 22, 11); c.fill();
      c.restore(); quadro = requestAnimationFrame(anda);
    })();
  }

  /* ---------- buscar ou mandar fazer ---------- */
  function baixar(u) { return fetch(u).then(function (r) { if (!r.ok) throw new Error('arquivo ' + r.status); return r.blob(); }); }
  function preparar(v) {
    return Promise.all([baixar(v.folha), baixar(v.som)]).then(function (b) {
      return new Promise(function (ok, erro) {
        var img = new Image(); img.onerror = function () { erro(new Error('imagem')); };
        img.onload = function () { v.cenas.forEach(function (c) { c._l = legendas(c); }); ok({ v: v, img: img, mp3: b[1], url: URL.createObjectURL(b[1]) }); };
        img.src = URL.createObjectURL(b[0]);
      });
    });
  }
  function botoes(pronto) {
    el('cinePlay').style.display = pronto || !V && !window.CINE.esperando ? '' : 'none';
    el('cineSlides').style.display = pronto || window.CINE.esperando ? '' : 'none';
    el('cineBarra').style.display = pronto ? '' : 'none';
  }
  function gravavel() { return !!(window.MediaRecorder && el('cineCv').captureStream && (window.AudioContext || window.webkitAudioContext)); }
  function mostrar(x) {
    V = x; window.CINE.esperando = false; window.CINE.video = null; el('cineSalvar').style.display = 'none';
    var a = V.som = V.som || new Audio(); a.preload = 'auto'; if (!a.src) a.src = V.url;
    a.onended = function () { parar(true); pintar(V.v.total - .05); evento('video_assunto', 'ouvir', { cenas: V.v.cenas.length }, 'concluido'); };
    try { a.currentTime = 0; } catch (e) {}
    el('cineBarra').max = V.v.total; el('cineBarra').value = 0;
    botoes(true); el('cinePlay').textContent = '▶ Assistir';
    el('cineRec').style.display = gravavel() ? '' : 'none'; el('cineRec').textContent = '● Gravar com som';
    msg('Toque em ▶ para assistir.');
    cancelAnimationFrame(quadro); pintar(1.2);
    // a letra do site pode chegar depois do primeiro desenho
    if (document.fonts && document.fonts.load) Promise.all([document.fonts.load('800 90px "Bricolage Grotesque"'), document.fonts.load('700 60px "Albert Sans"')]).then(function () { if (V === x && !x.tocando && !x.som.currentTime) pintar(1.2); }).catch(function () {});
  }
  // it = { topico_id, parte, partes }. Sem conta ou sem aula do servidor, ficam os slides.
  function abrir(it) {
    fechar(); botoes(false);
    if (!it || !it.topico_id || typeof API === 'undefined' || !API || !TOKEN) return;
    var ch = chave(it), minha = ++vez, t0 = Date.now(), pediu = 0, corpo = { topico_id: it.topico_id, parte: it.parte || 1, partes: it.partes || 1 };
    if (GUARDA[ch]) { mostrar(GUARDA[ch]); return; }
    var qs = '?topico_id=' + encodeURIComponent(corpo.topico_id) + '&parte=' + corpo.parte + '&partes=' + corpo.partes;
    function ainda() { return minha === vez && el('cine').classList.contains('show'); }
    function desistir(t) { if (!ainda()) return; slides(); msg(t); }
    function esperar() {
      if (window.CINE.esperando) return;
      window.CINE.esperando = true; botoes(false); el('cineRec').style.display = 'none';
      msg('Leva cerca de 40 segundos, só na primeira vez. Se preferir, veja em slides enquanto isso.'); espera(t0);
    }
    function perguntar() { return apiFetch('/api/video' + qs).then(function (r) { return r.json(); }).then(ver); }
    function ver(d) {
      if (!ainda()) return;
      if (d.status === 'pronto') return preparar(d.video).then(function (x) { GUARDA[ch] = x; if (ainda()) mostrar(x); });
      if (d.status === 'sem_chave' || d.erro && !d.status) { slides(); return; }
      if (Date.now() - t0 > 200000) return desistir('O vídeo está demorando mais que o normal. Enquanto isso, assista em slides.');
      esperar();
      if (d.status === 'gerando') { setTimeout(function () { if (ainda()) perguntar().catch(function () { setTimeout(function () { if (ainda()) perguntar().catch(falhou); }, 5000); }); }, 5000); return; }
      if (pediu++) return desistir('Não consegui montar o vídeo agora. Assista em slides e tente de novo mais tarde.');
      return apiFetch('/api/video', corpo).then(function (r) { return r.json(); }).then(ver)
        // a conexão caiu no meio: o servidor continua; pergunta de novo
        .catch(function () { setTimeout(function () { if (ainda()) perguntar().catch(falhou); }, 5000); });
    }
    function falhou() { desistir('Não consegui carregar o vídeo. Assista em slides.'); }
    msg('Abrindo o vídeo…'); el('cinePlay').style.display = 'none';
    perguntar().catch(falhou);
  }

  /* ---------- tocar ---------- */
  function rodar() {
    if (!V || !V.tocando) return;
    var t = V.gravando ? V.gravando.ctx.currentTime - V.gravando.t0 : V.som.currentTime;
    pintar(Math.max(0, t)); if (!V.arrasta) el('cineBarra').value = t;
    quadro = requestAnimationFrame(rodar);
  }
  function tocar() {
    if (V.tocando) { parar(); return; }
    pararTodosOsSons();
    var a = V.som, x = V; if (a.ended || a.currentTime >= V.v.total - .2) a.currentTime = 0;
    a.playbackRate = VEL; V.tocando = true; window.CINE.som = null; el('cinePlay').textContent = '⏸ Pausar'; msg('');
    var p = a.play(); if (p && p.catch) p.catch(function (e) { if (V !== x || e && e.name === 'AbortError') return; parar(); msg('O aparelho não deixou tocar o som. Toque em ▶ de novo.'); });
    cancelAnimationFrame(quadro); rodar();
  }
  function parar(fim) {
    if (!V) return;
    var g = V.gravando; V.gravando = null; V.tocando = false; cancelAnimationFrame(quadro);
    try { V.som.pause(); } catch (e) {}
    if (g) { try { g.fonte.stop(); } catch (e) {} if (g.rec.state === 'recording') g.rec.stop(); }
    el('cinePlay').textContent = fim ? '↻ Ver de novo' : '▶ Continuar';
  }
  function irPara(t) { if (!V || V.gravando) return; try { V.som.currentTime = Number(t); } catch (e) {} pintar(Number(t)); if (!V.tocando) el('cinePlay').textContent = '▶ Continuar'; }
  function fechar() { vez++; cancelAnimationFrame(quadro); if (V) { parar(); try { V.som.currentTime = 0; } catch (e) {} } V = null; window.CINE.esperando = false; el('cineBarra').style.display = 'none'; el('cineSlides').style.display = 'none'; el('cinePlay').style.display = ''; }
  function slides() {
    fechar(); el('cinePlay').textContent = '▶ Assistir'; el('cineSalvar').style.display = 'none'; el('cineRec').textContent = '● Gravar vídeo';
    if (typeof cinePrepararSlides === 'function') cinePrepararSlides();
  }

  /* ---------- gravar com som ---------- */
  function gravar() {
    if (V.gravando) { parar(); return; }
    var x = V, cv = el('cineCv'), Ctx = window.AudioContext || window.webkitAudioContext, ctx = new Ctx();
    if (V.tocando) parar(); pararTodosOsSons(); if (ctx.resume) ctx.resume();
    msg('Preparando a gravação…');
    x.mp3.arrayBuffer().then(function (b) { return new Promise(function (ok, er) { var p = ctx.decodeAudioData(b, ok, er); if (p && p.catch) p.catch(er); }); }).then(function (buf) {
      if (V !== x) { ctx.close(); return; }
      var saida = ctx.createMediaStreamDestination(), fonte = ctx.createBufferSource(), fluxo = cv.captureStream(30);
      fonte.buffer = buf; fonte.connect(saida); fonte.connect(ctx.destination);
      saida.stream.getAudioTracks().forEach(function (t) { fluxo.addTrack(t); });
      var mime = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].filter(function (t) { try { return MediaRecorder.isTypeSupported(t); } catch (e) { return false; } })[0];
      var rec = new MediaRecorder(fluxo, mime ? { mimeType: mime, videoBitsPerSecond: 5000000, audioBitsPerSecond: 128000 } : undefined), ped = [], inteiro = false;
      rec.ondataavailable = function (e) { if (e.data && e.data.size) ped.push(e.data); };
      rec.onstop = function () {
        fluxo.getTracks().forEach(function (t) { t.stop(); }); ctx.close(); if (V !== x) return;
        el('cineRec').textContent = '● Gravar com som'; el('cineBarra').disabled = false;
        if (!inteiro) { msg('Gravação cancelada.'); return; }
        var tipo = (rec.mimeType || mime || 'video/webm').split(';')[0], b = new Blob(ped, { type: tipo });
        if (b.size < 50000) { msg('O aparelho não conseguiu gravar este vídeo.'); return; }
        var tema = norm(x.v.cenas[0].titulo + ' ' + x.v.cenas[0].destaque).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
        window.CINE.video = { blob: b, nome: 'persisteia-' + tema + (tipo.indexOf('mp4') > -1 ? '.mp4' : '.webm') };
        el('cineSalvar').style.display = ''; msg('Vídeo pronto, com som (' + (b.size / 1048576).toFixed(1).replace('.', ',') + ' MB). Toque em ↓ Salvar vídeo.');
        evento('video_assunto', 'ouvir', { gravado: true, com_som: true }, 'concluido');
      };
      fonte.onended = function () { inteiro = true; if (V === x && x.gravando) parar(true); };
      el('cineSalvar').style.display = 'none'; el('cineBarra').disabled = true;
      x.gravando = { rec: rec, ctx: ctx, fonte: fonte, t0: ctx.currentTime + .1 }; x.tocando = true;
      pintar(0); rec.start(1000); fonte.start(x.gravando.t0);
      el('cineRec').textContent = '■ Parar gravação'; el('cinePlay').textContent = '⏸ Parar'; msg('Gravando, com som. Deixe esta tela aberta até o fim.');
      cancelAnimationFrame(quadro); rodar();
    }).catch(function (e) { try { ctx.close(); } catch (_) {} if (V === x) { parar(); msg('Este aparelho não conseguiu gravar. Use ▶ para assistir.'); } });
  }

  window.VIDEO = {
    abrir: abrir, fechar: fechar, tocar: tocar, parar: parar, gravar: gravar, slides: slides, irPara: irPara, pintar: pintar, legendas: legendas,
    ativo: function () { return !!V; }, atual: function () { return V; }, mostrarPronto: function (v) { return preparar(v).then(function (x) { vez++; mostrar(x); return x; }); },
    calar: function () { if (V && V.tocando) parar(); }, velocidade: function (r) { if (V) V.som.playbackRate = r; }
  };
})();
