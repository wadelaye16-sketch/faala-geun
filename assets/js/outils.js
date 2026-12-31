/* ============================================================
   FAALA GEUN — pages « Chaque jour » et « Découvrir »
   Heures de prière, zikr, préparation du Magal, leçons, galerie,
   et livres de khassaïdes. Chargé avant app.js, qui affiche ces pages.
   ============================================================ */

'use strict';

/** Textes et listes chargés après la première page (data/*.json). */
let MAGAL = null, LECONS = null, GALERIE = null;

/* ---------------- Partager sur WhatsApp ---------------- */

const SITE = () => new URL('./', location.href.split('#')[0]).href;

function partage(texte, lien, nom = 'Partager') {
  return `<a class="partage" href="https://wa.me/?text=${encodeURIComponent(texte + '\n\n' + lien)}" target="_blank" rel="noopener" aria-label="Partager sur WhatsApp">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 20.5l1.3-4.4A8.5 8.5 0 1 1 8 19.3zM9 8.5c-.3 3.2 3 6.5 6.2 6.5l1-1.8-2.2-1.2-1 .9c-1-.4-1.9-1.3-2.3-2.3l.9-1-1-2.2z"/></svg>${esc(nom)}</a>`;
}

/* ---------------- Heures de prière ----------------
   Calcul fait dans le téléphone, d'après la position du soleil :
   aucun service extérieur, et ça marche sans réseau. */

const VILLES = [
  ['Touba', 14.863, -15.876, 'Africa/Dakar'], ['Dakar', 14.693, -17.447, 'Africa/Dakar'],
  ['Thiès', 14.791, -16.926, 'Africa/Dakar'], ['Diourbel', 14.655, -16.231, 'Africa/Dakar'],
  ['Mbacké', 14.790, -15.908, 'Africa/Dakar'], ['Saint-Louis', 16.018, -16.490, 'Africa/Dakar'],
  ['Louga', 15.614, -16.228, 'Africa/Dakar'], ['Kaolack', 14.152, -16.073, 'Africa/Dakar'],
  ['Ziguinchor', 12.568, -16.273, 'Africa/Dakar'],
  ['Lille', 50.629, 3.057, 'Europe/Paris'], ['Paris', 48.857, 2.352, 'Europe/Paris'],
  ['Lyon', 45.764, 4.836, 'Europe/Paris'], ['Marseille', 43.296, 5.370, 'Europe/Paris'],
  ['Bordeaux', 44.838, -0.579, 'Europe/Paris'], ['Toulouse', 43.605, 1.444, 'Europe/Paris'],
  ['Bruxelles', 50.850, 4.352, 'Europe/Brussels'], ['Milan', 45.464, 9.190, 'Europe/Rome'],
  ['Madrid', 40.417, -3.704, 'Europe/Madrid'], ['Barcelone', 41.387, 2.170, 'Europe/Madrid'],
  ['New York', 40.713, -74.006, 'America/New_York']
];
const RAD = Math.PI / 180;
const MECQUE = [21.4225, 39.8262];

/** Les heures, en heures UTC, pour un jour et un lieu. angle : hauteur du soleil sous l'horizon pour Fajr et Icha. */
function heuresPriere(jour, lat, lon, angleFajr, angleIcha) {
  const j = Date.UTC(jour.getFullYear(), jour.getMonth(), jour.getDate(), 12) / 864e5 - 10957.5 - lon / 360;
  const soleil = t => {
    const g = (357.529 + .98560028 * t) * RAD, q = 280.459 + .98564736 * t;
    const l = (q + 1.915 * Math.sin(g) + .020 * Math.sin(2 * g)) * RAD, e = (23.439 - 3.6e-7 * t) * RAD;
    const ad = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)) / RAD / 15;
    return { dec: Math.asin(Math.sin(e) * Math.sin(l)), eq: ((q / 15 - ad) % 24 + 36) % 24 - 12 };
  };
  const midi = 12 - lon / 15 - soleil(j).eq;
  // Écart à midi (en heures) quand le soleil est à la hauteur h.
  const ecart = (h, f) => {
    const { dec } = soleil(j + f);
    const c = (Math.sin(h * RAD) - Math.sin(lat * RAD) * Math.sin(dec)) / (Math.cos(lat * RAD) * Math.cos(dec));
    return Math.abs(c) > 1 ? NaN : Math.acos(c) / RAD / 15;
  };
  const ombre = h => Math.atan(1 / (1 + Math.tan(Math.abs(lat * RAD - soleil(j + h).dec)))) / RAD;
  const lever = midi - ecart(-.833, -.25), coucher = midi + ecart(-.833, .25);
  // Été du nord : la nuit n'est jamais noire. On prend alors une part de la nuit.
  const nuit = 24 - (coucher - lever);
  const borne = (h, angle) => Math.min(isNaN(h) ? 99 : h, nuit * angle / 60);
  return {
    Fajr: lever - borne(lever - (midi - ecart(-angleFajr, -.3)), angleFajr),
    'Lever du soleil': lever,
    Dhouhr: midi + 1 / 60,
    Asr: midi + ecart(ombre(.15), .15),
    Maghrib: coucher,
    Icha: coucher + borne(midi + ecart(-angleIcha, .3) - coucher, angleIcha)
  };
}

