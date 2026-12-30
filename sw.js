/* ============================================================
   Service worker — FAALA GEUN fonctionne hors connexion.

   1. L'application (pages, styles, scripts, images, contenu) est gardée
      sur l'appareil dès la première visite en ligne : elle s'ouvre
      sans réseau.
   2. Les morceaux et vidéos ne sont pas téléchargés d'office (trop
      lourds) : ils sont gardés automatiquement dès qu'on les écoute.
      Ils vivent dans un cache à part, qui survit aux mises à jour.
   3. Un morceau gardé est servi depuis l'appareil, y compris les
      demandes partielles (le lecteur avance par petits morceaux).

   VERSION et PRECACHE sont remplis par build.js à chaque publication.
   Ne les modifie pas à la main.
   ============================================================ */

'use strict';

const VERSION = 'faala-geun-v11';        // daté par build.js
const MEDIAS = 'faala-medias-v1';        // morceaux et vidéos gardés hors ligne
const PRECACHE = [];                     // rempli par build.js

/* Indispensables : si l'un manque, l'installation échoue et l'ancienne
   version reste en place — mieux qu'une application cassée hors ligne. */
const COEUR = [
  './', './index.html', './assets/css/style.css', './assets/js/app.js',
  './data/contenu.js', './manifest.webmanifest'
];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await cache.addAll(COEUR);

    // Le reste (images, icônes) : au mieux, sans bloquer l'installation.
    await Promise.all(PRECACHE
      .filter(u => !COEUR.includes(u))
      .map(async u => {
        try {
          const r = await fetch(u);
          if (r.ok) await cache.put(u, r);
        } catch {}
      }));

    await self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    // On supprime les anciennes versions de l'application, mais jamais
    // les morceaux gardés : ils ne sont pas liés à une version précise.
    for (const nom of await caches.keys()) {
      if (nom.startsWith('faala-geun-') && nom !== VERSION) {
        await caches.delete(nom);
      }
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== location.origin) return;   // YouTube et autres : hors de notre portée

  // L'espace de gestion et son serveur ne passent JAMAIS par le cache,
  // sinon une ancienne version de l'interface reste bloquée.
  if (url.pathname.includes('admin') || url.pathname.startsWith('/api/')) return;

  // Morceaux et vidéos : depuis l'appareil s'ils sont gardés, sinon réseau.
  if (/\/medias\/(audios|videos)\//.test(url.pathname)) {
    e.respondWith(mediaHorsLigne(req));
    return;
  }

  // Le contenu : réseau d'abord, pour voir les ajouts tout de suite.
  if (url.pathname.endsWith('contenu.js')) {
    e.respondWith(
      fetch(req)
        .then(rep => {
          const copie = rep.clone();
          caches.open(VERSION).then(c => c.put(req, copie));
          return rep;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  // Le reste (pages, styles, scripts, images) : depuis l'appareil d'abord.
  e.respondWith(
    caches.match(req).then(hit => hit || fetch(req).then(rep => {
      if (rep.ok && rep.type === 'basic') {
        const copie = rep.clone();
        caches.open(VERSION).then(c => c.put(req, copie));
      }
      return rep;
    })).catch(() => (req.mode === 'navigate'
      ? caches.match('./index.html')
      : Response.error()))
  );
});

/* La parole du matin. Le service d'envoi ne fait que réveiller le téléphone :
   la parole est choisie ici, d'après la date (même règle que dans app.js). */
self.addEventListener('push', e => {
  e.waitUntil((async () => {
    let p = null;
    try {
      const rep = await caches.match('./data/paroles.json') || await fetch('./data/paroles.json');
      const { debut, paroles } = await rep.json();
      const n = Math.floor(Date.now() / 864e5) - Math.floor(Date.parse(debut) / 864e5);
      p = paroles[Math.max(0, n) % paroles.length];
    } catch {}
    await self.registration.showNotification('Mame Cheikh Ibra Fall', {
      body: p ? p.wo + '\n\n' + p.fr : 'La parole du jour est arrivée.',
      icon: './assets/icons/icon-192.png',
      image: p ? './' + p.image : undefined,
      lang: 'wo',
      tag: 'parole'
    });
  })());
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil((async () => {
    const adresse = new URL('./index.html#/parole', self.registration.scope).href;
    for (const c of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) {
      try { await c.focus(); await c.navigate(adresse); return; } catch {}
    }
    await self.clients.openWindow(adresse);
  })());
});

/* Sert un morceau gardé, en entier ou par tranches.
   Le lecteur audio ne télécharge jamais un fichier d'un bloc : il demande
   des tranches (« bytes=12345-… »). Il faut donc savoir y répondre hors
   ligne, sinon l'avance et le démarrage ne fonctionnent pas. */
async function mediaHorsLigne(req) {
  // Connecté : c'est le réseau qui répond, en tranches, sans rien charger
  // en mémoire. Sans réseau, on sert le morceau gardé sur l'appareil.
  try {
    return await fetch(req);
  } catch {
    // pas de réseau : on passe au cache ci-dessous
  }
  const cache = await caches.open(MEDIAS);
  const plein = await cache.match(req.url);
  if (!plein) return Response.error();           // ni réseau ni copie : rien à faire

  const demande = req.headers.get('range');
  const type = plein.headers.get('Content-Type') || 'application/octet-stream';

  if (!demande) {
    const entetes = new Headers({ 'Content-Type': type, 'Accept-Ranges': 'bytes' });
    return new Response(await plein.blob(), { status: 200, headers: entetes });
  }

  const m = /^bytes=(\d*)-(\d*)$/.exec(demande.trim());
  if (!m) return fetch(req);

  const blob = await plein.blob();
  const taille = blob.size;
  let debut;
  let fin;

  if (m[1] === '') {                             // « les N derniers octets »
    debut = Math.max(0, taille - parseInt(m[2], 10));
    fin = taille - 1;
  } else {
    debut = parseInt(m[1], 10);
    fin = m[2] === '' ? taille - 1 : Math.min(parseInt(m[2], 10), taille - 1);
  }

  if (debut > fin || debut >= taille) {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${taille}` } });
  }

  const tranche = blob.slice(debut, fin + 1);
  return new Response(tranche, {
    status: 206,
    statusText: 'Partial Content',
    headers: {
      'Content-Type': type,
      'Content-Range': `bytes ${debut}-${fin}/${taille}`,
      'Content-Length': String(tranche.size),
      'Accept-Ranges': 'bytes'
    }
  });
}
