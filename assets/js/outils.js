/* ============================================================
   FAALA GEUN — zikr, galerie et livres
   Zikr, galerie,
   et livres de khassaïdes. Chargé avant app.js, qui affiche ces pages.
   ============================================================ */

'use strict';

/** Textes et listes chargés après la première page (data/*.json). */
let GALERIE = null;

const garde = {
  lire(cle, defaut) { try { return JSON.parse(localStorage.getItem(cle)) ?? defaut; } catch { return defaut; } },
  ecrire(cle, v) { try { localStorage.setItem(cle, JSON.stringify(v)); } catch {} }
};

/* ---------------- Zikr ---------------- */

const ZIKRS = [
  ['Soubhanallah', 'سُبْحَانَ اللّٰهِ', 'Gloire à Dieu'],
  ['Alhamdoulillah', 'الْحَمْدُ لِلّٰهِ', 'Louange à Dieu'],
  ['Allahou Akbar', 'اللّٰهُ أَكْبَرُ', 'Dieu est le plus grand'],
  ['La ilaha illa Allah', 'لَا إِلٰهَ إِلَّا اللّٰهُ', 'Il n\'y a de dieu que Dieu'],
  ['Astaghfiroullah', 'أَسْتَغْفِرُ اللّٰهَ', 'Je demande pardon à Dieu'],
  ['Prière sur le Prophète', 'اللّٰهُمَّ صَلِّ عَلَى سَيِّدِنَا مُحَمَّدٍ', 'Ô Dieu, prie sur notre maître Mohammed']
];
/* perso : les zikrs écrits par la personne, [[clé, texte]…]. Ils restent dans son téléphone. */
const zikr = () => ({ choix: 0, but: 33, comptes: {}, perso: [], ...garde.lire('zikr', {}) });
let butEcrit = false;   // champ « Autre nombre » ouvert

/** Un tintement doux quand le nombre voulu est atteint. Fabriqué par le téléphone : aucun fichier, marche sans réseau. */
let cloche = null;
function tinter() {
  try {
    cloche ||= new (window.AudioContext || window.webkitAudioContext)();
    const jouer = () => {
      const t = cloche.currentTime + .02;
      for (const [note, debut, force] of [[659.25, 0, .3], [987.77, .18, .26], [1975.5, .18, .06]]) {
        const son = cloche.createOscillator(), volume = cloche.createGain();
        son.frequency.value = note;
        volume.gain.setValueAtTime(0, t + debut);
        volume.gain.linearRampToValueAtTime(force, t + debut + .012);
        volume.gain.exponentialRampToValueAtTime(.0001, t + debut + 1.6);
        son.connect(volume).connect(cloche.destination);
        son.start(t + debut); son.stop(t + debut + 1.7);
      }
    };
    // Après un appel ou une mise en veille, l'iPhone endort le son : on le réveille d'abord.
    if (cloche.state === 'running') jouer(); else cloche.resume().then(jouer, () => {});
  } catch { /* pas de son sur cet appareil : le cercle plein le montre */ }
}

let zikrEcrit = null;   // formulaire ouvert : '' pour un nouveau, sinon la clé à modifier

function majZikr(z) {
  const n = z.comptes[z.choix] || 0;
  const el = document.querySelector('.zikr__bouton');
  if (!el) return;
  el.querySelector('b').textContent = n;
  el.style.setProperty('--part', z.but ? (n && n % z.but === 0 ? 1 : n % z.but / z.but) : 0);
  el.querySelector('small').textContent = !z.but ? 'touche pour compter' : n && n % z.but === 0 ? 'Nombre atteint' : `sur ${Math.ceil((n + 1) / z.but) * z.but}`;
}

/* ---------------- Les livres de khassaïdes ----------------
   Les pages restent chez archive.org (Daaray Kamil) : on les affiche, on ne les copie pas. */

const pageLivre = (l, n, nette) => `https://archive.org/download/${l.ou}/page/n${n}_w${nette ? (l.double ? 1400 : 1000) : (l.double ? 700 : 500)}.jpg`;