const garde = {
  lire(cle, defaut) { try { return JSON.parse(localStorage.getItem(cle)) ?? defaut; } catch { return defaut; } },
  ecrire(cle, v) { try { localStorage.setItem(cle, JSON.stringify(v)); } catch {} }
};

function lieuPriere() {
  const l = garde.lire('priere-lieu', 'Touba');
  if (Array.isArray(l)) return ['Ma position', l[0], l[1], undefined];
  return VILLES.find(v => v[0] === l) || VILLES[0];
}

/** 12° est très utilisé en France, 18° et 17° presque partout ailleurs. */
function reglagePriere(lieu) {
  return garde.lire('priere-angle', null) || (lieu[3] === 'Europe/Paris' ? '12' : '18');
}

function qibla([, lat, lon]) {
  const d = (MECQUE[1] - lon) * RAD, a = lat * RAD, b = MECQUE[0] * RAD;
  return (Math.atan2(Math.sin(d), Math.cos(a) * Math.tan(b) - Math.sin(a) * Math.cos(d)) / RAD + 360) % 360;
}

let boussole = null;   // cap du téléphone, en degrés
function tournerQibla() {
  const f = document.querySelector('.qibla__cadran');
  if (f) f.style.transform = `rotate(${-(boussole || 0)}deg)`;
}
function lireBoussole(e) {
  const cap = e.webkitCompassHeading ?? (e.absolute && e.alpha !== null ? 360 - e.alpha : null);
  if (cap === null) return;
  if (boussole === null) document.querySelector('.qibla__etat')?.replaceChildren('Tiens le téléphone à plat : la flèche dorée montre La Mecque.');
  boussole = cap;
  tournerQibla();
}
async function allumerBoussole() {
  const dire = t => document.querySelector('.qibla__etat')?.replaceChildren(t);
  try {
    if (window.DeviceOrientationEvent?.requestPermission && await DeviceOrientationEvent.requestPermission() !== 'granted')
      return dire('La boussole est refusée. Sers-toi de la direction écrite.');
  } catch { return dire('La boussole ne marche pas ici. Sers-toi de la direction écrite.'); }
  addEventListener('deviceorientationabsolute', lireBoussole);
  addEventListener('deviceorientation', lireBoussole);
  setTimeout(() => { if (boussole === null) dire('Pas de boussole sur cet appareil. Sers-toi de la direction écrite.'); }, 2500);
}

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

/* ---------------- Une fiche : titres, textes, listes, numéros, sources ---------------- */

