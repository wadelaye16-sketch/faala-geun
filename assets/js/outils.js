/* ============================================================
   FAALA GEUN — zikr, galerie et livres
   Zikr, galerie,
   et livres de khassaïdes. Chargé avant app.js, qui affiche ces pages.
   ============================================================ */

'use strict';

/** Textes et listes chargés après la première page (data/*.json). */
let GALERIE = null;

/* ---------------- Partager sur WhatsApp ---------------- */

const SITE = () => new URL('./', location.href.split('#')[0]).href;

function partage(texte, lien, nom = 'Partager') {
  return `<a class="partage" href="https://wa.me/?text=${encodeURIComponent(texte + '\n\n' + lien)}" target="_blank" rel="noopener" aria-label="Partager sur WhatsApp">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 20.5l1.3-4.4A8.5 8.5 0 1 1 8 19.3zM9 8.5c-.3 3.2 3 6.5 6.2 6.5l1-1.8-2.2-1.2-1 .9c-1-.4-1.9-1.3-2.3-2.3l.9-1-1-2.2z"/></svg>${esc(nom)}</a>`;
}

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
const zikr = () => ({ choix: 0, but: 33, comptes: {}, ...garde.lire('zikr', {}) });

function majZikr(z) {
  const n = z.comptes[z.choix] || 0;
  const el = document.querySelector('.zikr__bouton');
  if (!el) return;
  el.querySelector('b').textContent = n;
  el.style.setProperty('--part', z.but ? (n && n % z.but === 0 ? 1 : n % z.but / z.but) : 0);
  el.querySelector('small').textContent = z.but ? `sur ${Math.max(1, Math.ceil(n / z.but)) * z.but}` : 'touche pour compter';
}

/* ---------------- Les livres de khassaïdes ----------------
   Les pages restent chez archive.org (Daaray Kamil) : on les affiche, on ne les copie pas. */

const pageLivre = (l, n, nette) => `https://archive.org/download/${l.ou}/page/n${n}_w${nette ? (l.double ? 1400 : 1000) : (l.double ? 700 : 500)}.jpg`;

function livre(l) {
  const vues = [];
  for (let n = l.de; n <= l.a; n++) {
    if (l.double) for (const c of l.gauche ? ['g', 'd'] : ['d', 'g']) vues.push([n, c]);
    else vues.push([n, '']);
  }
  if (l.sauf) vues.splice(-l.sauf);
  return `<div class="livre">${vues.map(([n, c], k) => `<div class="livre__page ${c ? 'livre__page--' + c : ''}">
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
    const z = zikr(), c = ZIKRS[z.choix];
    return `
    <div class="page-tete"><h1>Zikr</h1><p>Touche le cercle à chaque fois. Ton compte est gardé, même si tu fermes l'appli.</p></div>
    <div class="filtres">${ZIKRS.map((x, i) => `<button class="filtre ${i === z.choix ? 'actif' : ''}" data-zikr="${i}">${esc(x[0])}</button>`).join('')}</div>
    <div class="zikr">
      <p class="zikr__arabe" lang="ar" dir="rtl">${c[1]}</p>
      <p class="zikr__sens">${esc(c[2])}</p>
      <button class="zikr__bouton" type="button" aria-label="Compter"><b>0</b><small></small></button>
      <div class="zikr__but" role="group" aria-label="But">${[33, 100, 1000, 0].map(b => `<button class="filtre ${b === z.but ? 'actif' : ''}" data-but="${b}">${b || 'Sans but'}</button>`).join('')}</div>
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

/** La galerie, sur l'accueil, dès qu'il y a des photos. */
function accueilOutils() {
  if (!GALERIE?.photos.length) return '';
  return `<section class="section">
      <div class="section__tete"><h2>Découvrir</h2></div>
      <div class="vies"><a class="vie" href="#/galerie"><span><strong>${esc(GALERIE.titre)}</strong><small>${esc(GALERIE.sous)}</small></span></a></div>
    </section>`;
}

/** Après chaque affichage de page. */
function apresAffichage(route) {
  if (route === 'lire') preparerLivre();
  if (route === 'zikr') majZikr(zikr());
}

/** Change le contenu sans rejouer l'arrivée ni remonter en haut. */
function redessiner() { const y = scrollY; afficher(); scrollTo({ top: y, behavior: 'instant' }); }

document.addEventListener('click', e => {
  const sur = s => e.target.closest(s);
  if (sur('.zikr__bouton')) {
    const z = zikr(), n = z.comptes[z.choix] = (z.comptes[z.choix] || 0) + 1;
    garde.ecrire('zikr', z);
    navigator.vibrate?.(z.but && n % z.but === 0 ? [90, 60, 90] : 12);
    return majZikr(z);
  }
  let b;
  if (b = sur('[data-zikr]')) { const z = zikr(); z.choix = +b.dataset.zikr; garde.ecrire('zikr', z); return redessiner(); }
  if (b = sur('[data-but]')) { const z = zikr(); z.but = +b.dataset.but; garde.ecrire('zikr', z); return redessiner(); }
  if (sur('#zikr-zero')) { const z = zikr(); z.comptes[z.choix] = 0; garde.ecrire('zikr', z); return majZikr(z); }
  if (b = sur('[data-onglet]')) { onglet = b.dataset.onglet; return redessiner(); }
  if (b = sur('[data-page-encore]')) {
    const cadre = b.closest('.livre__page'); cadre.querySelector('span').textContent = 'La page arrive…';
    return demanderPage(cadre.querySelector('img'));
  }
});