/** Où couper l'image. l.cadre : [marge de côté, haut, bas, largeur/hauteur], en parts de l'image. */
function coupe(l, cote) {
  if (!l.cadre && cote !== 'c') return '';
  const [m, haut, bas, forme] = l.cadre || [.065, .0996, .897, 1.29], h = bas - haut;
  const large = cote === 'c' ? l.large || .58 : l.double ? .5 - m : 1 - 2 * m;
  const x = cote === 'c' ? .5 - large / 2 + (l.decale || 0) : cote === 'd' ? .5 : m;
  const pc = v => (v * 100).toFixed(2) + '%';
  return `style="--forme:${(forme * large / h).toFixed(4)};--l:${pc(1 / large)};--x:${pc(-x / large)};--y:${pc(-haut / h)}"`;
}

function livre(l) {
  const vues = [];
  for (let n = l.de; n <= l.a; n++) {
    if (l.centre?.includes(n)) vues.push([n, 'c']);
    else if (l.double) for (const c of l.gauche ? ['g', 'd'] : ['d', 'g']) vues.push([n, c]);
    else vues.push([n, '']);
  }
  if (l.sauf) vues.splice(-l.sauf);
  return `<div class="livre">${vues.map(([n, c], k) => `<div class="livre__page ${coupe(l, c) ? 'livre__page--coupe' : c ? 'livre__page--' + c : ''}" ${coupe(l, c)}>
      <span>Page ${k + 1} sur ${vues.length}</span><img data-vite="${esc(pageLivre(l, n))}" data-nette="${esc(pageLivre(l, n, true))}" alt="Page ${k + 1}"></div>`).join('')}</div>
    <p class="khassaide__source">Livre mis en ligne par ${esc(l.par)}, affiché depuis <a href="https://archive.org/details/${esc(l.ou.split('/')[0])}" target="_blank" rel="noopener">archive.org</a>. Il faut du réseau.</p>`;
}

/* archive.org est lent : on demande chaque page bien avant qu'elle soit à l'écran,
   trois à la fois, d'abord en version légère, puis en version nette. */
let file = [], enRoute = 0;
const guetteurLivre = 'IntersectionObserver' in window && new IntersectionObserver(vues => {
  for (const v of vues) if (v.isIntersecting) { guetteurLivre.unobserve(v.target); demanderPage(v.target.querySelector('img')); }
}, { rootMargin: '600px 0px 2600px' });

function demanderPage(img) {
  file.push([0, img, 0]);
  avancerFile();
}
function avancerFile() {
  file = file.filter(([, img]) => img.isConnected);      // page quittée : on n'attend plus ses images
  file.sort((a, b) => a[0] - b[0]);
  while (enRoute < 3 && file.length) {
    const [nette, img, essai] = file.shift(), essaiImage = new Image();
    enRoute++;
    const fini = () => { enRoute--; clearTimeout(tard); essaiImage.onload = essaiImage.onerror = null; avancerFile(); };
    const rate = () => {
      if (essai < 2 && navigator.onLine) file.push([nette, img, essai + 1]);
      else if (!nette) img.parentElement.querySelector('span').innerHTML = 'La page n\'est pas arrivée.<br><button type="button" class="btn btn--ligne" data-page-encore>Réessayer</button>';
      fini();
    };
    const tard = setTimeout(() => { rate(); essaiImage.src = ''; }, 30000);
    essaiImage.onerror = rate;
    essaiImage.onload = () => {
      img.src = essaiImage.src;
      img.parentElement.classList.add('la');
      if (!nette) file.push([1, img, 0]);
      fini();
    };
    essaiImage.src = nette ? img.dataset.nette : img.dataset.vite;
  }
}
function preparerLivre() {
  document.querySelectorAll('.livre img').forEach(i => guetteurLivre ? guetteurLivre.observe(i.parentElement) : demanderPage(i));
}

/** Onglet choisi dans un khassaïde : livre, traduction ou texte simple. */
let onglet = null;

/* ---------------- Les pages ---------------- */

