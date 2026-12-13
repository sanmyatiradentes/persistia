/* Rastreio no navegador — copie para a pasta pública do sistema (public/rastreio.js no Next.js)
   e inclua em todas as páginas:  <script src="/rastreio.js" defer></script>
   Manda para a rota do PRÓPRIO site (/api/acompanhar), que sabe quem é o cliente e repassa à Central.

   Marcar passos e ações no HTML:
     <button data-acao="enviar_edital">          → evento "acao" ao clicar
     <a data-ajuda href="https://wa.me/...">       → evento "ajuda"
   Ou no JS do sistema:
     Acompanha.passo('edital_enviado', 'iniciado');
     Acompanha.passo('edital_enviado', 'concluido');
     Acompanha.passo('edital_enviado', 'falhou', { erro: 'PDF ilegível' }, true);  // true = passo-chave: aviso na hora
   Registra sozinho: página aberta (também em sites de uma página só, pelo #), erros de tela e tempo até sair.
   Nada do que o cliente digita é registrado. */
(function () {
  var ROTA = '/api/acompanhar';
  var SEM_LOGIN = false; // true nos sites sem conta (InspireIA, DesburocratizaIA): usa um id anônimo do aparelho

  // ⚠ Ajuste para o jeito que o sistema guarda o login. Sistemas com cookie de sessão não precisam de nada.
  function pegarToken() {
    try { return localStorage.getItem('persisteia_token') || ''; } catch (_) { return ''; }
  }
  function anonimo() {
    try {
      var k = 'acompanha_id', v = localStorage.getItem(k);
      if (!v) { v = Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem(k, v); }
      return v;
    } catch (_) { return null; }
  }

  var sessao = Math.random().toString(36).slice(2, 12);
  var inicio = Date.now(), fila = [], timer = null, ultimaPagina = null;

  function pagina() {
    var h = location.hash && location.hash.length < 40 ? location.hash.replace(/[?=&].*$/, '') : '';
    return location.pathname + h;
  }
  function por(ev) {
    ev.sessao = sessao; ev.em = new Date().toISOString();
    if (!ev.pagina) ev.pagina = pagina();
    fila.push(ev);
    if (fila.length >= 20) enviar(); else if (!timer) timer = setTimeout(enviar, 5000);
  }
  function corpo() {
    var c = { eventos: fila.splice(0, 50) };
    if (SEM_LOGIN) c.anonimo = anonimo();
    return JSON.stringify(c);
  }
  function enviar(saindo) {
    clearTimeout(timer); timer = null;
    if (!fila.length) return;
    var tk = pegarToken();
    if (saindo && navigator.sendBeacon && !tk) {
      navigator.sendBeacon(ROTA, new Blob([corpo()], { type: 'application/json' }));
      return;
    }
    var h = { 'Content-Type': 'application/json' };
    if (tk) h.Authorization = 'Bearer ' + tk;
    try { fetch(ROTA, { method: 'POST', headers: h, body: corpo(), keepalive: true, credentials: 'same-origin' }).catch(function () {}); } catch (_) {}
  }

  function acesso() {
    var p = pagina();
    if (p === ultimaPagina) return;
    ultimaPagina = p;
    por({ tipo: 'acesso', pagina: p });
  }

  window.Acompanha = {
    passo: function (nome, status, detalhe, chave) {
      por({ tipo: 'passo', passo: String(nome), status: status || 'concluido', detalhe: detalhe || null, chave_passo: !!chave });
      if (status === 'falhou' || status === 'concluido') enviar();
    },
    acao: function (nome) { por({ tipo: 'acao', detalhe: { acao: String(nome) } }); },
    ajuda: function () { por({ tipo: 'ajuda' }); enviar(); },
    enviar: enviar
  };

  document.addEventListener('click', function (e) {
    var el = e.target && e.target.closest ? e.target.closest('[data-acao],[data-ajuda]') : null;
    if (!el) return;
    if (el.hasAttribute('data-ajuda')) Acompanha.ajuda();
    else Acompanha.acao(el.getAttribute('data-acao'));
  }, true);

  var errosVistos = 0;
  window.addEventListener('error', function (e) {
    if (errosVistos++ > 10) return;
    por({ tipo: 'erro', detalhe: { mensagem: String(e.message || 'erro').slice(0, 160), onde: String(e.filename || '').split('/').pop() + ':' + (e.lineno || '') } });
  });
  window.addEventListener('unhandledrejection', function (e) {
    if (errosVistos++ > 10) return;
    var m = e.reason && (e.reason.message || e.reason);
    por({ tipo: 'erro', detalhe: { mensagem: String(m || 'promessa recusada').slice(0, 160), onde: 'promise' } });
  });

  window.addEventListener('hashchange', acesso);
  window.addEventListener('popstate', acesso);
  var push = history.pushState;
  history.pushState = function () { var r = push.apply(this, arguments); setTimeout(acesso, 0); return r; };
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') {
      por({ tipo: 'saida', detalhe: { segundos: Math.round((Date.now() - inicio) / 1000) } });
      enviar(true);
    } else { inicio = Date.now(); sessao = Math.random().toString(36).slice(2, 12); ultimaPagina = null; acesso(); }
  });

  acesso();
})();