function fiche(f, retour, adresse) {
  return `
    <a class="bio__retour" href="#/${retour[0]}">← ${esc(retour[1])}</a>
    <div class="page-tete"><h1>${esc(f.titre)}</h1><p>${esc(f.sous)}</p></div>
    <article class="bio">
      ${f.parties.map(p => `<section>${p.titre ? `<h2>${esc(p.titre)}</h2>` : ''}
        ${(p.textes || []).map(t => `<p>${esc(t)}</p>`).join('')}
        ${p.liste ? `<ul>${p.liste.map(l => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}
        ${p.numeros ? `<div class="numeros">${p.numeros.map(([n, t]) => `<a href="tel:${esc(n.replace(/\s/g, ''))}"><b>${esc(n)}</b><span>${esc(t)}</span></a>`).join('')}</div>` : ''}</section>`).join('')}
      ${f.question ? `<details class="lecon__question"><summary>${esc(f.question[0])}</summary><p>${esc(f.question[1])}</p></details>` : ''}
      <footer>${f.note ? `<p>${esc(f.note)}</p>` : ''}
        ${f.sources ? `<p>Sources : ${f.sources.map(([n, u]) => `<a href="${esc(u)}" ${u.startsWith('#') ? '' : 'target="_blank" rel="noopener"'}>${esc(n)}</a>`).join(' ; ')}.</p>` : ''}
        <p>${partage(f.titre + '. ' + f.sous, SITE() + '#/' + adresse)}</p></footer>
    </article>`;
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

  prieres() {
    const lieu = lieuPriere(), angle = reglagePriere(lieu), a = Number(angle);
    const fuseau = lieu[3] ? { timeZone: lieu[3] } : {};
    const maintenant = Date.now();
    // La date du lieu choisi, pas celle du téléphone.
    const [m, j, an] = new Intl.DateTimeFormat('en-US', { ...fuseau, year: 'numeric', month: 'numeric', day: 'numeric' }).format(maintenant).split('/').map(Number);
    const jour = new Date(an, m - 1, j);
    const enDate = h => new Date(Math.round((Date.UTC(an, m - 1, j) + h * 36e5) / 6e4) * 6e4);
    const dire = d => new Intl.DateTimeFormat('fr-FR', { ...fuseau, hour: '2-digit', minute: '2-digit' }).format(d);
    const lignes = Object.entries(heuresPriere(jour, lieu[1], lieu[2], a, a === 18 ? 17 : a)).map(([n, h]) => [n, enDate(h)]);
    const suivante = lignes.find(([n, d]) => n !== 'Lever du soleil' && d > maintenant);
    const q = qibla(lieu);
    const cote = ['le nord', 'le nord-est', 'l\'est', 'le sud-est', 'le sud', 'le sud-ouest', 'l\'ouest', 'le nord-ouest'][Math.round(q / 45) % 8];
    return `
    <a class="bio__retour" href="#/accueil">← Accueil</a>
    <div class="page-tete"><h1>Heures de prière</h1><p>${esc(lieu[0])}, ${esc(new Intl.DateTimeFormat('fr-FR', { ...fuseau, weekday: 'long', day: 'numeric', month: 'long' }).format(maintenant))}</p></div>
    <div class="prieres">
      <div>
        <dl class="prieres__liste">${lignes.map(([n, d]) => `<div class="${suivante && suivante[0] === n ? 'suivante' : ''} ${n === 'Lever du soleil' ? 'lever' : ''}"><dt>${n}</dt><dd>${dire(d)}</dd></div>`).join('')}</dl>
        <div class="prieres__choix">
          <label>Ville<select id="priere-ville">${lieu[0] === 'Ma position' ? '<option selected>Ma position</option>' : ''}${VILLES.map(v => `<option ${v[0] === lieu[0] ? 'selected' : ''}>${esc(v[0])}</option>`).join('')}</select></label>
          <label>Calcul de Fajr et Icha<select id="priere-angle">${[['18', '18° et 17° (le plus courant)'], ['15', '15°'], ['12', '12° (fréquent en France)']].map(([v, t]) => `<option value="${v}" ${v === angle ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
          <button class="btn btn--ligne" type="button" id="priere-position">Utiliser ma position</button>
        </div>
      </div>
      <section class="qibla">
        <h2>Direction de La Mecque</h2>
        <div class="qibla__cadran" aria-hidden="true"><span>N</span><span>E</span><span>S</span><span>O</span>
          <svg viewBox="0 0 200 200" style="transform:rotate(${q.toFixed(1)}deg)"><path d="M100 26l15 34h-9.5v62h-11V60H85z"/><circle cx="100" cy="100" r="7"/></svg></div>
        <p class="qibla__etat">Vers ${cote}, à ${Math.round(q)}° du nord.</p>
        <button class="btn btn--ligne" type="button" id="qibla-boussole">Utiliser la boussole</button>
      </section>
    </div>
    <p class="khassaide__source">Heures calculées, à quelques minutes près. Pour prier, suis d'abord ta mosquée. Ta position reste dans ton téléphone.</p>`;
  },

  zikr() {
    const z = zikr(), c = ZIKRS[z.choix];
    return `
    <a class="bio__retour" href="#/accueil">← Accueil</a>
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

  magal() {
    return MAGAL ? fiche(MAGAL, ['accueil', 'Accueil'], 'magal') : messageVide('Cette page arrive bientôt, incha Allah.');
  },

  apprendre() {
    if (!LECONS) return messageVide('Les leçons arrivent bientôt, incha Allah.');
    const n = LECONS.lecons.findIndex(l => l.id === sousPage());
    if (n < 0) return `
      <a class="bio__retour" href="#/accueil">← Accueil</a>
      <div class="page-tete"><h1>Apprendre</h1><p>${esc(LECONS.sous)}</p></div>
      <ol class="lecons">${LECONS.lecons.map(l => `<li><a class="vie" href="#/apprendre/${esc(l.id)}"><span><strong>${esc(l.titre)}</strong><small>${esc(l.sous)}</small></span></a></li>`).join('')}</ol>`;
    const suite = LECONS.lecons[n + 1];
    return fiche({ ...LECONS.lecons[n], sources: LECONS.sources }, ['apprendre', 'Toutes les leçons'], 'apprendre/' + LECONS.lecons[n].id)
      + (suite ? `<section class="section"><div class="section__tete"><h2>Leçon suivante</h2></div><div class="vies"><a class="vie" href="#/apprendre/${esc(suite.id)}"><span><strong>${esc(suite.titre)}</strong><small>${esc(suite.sous)}</small></span></a></div></section>` : '');
  },

  galerie() {
    if (!GALERIE?.photos.length) return messageVide('Les photos arrivent bientôt, incha Allah.');
    return `
    <a class="bio__retour" href="#/accueil">← Accueil</a>
    <div class="page-tete"><h1>${esc(GALERIE.titre)}</h1><p>${esc(GALERIE.sous)}</p></div>
    <div class="galerie">${GALERIE.photos.map(p => `<figure><img src="${esc(p.image)}" alt="${esc(p.titre)}" loading="lazy"><figcaption>${esc(p.titre)}</figcaption></figure>`).join('')}</div>`;
  }
};

/** Les entrées de l'accueil. */
function accueilOutils() {
  const lien = (h, t, s) => `<a class="vie" href="#/${h}"><span><strong>${esc(t)}</strong><small>${esc(s)}</small></span></a>`;
  return `<section class="section">
      <div class="section__tete"><h2>Chaque jour</h2></div>
      <div class="vies">${lien('prieres', 'Heures de prière', 'Et la direction de La Mecque')}${lien('zikr', 'Zikr', 'Compter du bout du doigt')}</div>
    </section>
    ${MAGAL || LECONS || GALERIE?.photos.length ? `<section class="section">
      <div class="section__tete"><h2>Découvrir</h2></div>
      <div class="vies">${MAGAL ? lien('magal', 'Préparer le Grand Magal', 'Le voyage, les lieux, les numéros utiles') : ''}${LECONS ? lien('apprendre', 'Apprendre', 'Des leçons courtes, pour petits et grands') : ''}${GALERIE?.photos.length ? lien('galerie', GALERIE.titre, GALERIE.sous) : ''}</div>
    </section>` : ''}`;
}

/** Après chaque affichage de page. */
function apresAffichage(route) {
  if (route === 'lire') preparerLivre();
  if (route === 'zikr') majZikr(zikr());
  if (route === 'prieres') tournerQibla();
  else if (boussole !== null) {
    removeEventListener('deviceorientationabsolute', lireBoussole);
    removeEventListener('deviceorientation', lireBoussole);
    boussole = null;
  }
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
  if (sur('#qibla-boussole')) return allumerBoussole();
  if (sur('#priere-position')) {
    if (!navigator.geolocation) return messageBref('La position n\'est pas disponible ici. Choisis une ville.');
    messageBref('Recherche de ta position…', 8000);
    navigator.geolocation.getCurrentPosition(
      p => { garde.ecrire('priere-lieu', [p.coords.latitude, p.coords.longitude]); messageBref('Position trouvée'); redessiner(); },
      () => messageBref('Position refusée ou introuvable. Choisis une ville.', 3500), { timeout: 12000, maximumAge: 6e5 });
  }
});
document.addEventListener('change', e => {
  if (e.target.id === 'priere-ville' && e.target.value !== 'Ma position') garde.ecrire('priere-lieu', e.target.value);
  else if (e.target.id === 'priere-angle') garde.ecrire('priere-angle', e.target.value);
  else return;
  redessiner();
});