const PAGES_OUTILS = {

  zikr() {
    const z = zikr(), mien = z.perso.find(([k]) => k === z.choix), c = ZIKRS[z.choix] || ZIKRS[0];
    const puce = (cle, nom) => `<button class="filtre ${cle === z.choix ? 'actif' : ''}" data-zikr="${esc(cle)}">${esc(nom)}</button>`;
    const texte = z.perso.find(([k]) => k === zikrEcrit)?.[1] || '';
    return `
    <div class="page-tete"><h1>Zikr</h1><p>Touche le cercle à chaque fois. Ton compte est gardé, même si tu fermes l'appli.</p></div>
    <div class="filtres"><button class="filtre filtre--ecrire" type="button" data-zikr-ecrire="">+ Écrire le mien</button>${z.perso.map(([k, t]) => puce(k, t)).join('')}${ZIKRS.map((x, i) => puce(i, x[0])).join('')}</div>
    ${zikrEcrit === null ? '' : `<form class="zikr__form">
      <label for="zikr-texte">Écris le zikr que tu veux faire</label>
      <textarea id="zikr-texte" rows="3" maxlength="300" dir="auto" required>${esc(texte)}</textarea>
      <div><button class="btn btn--gold" type="submit">Enregistrer</button><button class="btn btn--ligne" type="button" data-zikr-annuler>Annuler</button></div>
    </form>`}
    <div class="zikr">
      ${mien ? `<p class="zikr__mien" dir="auto">${esc(mien[1])}</p>
      <p class="zikr__gerer"><button type="button" data-zikr-ecrire="${esc(mien[0])}">Modifier</button><button type="button" data-zikr-effacer>Supprimer</button></p>`
      : `<p class="zikr__arabe" lang="ar" dir="rtl">${c[1]}</p>
      <p class="zikr__sens">${esc(c[2])}</p>`}
      <button class="zikr__bouton" type="button" aria-label="Compter"><b>0</b><small></small></button>
      <div class="zikr__but" role="group" aria-label="But">${[33, 100, 1000].map(b => `<button class="filtre ${b === z.but ? 'actif' : ''}" data-but="${b}">${b}</button>`).join('')}<button class="filtre ${z.but && ![33, 100, 1000].includes(z.but) ? 'actif' : ''}" type="button" data-but-ecrire>${z.but && ![33, 100, 1000].includes(z.but) ? z.but : 'Autre nombre'}</button><button class="filtre ${z.but ? '' : 'actif'}" data-but="0">Sans but</button></div>
      ${butEcrit ? `<form class="zikr__nombre"><label for="zikr-nombre">Écris le nombre que tu veux</label>
        <div><input id="zikr-nombre" type="number" inputmode="numeric" min="1" max="1000000" step="1" required value="${z.but || ''}"><button class="btn btn--gold" type="submit">Valider</button></div></form>` : ''}
      <button class="btn btn--ligne" type="button" id="zikr-zero">Remettre à zéro</button>
    </div>`;
  },

  galerie() {
    if (!GALERIE?.photos.length) return messageVide('Les photos arrivent bientôt, incha Allah.');
    return `
    <a class="bio__retour" href="#/accueil">← Accueil</a>
    <div class="page-tete"><h1>${esc(GALERIE.titre)}</h1><p>${esc(GALERIE.sous)}</p></div>
    <div class="galerie">${GALERIE.photos.map(p => `<figure><img src="${esc(p.image)}" alt="${esc(p.titre)}" loading="lazy"><figcaption>${esc(p.titre)}</figcaption></figure>`).join('')}</div>`;
  }
};

const couvertures = textes => textes.map(t => `<a href="#/lire/${esc(t.id)}">
        <span class="livres__couverture" lang="ar" dir="rtl">${esc(t.arabe)}</span><strong>${esc(t.titre)}</strong></a>`).join('');

/** « Découvrir », sur l'accueil : les livres de khassaïdes, puis la galerie dès qu'il y a des photos. */
function accueilOutils() {
  const photos = GALERIE?.photos.length;
  if (!KHASSAIDES && !photos) return '';
  return `<section class="section">
      <div class="section__tete"><h2>Découvrir</h2>${KHASSAIDES ? '<a href="#/lire">Tout voir →</a>' : ''}</div>
      ${KHASSAIDES ? `<div class="livres">${couvertures(KHASSAIDES.textes.slice(0, 8))}</div>` : ''}
      ${photos ? `<div class="vies"><a class="vie" href="#/galerie"><span><strong>${esc(GALERIE.titre)}</strong><small>${esc(GALERIE.sous)}</small></span></a></div>` : ''}
    </section>`;
}

/* ---------------- Mame Cheikh Ibra Fall, en premier sur l'accueil ---------------- */

