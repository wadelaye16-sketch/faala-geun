/* ============================================================
   Service worker — FAALA GEUN fonctionne hors connexion.

   1. L'application (pages, styles, scripts, images, contenu) est gardée
      sur l'appareil dès la première visite en ligne : elle s'ouvre
      sans réseau.
   2. Les sons sont gardés par app.js dès l'ouverture de l'application installée
      (ailleurs : dès qu'on les écoute). Les vidéos ne sont jamais prises d'office.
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
  './', './index.html', './assets/css/style.css', './assets/js/outils.js', './assets/js/app.js',
  './data/contenu.js', './manifest.webmanifest'
];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    // Toujours demander au serveur : la copie du navigateur peut avoir
    // 10 minutes de retard, et elle serait gardée jusqu'à la version suivante.
    await cache.addAll(COEUR.map(u => new Request(u, { cache: 'reload' })));

    // Le reste (images, icônes) : au mieux, sans bloquer l'installation.
    await Promise.all(PRECACHE
      .filter(u => !COEUR.includes(u))
      .map(async u => {
        try {
          const r = await fetch(u, { cache: 'no-cache' });   // inchangé : rien n'est retéléchargé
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
      reseauOuCopie(
        fetch(req.url, { cache: 'no-cache' }).then(rep => {
          const copie = rep.clone();
          caches.open(VERSION).then(c => c.put(req, copie));
          return rep;
        }),
        () => caches.match(req))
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

/* La parole du soir. Le service d'envoi ne fait que réveiller le téléphone :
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
    await annoncerDemain();
  })());
});

/* La veille d'un événement : un second message, d'après la liste laissée par
   l'application à sa dernière ouverture (noterVeilles dans app.js). */
async function annoncerDemain() {
  try {
    const rep = await (await caches.open(MEDIAS)).match('veilles.json');
    if (!rep) return;
    const demain = new Date(Date.now() + 864e5).toISOString().slice(0, 10);   // heure de Dakar
    const liste = (await rep.json()).filter(e => e.date === demain);
    if (!liste.length) return;
    await self.registration.showNotification('Demain, incha Allah', {
      body: liste.map(e => [e.titre, e.lieu, e.heure].filter(Boolean).join(' · ')
        + (e.estime ? '\nDate à confirmer selon la lune.' : '')).join('\n'),
      icon: './assets/icons/icon-192.png',
      lang: 'fr',
      tag: 'veille',
      data: { page: liste[0].page }
    });
  } catch {}
}

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil((async () => {
    const adresse = new URL('./index.html#/' + (e.notification.data?.page || 'parole'), self.registration.scope).href;
    for (const c of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) {
      try { await c.focus(); await c.navigate(adresse); return; } catch {}
    }
    await self.clients.openWindow(adresse);
  })());
});

/* Le réseau d'abord. S'il échoue, ou ne répond pas en 4 secondes (réseau
   faible), la copie gardée sur l'appareil, si elle existe. */
async function reseauOuCopie(reseau, copie) {
  const reponse = reseau.catch(() => null);
  const vite = await Promise.race([reponse, new Promise(r => setTimeout(r, 4000))]);
  return vite || await copie() || await reponse || Response.error();
}

/* Connecté : c'est le réseau qui répond. Sinon, le morceau gardé.
   Le lecteur ne demande jamais un fichier d'un bloc mais des tranches
   (« bytes=12345-… ») : il faut savoir y répondre hors ligne. */
function mediaHorsLigne(req) {
  return reseauOuCopie(fetch(req), async () => {
    const cache = await caches.open(MEDIAS);
    const url = req.url.split('?')[0];

    // Gardé par parts (app.js) : on ne lit que les parts demandées, une à la
    // fois, car un morceau entier peut dépasser la mémoire d'un téléphone.
    const infos = await cache.match(url + '?infos').then(r => r && r.json());
    if (infos) return tranche(req, infos.taille, infos.type, (debut, fin) => {
      let ou = debut;
      return new ReadableStream({
        async pull(flux) {
          const n = Math.floor(ou / infos.part);
          const rep = await cache.match(`${url}?part=${n}`);
          if (!rep) return flux.error(new Error('part absente'));
          const bloc = (await rep.blob()).slice(ou - n * infos.part, fin + 1 - n * infos.part);
          flux.enqueue(new Uint8Array(await bloc.arrayBuffer()));
          ou += bloc.size;
          if (ou > fin) flux.close();
        }
      }, { highWaterMark: 0 });
    });

    // Gardé en entier par une version précédente de l'application.
    const plein = await cache.match(url);
    if (!plein) return null;
    const blob = await plein.blob();
    return tranche(req, blob.size, plein.headers.get('Content-Type'), (d, f) => blob.slice(d, f + 1));
  });
}

/* Réponse entière ou partielle, selon ce que demande le lecteur. */
function tranche(req, taille, type, corps) {
  const entetes = { 'Content-Type': type || 'application/octet-stream', 'Accept-Ranges': 'bytes' };
  const m = /^bytes=(\d*)-(\d*)$/.exec((req.headers.get('range') || '').trim());
  if (!m || (m[1] === '' && m[2] === '')) {
    return new Response(corps(0, taille - 1), { headers: { ...entetes, 'Content-Length': String(taille) } });
  }
  const debut = m[1] === '' ? Math.max(0, taille - Number(m[2])) : Number(m[1]);
  const fin = m[1] === '' || m[2] === '' ? taille - 1 : Math.min(Number(m[2]), taille - 1);
  if (debut > fin) {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${taille}` } });
  }
  return new Response(corps(debut, fin), {
    status: 206,
    statusText: 'Partial Content',
    headers: {
      ...entetes,
      'Content-Range': `bytes ${debut}-${fin}/${taille}`,
      'Content-Length': String(fin - debut + 1)
    }
  });
}
