// PersisteIA — service worker: deixa o app instalável e o estudo aberto disponível sem internet.
// Sempre busca a versão nova na rede; o guardado só entra quando não há conexão.
// Da API, guarda só o que é leitura do estudo (aula, plano, painel e revisão); nada de
// pagamento, login ou painel da gestora. Ao sair da conta, o app apaga o que foi guardado.
const CACHE = 'persisteia-v18';
const CACHE_API = 'persisteia-api';
const BASE = ['/', '/manifest.webmanifest', '/icone-192.png', '/logo-persisteia.png', '/css/leitura.css', '/js/leitura.js', '/conteudo/diario.js', '/js/cartoes.js', '/js/video.js', '/css/cartoes.css'];
const API_LEITURA = /^\/api\/(conteudo|cronograma|dashboard|revisao|aluno|flashcard)$/;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(BASE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  let antiga = false;
  e.waitUntil(caches.keys()
    .then(ks => { antiga = ks.some(k => /^persisteia-v[1-9]$/.test(k)); return ks; })
    .then(ks => Promise.all(ks.filter(k => k !== CACHE && k !== CACHE_API && k !== 'persisteia-bilhetes').map(k => caches.delete(k))))
    .then(() => self.clients.claim())
    .then(() => { if (antiga) atualizarAbertas(); }));
});

// Uma vez só: até a v9 a página aberta não sabia que havia versão nova. A que está em segundo
// plano é recarregada aqui; a que a pessoa está usando não é tocada. Da v10 em diante a própria
// página avisa. Sem await: a navegação só anda depois que esta ativação termina.
function atualizarAbertas() {
  self.clients.matchAll({ type: 'window' }).then(ws => ws.forEach(w => {
    if (w.visibilityState === 'hidden' && w.navigate) w.navigate(w.url).catch(() => {});
  })).catch(() => {});
}

self.addEventListener('message', e => {
  if (e.data === 'limpar') caches.delete(CACHE_API);
});

// prazo: com a internet muito lenta, depois desse tempo abre a cópia guardada (se houver) e a
// resposta da rede, quando chegar, só atualiza a cópia.
function redePrimeiro(req, nomeCache, reserva, prazo) {
  const rede = daRede(req, nomeCache, reserva);
  if (!prazo) return rede;
  return Promise.race([rede, new Promise(ok => setTimeout(() => {
    caches.open(nomeCache).then(c => c.match(req)).then(r => r || (reserva ? caches.match(reserva) : null)).then(r => { if (r) ok(r); }).catch(() => {});
  }, prazo))]);
}

function daRede(req, nomeCache, reserva) {
  return fetch(req)
    .then(r => {
      if (r.status === 200) { const copia = r.clone(); caches.open(nomeCache).then(c => c.put(req, copia)); }
      return r;
    })
    .catch(() => caches.open(nomeCache).then(c => c.match(req)).then(r => r || (reserva ? caches.match(reserva) : Response.error())));
}

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/')) {
    if (API_LEITURA.test(url.pathname) && !url.searchParams.has('finalizar') && !url.searchParams.has('refazer')) {
      e.respondWith(redePrimeiro(e.request, CACHE_API));
    }
    return;
  }
  e.respondWith(redePrimeiro(e.request, CACHE, e.request.mode === 'navigate' ? '/' : null, 5000));
});

// ---------- Lembretes (notificações) ----------
// Tocar na notificação abre o app direto nos cartões daquele lembrete. O endereço vai num
// "bilhete" guardado por 3 minutos: o iPhone às vezes abre o app sem o endereço da notificação.
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { title: 'PersisteIA', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'PersisteIA', {
    body: d.body || '', icon: '/icone-192.png', badge: '/icone-192.png',
    tag: d.tag || 'persisteia', data: { url: d.url || '/?app=1#hoje' }
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/?app=1#hoje';
  const destino = (url.split('#')[1] || 'hoje');
  e.waitUntil((async () => {
    try {
      const c = await caches.open('persisteia-bilhetes');
      await c.put('/__abrir', new Response(JSON.stringify({ destino, em: Date.now() }), { headers: { 'Content-Type': 'application/json' } }));
    } catch (_) {}
    const janelas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of janelas) {
      if (new URL(w.url).origin === location.origin) {
        w.postMessage({ abrir: destino });
        try { await w.focus(); } catch (_) {}
        return;
      }
    }
    await self.clients.openWindow(url);
  })());
});