/** Ses vidéos (Jazboul Mouride, celles qui le nomment d'abord) et les chants Sam Fall. */
function contenuMameCheikh() {
  const nomme = v => /ibra(hima)? fall/.test(nu(v.titre)) ? 1 : 0;
  return {
    jazboul: DATA.videos.filter(v => nu(v.categorie) === 'jazboul mouride')
      .sort((a, b) => nomme(b) - nomme(a) || parDateDesc(a, b)).slice(0, 4),
    samFall: DATA.audios.filter(a => nu(a.categorie) === 'sam fall')
  };
}

const lignesMameCheikh = () => `<div class="vies" id="vie-mame-cheikh">
      ${BIOGRAPHIE ? `<a class="vie" href="#/biographie">${BIOGRAPHIE.image ? `<img src="${esc(BIOGRAPHIE.image)}" alt="">` : '<span class="vie__logo"></span>'}<span><strong>Sa vie</strong><small>${esc(BIOGRAPHIE.court || '')}</small></span></a>` : ''}
      <a class="vie" href="#/parole"><span class="vie__logo"></span><span><strong>Sa parole du jour</strong><small>En wolof et en français</small></span></a>
    </div>`;

function accueilMameCheikh(jazboul, samFall) {
  return `<section class="section mame-cheikh">
      <div class="section__tete"><h2>Mame Cheikh Ibra Fall</h2></div>
      ${lignesMameCheikh()}
      ${jazboul.length ? `<div class="section__tete"><h3>Vidéos Jazboul Mouride</h3><a href="#/videos" data-voir-jazboul>Tout voir →</a></div>
      <div class="grille">${jazboul.map(v => carteVideo(v, DATA.videos.indexOf(v))).join('')}</div>` : ''}
      ${samFall.length ? `<div class="section__tete"><h3>Sam Fall</h3><a href="#/musiques" data-voir-genre="${esc(samFall[0].categorie)}">Tout voir →</a></div>
      <div class="rail">${samFall.map(a => lignePiste(a, DATA.audios.indexOf(a))).join('')}</div>` : ''}
    </section>`;
}

/* ---------------- L'ouverture : quinze secondes de Sam Fall ----------------
   Les téléphones interdisent le son avant un vrai toucher (faire défiler ne compte pas).
   Un écran d'ouverture demande donc ce toucher : le chant part aussitôt.
   Là où le son est déjà permis, il part seul et l'écran s'efface.
   Une seule fois par ouverture, et jamais par-dessus un morceau ou une vidéo. */
(() => {
  try { if (sessionStorage.getItem('ouverture')) return; } catch { return; }
  const Son = window.AudioContext || window.webkitAudioContext;
  if (!Son) return;
  let ctx, morceau = null, source = null, volume, fini = false;
  try { ctx = new Son(); } catch { return; }

  const ecran = document.createElement('button');
  ecran.type = 'button';
  ecran.className = 'ouverture';
  ecran.innerHTML = `<span class="ouverture__voix" aria-hidden="true">${[[.55, .8], [.82, .6], [1, .95], [.82, .7], [.55, .52]]
    .map(([h, d]) => `<i style="--h:${h};--d:${d}s"></i>`).join('')}</span>
    <strong>FAALA GEUN</strong><span class="ouverture__mot">Touche l'écran pour entrer</span>`;
  document.body.append(ecran);
  document.documentElement.classList.add('ouvre');
  ecran.focus({ preventScroll: true });

  const entrer = () => {
    if (ecran.classList.contains('part')) return;
    try { sessionStorage.setItem('ouverture', '1'); } catch {}
    document.documentElement.classList.remove('ouvre');
    ecran.classList.add('part');
    setTimeout(() => ecran.remove(), 450);
  };
  const arreter = () => {
    if (fini) return;
    fini = true;
    if (source) volume.gain.setTargetAtTime(0, ctx.currentTime, .1);
    setTimeout(() => ctx.close().catch(() => {}), source ? 600 : 0);
  };
  const jouer = () => {
    if (source || fini || !morceau || ctx.state !== 'running') return;
    source = ctx.createBufferSource(); volume = ctx.createGain();
    source.buffer = morceau;
    source.connect(volume).connect(ctx.destination);
    source.onended = arreter;
    source.start();
    entrer();
  };

  ecran.addEventListener('click', () => { ctx.resume().then(jouer, () => {}); entrer(); });
  document.addEventListener('play', arreter, true);                         // un morceau démarre
  document.addEventListener('click', e => { if (e.target.closest?.('[data-video], [data-piste], [data-direct]')) arreter(); }, true);
  document.addEventListener('visibilitychange', () => { if (document.hidden && source) arreter(); });

  // Chargé et préparé tout de suite, pour être prêt au moment du toucher.
  fetch('assets/sons/ouverture.mp3')
    .then(r => r.ok ? r.arrayBuffer() : Promise.reject())
    .then(octets => new Promise((oui, non) => ctx.decodeAudioData(octets, oui, non)))
    .then(m => { morceau = m; jouer(); })
    .catch(arreter);
})();

