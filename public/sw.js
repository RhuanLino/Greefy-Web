/* Service worker: deixa o app abrir sem internet e trata o clique nas notificações.
   Guarda só as páginas e os arquivos; os dados da conta nunca passam por aqui (os
   flashcards usados sem internet ficam no IndexedDB, em lib/offline). */
const CACHE = 'greefy-web-v2';

/* telas guardadas na instalação, com o JavaScript, o CSS e as fontes de cada uma. São
   trocadas todas juntas quando sai uma versão nova, para uma página nunca ficar sem os
   arquivos dela. */
const PAGES = [
  '/painel', '/estudar', '/cronometro', '/plano', '/edital', '/revisoes', '/revisoes/flashcards', '/revisoes/flashcards/estudar',
  '/cronograma', '/horarios', '/historico', '/estatisticas', '/simulados', '/redacoes', '/competicao', '/perfil', '/ajuda',
  '/config', '/config/conta', '/config/estudo', '/config/notificacoes', '/config/ia', '/config/backup',
];
const ASSETS = ['/manifest.webmanifest', '/icons/icon.svg', '/icons/icon-192.png', '/icons/icon-512.png'];
const PROBE = '/painel'; // muda a cada build, porque cita os arquivos com hash
const VERSION = '/__sw/versao'; // cópia da PROBE da última vez em que tudo foi guardado
const SLOW = 4000; // servidor que não responde nem recusa: passa a usar o que está guardado

const LIMIT = 15000; // prazo de cada arquivo baixado para guardar
const get = (url, cache) => fetch(url, { cache, signal: AbortSignal.timeout(LIMIT) });

const STATIC = /\/_next\/static\/[^"'\\\s)<>]+/g;

/* guarda um arquivo do build e devolve o texto dele, se for CSS (que cita as fontes) */
async function keep(cache, url) {
  let res = await cache.match(url);
  if (!res) {
    res = await get(url);
    if (!res.ok) throw new Error(url + ': ' + res.status);
    await cache.put(url, res.clone());
  }
  return url.split('?')[0].endsWith('.css') ? res.text() : '';
}
async function keepAll(cache, urls) {
  const css = await Promise.all([...urls].map(async (u) => [u, await keep(cache, u)]));
  const fonts = new Set(css.flatMap(([u, text]) => [...text.matchAll(/url\(["']?([^"')]+)/g)]
    .map((m) => new URL(m[1], new URL(u, location.origin)))
    .filter((f) => f.origin === location.origin).map((f) => f.pathname + f.search)));
  await Promise.all([...fonts].map((u) => keep(cache, u)));
}

/* guarda tudo se a versão mudou. Uma página que falhar não impede as outras, mas a versão
   só é marcada quando todas entram: senão, a próxima abertura tenta de novo. */
async function precache() {
  const cache = await caches.open(CACHE);
  const probe = await get(PROBE, 'no-cache');
  if (!probe.ok) throw new Error(PROBE + ': ' + probe.status);
  const version = await probe.text();
  const saved = await cache.match(VERSION);
  if (saved && await saved.text() === version) return;

  const done = await Promise.all([
    ...PAGES.map(async (url) => {
      const res = await get(url, 'no-cache');
      if (!res.ok || res.redirected) throw new Error(url + ': ' + res.status);
      const html = await res.clone().text();
      await keepAll(cache, new Set(html.match(STATIC) || []));
      await cache.put(url, res); // por último: a página só entra com os arquivos dela
    }),
    ...ASSETS.map((url) => cache.add(url)),
  ].map((p) => p.then(() => true, (e) => { console.warn('[sw]', e); return false; })));
  if (done.every(Boolean)) await cache.put(VERSION, new Response(version));
}

/* uma por vez; um pedido feito durante outra confere de novo no fim */
let working = Promise.resolve();
const update = () => (working = working.then(precache).catch((e) => console.warn('[sw]', e)));

self.addEventListener('install', (e) => {
  e.waitUntil(update().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/* o app avisa a cada abertura (lib/notify.ts): sw.js pode não mudar entre duas versões do site */
self.addEventListener('message', (e) => {
  if (e.data === 'update') e.waitUntil(update());
});

const put = (req, res) => {
  if (res && res.ok && res.type === 'basic') {
    const copy = res.clone();
    caches.open(CACHE).then((c) => c.put(req, copy));
  }
  return res;
};

async function page(req, url) {
  const saved = await caches.match(url.pathname) // a mesma tela, com qualquer parâmetro
    || await caches.match('/painel');
  const net = fetch(req).then((res) => (PAGES.includes(url.pathname) ? res : put(req, res))); // as da lista só mudam em precache()
  if (!saved) return net;
  net.catch(() => {}); // pode falhar depois do prazo
  return Promise.race([net, new Promise((_, no) => setTimeout(no, SLOW))]).then((res) => (res.status >= 500 ? saved : res), () => saved);
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  // no Docker a API fica no mesmo endereço do site: não passa pelo cache
  if (url.pathname.startsWith('/api/')) return;

  // arquivos do build têm hash no nome e nunca mudam: cache primeiro
  if (url.pathname.startsWith('/_next/static/')) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => put(req, res))));
    return;
  }
  if (req.mode === 'navigate') { e.respondWith(page(req, url)); return; }

  // o resto: rede primeiro (para pegar atualizações), cache se estiver sem internet
  e.respondWith(
    fetch(req).then((res) => put(req, res)).catch(async () => (await caches.match(req)) || Response.error()),
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) { if ('focus' in c) return c.focus(); }
      return self.clients.openWindow('/painel');
    }),
  );
});