/** Après chaque affichage de page. */
function apresAffichage(route) {
  if (route === 'lire') preparerLivre();
  if (route === 'zikr') majZikr(zikr());
  else { zikrEcrit = null; butEcrit = false; }
}

/** Change le contenu sans rejouer l'arrivée ni remonter en haut. */
function redessiner() {
  const y = scrollY, x = document.querySelector('.filtres')?.scrollLeft || 0;
  afficher();
  scrollTo({ top: y, behavior: 'instant' });
  const rangee = document.querySelector('.filtres');
  if (rangee) rangee.scrollLeft = x;
}

document.addEventListener('click', e => {
  const sur = s => e.target.closest(s);
  if (sur('.zikr__bouton')) {
    const z = zikr(), n = z.comptes[z.choix] = (z.comptes[z.choix] || 0) + 1;
    garde.ecrire('zikr', z);
    const atteint = z.but && n % z.but === 0;
    if (atteint) tinter();
    navigator.vibrate?.(atteint ? [90, 60, 90] : 12);
    return majZikr(z);
  }
  if (sur('[data-voir-jazboul]')) { filtreActif.videos = 'Jazboul Mouride'; return; }
  let b;
  if (b = sur('[data-voir-genre]')) { filtreActif.musiques = b.dataset.voirGenre; return; }
  if (b = sur('[data-zikr]')) { const z = zikr(); const c = b.dataset.zikr; z.choix = c in ZIKRS ? +c : c; zikrEcrit = null; garde.ecrire('zikr', z); return redessiner(); }
  if (b = sur('[data-zikr-ecrire]')) { zikrEcrit = b.dataset.zikrEcrire; redessiner(); return document.getElementById('zikr-texte').focus(); }
  if (sur('[data-zikr-annuler]')) { zikrEcrit = null; return redessiner(); }
  if (sur('[data-zikr-effacer]')) {
    if (!confirm('Supprimer ce zikr et son compte ?')) return;
    const z = zikr(); z.perso = z.perso.filter(([k]) => k !== z.choix); delete z.comptes[z.choix]; z.choix = 0; zikrEcrit = null;
    garde.ecrire('zikr', z); return redessiner();
  }
  if (b = sur('[data-but]')) { const z = zikr(); z.but = +b.dataset.but; butEcrit = false; garde.ecrire('zikr', z); return redessiner(); }
  if (sur('[data-but-ecrire]')) { butEcrit = !butEcrit; redessiner(); return document.getElementById('zikr-nombre')?.select(); }
  if (sur('#zikr-zero')) { const z = zikr(); z.comptes[z.choix] = 0; garde.ecrire('zikr', z); return majZikr(z); }
  if (b = sur('[data-onglet]')) { onglet = b.dataset.onglet; return redessiner(); }
  if (b = sur('[data-page-encore]')) {
    const cadre = b.closest('.livre__page'); cadre.querySelector('span').textContent = 'La page arrive…';
    return demanderPage(cadre.querySelector('img'));
  }
});

document.addEventListener('submit', e => {
  if (e.target.matches('.zikr__nombre')) {
    e.preventDefault();
    const n = Math.round(+document.getElementById('zikr-nombre').value);
    if (!(n >= 1 && n <= 1e6)) return;
    const z = zikr(); z.but = n; butEcrit = false;
    garde.ecrire('zikr', z);
    return redessiner();
  }
  if (!e.target.matches('.zikr__form')) return;
  e.preventDefault();
  const texte = document.getElementById('zikr-texte').value.trim();
  if (!texte) return;
  const z = zikr(), ancien = z.perso.find(([k]) => k === zikrEcrit);
  if (ancien) ancien[1] = texte;
  else { z.choix = 'p' + Date.now(); z.perso.unshift([z.choix, texte]); }
  zikrEcrit = null;
  garde.ecrire('zikr', z);
  redessiner();
});
