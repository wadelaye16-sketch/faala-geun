/* ============================================================
   Touba Média — logique de l'application
   Tout le contenu vient de data/contenu.json
   ============================================================ */

'use strict';

const ROUTES = ['accueil', 'videos', 'musiques', 'boutique', 'evenements', 'actualites', 'direct', 'parole', 'biographie', 'lire', 'dahira', 'zikr', 'galerie'];
const MOIS = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sep', 'Oct', 'Nov', 'Déc'];
const MOIS_LONG = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin',
                   'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

const app = document.getElementById('app');

/** Données chargées depuis data/contenu.json */
let DATA = { site: {}, textes: {}, videos: [], audios: [], boutique: [], evenements: [], actualites: [], direct: {} };

/** Filtre de catégorie actif, par page */
const filtreActif = { videos: 'Tout', musiques: 'Tout', boutique: 'Tout' };

/** Terme de recherche courant */
let recherche = '';

/** Texte sans accents ni majuscules, pour reconnaître un titre. */
const nu = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/* Hors ligne : morceaux gardés sur l'appareil.
   CACHE_MEDIAS doit rester identique à celui du service worker (sw.js). */
const CACHE_MEDIAS = 'faala-medias-v1';

/* ------------------------------------------------------------
   Utilitaires
   ------------------------------------------------------------ */

/** Échappe le HTML pour éviter toute injection depuis le fichier de contenu. */
function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Convertit "2026-08-14" en objet Date locale (évite le décalage UTC). */
function versDate(iso) {
  if (!iso) return null;
  const [a, m, j] = String(iso).split('-').map(Number);
  if (!a || !m || !j) return null;
  return new Date(a, m - 1, j);
}

function dateLongue(iso) {
  const d = versDate(iso);
  return d ? `${d.getDate()} ${MOIS_LONG[d.getMonth()]} ${d.getFullYear()}` : '';
}

function mmss(sec) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** Trie du plus récent au plus ancien. */
function parDateDesc(a, b) {
  return String(b.date || '').localeCompare(String(a.date || ''));
}

/** Les vidéos mises en avant d'abord, puis les plus récentes. */
function parOrdreVideo(a, b) {
  return !!b.premier - !!a.premier || parDateDesc(a, b);
}

/** Vrai si l'élément correspond au terme de recherche. */
function correspond(item, terme) {
  if (!terme) return true;
  const t = terme.toLowerCase();
  return ['titre', 'description', 'resume', 'contenu', 'categorie', 'artiste', 'lieu', 'auteur']
    .some(k => String(item[k] || '').toLowerCase().includes(t));
}

/* Titre et sous-titre d'une page.
   Tant que rien n'a été écrit, on propose un texte par défaut. Dès que
   la rubrique « Textes des pages » a été enregistrée une fois, c'est
   toi qui décides — y compris de laisser un sous-titre vide. */
function texteDe(page, titreDefaut, sousDefaut) {
  const t = DATA.textes || {};
  const lire = (cle, defaut) => (t[cle] !== undefined ? t[cle] : defaut);
  return {
    titre: lire(page + 'Titre', titreDefaut) || titreDefaut,
    sous: lire(page + 'Sous', sousDefaut)
  };
}

/** Bloc de tête d'une page, avec titre et sous-titre modifiables. */
function enTete(page, titreDefaut, sousDefaut) {
  const { titre, sous } = texteDe(page, titreDefaut, sousDefaut);
  return `<div class="page-tete">
    <h1>${esc(titre)}</h1>
    ${sous ? `<p>${esc(sous)}</p>` : ''}
  </div>`;
}

/** Liste des catégories présentes dans une collection. */
function categories(liste) {
  return ['Tout', ...new Set(liste.map(x => x.categorie).filter(Boolean))];
}

/** URL d'intégration YouTube si le lien en est un, sinon null. */
function youtube(url) {
  const m = String(url || '').match(
    /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})/);
  return m ? `https://www.youtube-nocookie.com/embed/${m[1]}?autoplay=1&rel=0` : null;
}

/* ------------------------------------------------------------
   Chargement des données
   ------------------------------------------------------------ */

/* Le contenu est fourni par data/contenu.js, chargé juste avant ce fichier.
   Ce choix (plutôt qu'un fetch de JSON) permet d'ouvrir l'application
   par simple double-clic, sans serveur. */
function chargerDonnees() {
  const brut = window.CONTENU;

  if (!brut || typeof brut !== 'object') {
    app.innerHTML = `<div class="vide">
      <h2>Contenu introuvable</h2>
      <p>Le fichier <code>data/contenu.js</code> n'a pas pu être lu.</p>
      <p class="meta">Vérifie qu'il commence bien par <code>window.CONTENU = {</code>
      et qu'il se termine par <code>};</code></p>
      <p class="meta">Une virgule en trop ou un guillemet manquant suffit à tout bloquer :
      ouvre le fichier et compare avec les exemples du GUIDE.</p>
    </div>`;
    return false;
  }

  DATA = {
    site: brut.site || {},
    textes: brut.textes || {},
    videos: brut.videos || [],
    audios: brut.audios || [],
    boutique: brut.boutique || [],
    evenements: brut.evenements || [],
    actualites: brut.actualites || [],
    direct: brut.direct || {}
  };
  completerAgenda();
  ajouterActusPresse(lireGardees('actus-presse'));
  ajouterVideosChaines(lireGardees('videos-chaines'));
  appliquerTextesSite();
  return true;
}

/* ------------------------------------------------------------
   Agenda automatique
   Ces fêtes ont une date fixe dans le calendrier musulman : l'appli calcule
   la prochaine, à un ou deux jours près (la lune décide). Une date saisie
   dans l'espace de gestion passe toujours avant le calcul.
   ------------------------------------------------------------ */

const FETES = [
  { cle: /ka[sz]o?u rajab/, nom: 'Magal de Kazu Rajab', jour: 27, mois: 7, lieu: 'Touba', personne: 'Serigne Fallou Mbacké',
    description: 'Commémoration de la naissance de Serigne Fallou Mbacké.' },
  { cle: /darou mouhty/, nom: 'Magal de Darou Mouhty', jour: 15, mois: 8, lieu: 'Darou Mouhty',
    description: 'Magal célébré le quinzième jour du mois lunaire de Chaabane.' },
  { cle: /grand magal/, nom: 'Grand Magal de Touba', jour: 18, mois: 2, lieu: 'Touba', personne: 'Cheikh Ahmadou Bamba',
    description: 'Le plus grand rassemblement mouride de l\'année, le 18 Safar.' },
  { cle: /gamou|mawlid/, nom: 'Gamou (Mawlid)', jour: 12, mois: 3,
    description: 'Célébration de la naissance du Prophète Mohammed (paix sur lui).' },
  { cle: /isra|miraj/, nom: 'Nuit de l\'Isra et du Miraj', jour: 26, mois: 7,
    description: 'Le voyage nocturne et l\'ascension du Prophète Mohammed (paix sur lui), dans la nuit du 26 au 27 Rajab.' },
  { cle: /ramadan/, nom: 'Début du Ramadan', jour: 1, mois: 9,
    description: 'Premier jour du mois de jeûne.' },
  { cle: /laylatou?l qadr|nuit du destin/, nom: 'Nuit de Laylatoul Qadr', jour: 26, mois: 9,
    description: 'La Nuit du Destin, souvent célébrée dans la nuit du 26 au 27 Ramadan.' },
  { cle: /korite|fitr/, nom: 'Korité (Aïd al-Fitr)', jour: 1, mois: 10,
    description: 'Fête de la fin du Ramadan, le premier jour du mois de Chawwal.' },
  { cle: /arafa/, nom: 'Jour de Arafat', jour: 9, mois: 12,
    description: 'Grand jour du pèlerinage à La Mecque, la veille de la Tabaski.' },
  { cle: /tabaski|adha/, nom: 'Tabaski (Aïd al-Adha)', jour: 10, mois: 12,
    description: 'Fête du sacrifice, le dixième jour du mois de Dhoul Hijja.' },
  { cle: /nouvel an musulman/, nom: 'Nouvel an musulman', jour: 1, mois: 1,
    description: 'Premier jour de Mouharram, le premier mois de l\'année musulmane.' },
  { cle: /tamkharit|achoura/, nom: 'Tamkharit (Achoura)', jour: 10, mois: 1,
    description: 'Le dixième jour du mois de Mouharram.' }
];

const JOUR_MS = 864e5;
const SEMAINE = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

/** La page du dahira (data/dahira.json). Tant que son nom est vide, elle reste cachée. */
let DAHIRA = null;

/** Les dates de toutes les fêtes, de l'an passé aux 13 mois à venir : « jour/mois » → [« 2027-01-05 »…]. */
function datesLunaires(calendrier) {
  const dates = {};
  const voulues = new Set(FETES.map(f => `${f.jour}/${f.mois}`));
  const midi = Math.floor(Date.now() / JOUR_MS) * JOUR_MS + JOUR_MS / 2;
  for (let n = -370; n <= 400; n++) {
    const d = new Date(midi + n * JOUR_MS);
    const p = Object.fromEntries(calendrier.formatToParts(d).map(x => [x.type, x.value]));
    const cle = `${+p.day}/${+p.month}`;
    if (voulues.has(cle)) (dates[cle] ||= []).push(d.toISOString().slice(0, 10));
  }
  return dates;
}

function completerAgenda() {
  let calendrier;
  try {
    calendrier = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', { day: 'numeric', month: 'numeric', timeZone: 'UTC' });
    if (calendrier.resolvedOptions().calendar !== 'islamic-umalqura') return;
  } catch { return; }          // vieux téléphone : l'agenda reste tel qu'il est saisi

  const aujourdhui = new Date().toISOString().slice(0, 10);
  const liste = DATA.evenements.map(e => ({ ...e }));   // on ne touche jamais au contenu saisi

  const lunaires = datesLunaires(calendrier);
  for (const fete of FETES) {
    const dates = lunaires[`${fete.jour}/${fete.mois}`] || [];
    const saisis = liste.filter(e => fete.cle.test(nu(e.titre)));

    // Annoncé sans date (« date à confirmer ») : on y met la date calculée de cette année-là.
    for (const e of saisis.filter(e => !e.date)) {
      const annee = /\b20\d\d\b/.exec(e.titre)?.[0];
      const d = dates.find(x => annee ? x.startsWith(annee) : x >= aujourdhui);
      if (d) { e.date = d; e.estime = true; e.heure = ''; }
    }

    // Rien de saisi pour la prochaine fois : on l'ajoute.
    const suivante = dates.find(x => x >= aujourdhui);
    if (suivante && !saisis.some(e => e.date && Math.abs(versDate(e.date) - versDate(suivante)) < 40 * JOUR_MS)) {
      const { cle, nom, jour, mois, ...reste } = fete;
      liste.push({ ...reste, titre: `${nom} ${suivante.slice(0, 4)}`, date: suivante, estime: true });
    }
  }
  DATA.evenements = liste;
  noterVeilles();
}

/* La veille d'un événement, le message de 20 h le rappelle. C'est le service
   worker qui l'affiche, même application fermée : on lui laisse la liste. */
async function noterVeilles() {
  if (!('caches' in window)) return;
  const jour = d => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  const debut = jour(new Date());
  const liste = DATA.evenements.filter(e => e.date && e.date >= debut)
    .map(e => ({ date: String(e.date).slice(0, 10), titre: e.titre, lieu: e.lieu || '', heure: e.heure || '', estime: !!e.estime, page: 'evenements' }));

  // Les rencontres du dahira reviennent chaque semaine : les six mois à venir.
  if (DAHIRA?.nom) for (const r of DAHIRA.rencontres || []) {
    const n = SEMAINE.indexOf(nu(r.jour));
    if (n < 0) continue;
    for (let k = 0; k < 183; k++) {
      const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + k);
      if (d.getDay() === n) liste.push({ date: jour(d), titre: r.nom || `Rencontre : ${DAHIRA.nom}`, lieu: r.lieu || DAHIRA.lieu || '', heure: r.heure || '', page: 'dahira' });
    }
  }
  try { await (await caches.open(CACHE_MEDIAS)).put('veilles.json', new Response(JSON.stringify(liste))); } catch {}
}

/* ------------------------------------------------------------
   Actualités automatiques : titres de la presse, avec le lien vers
   l'article. Les actualités écrites dans l'espace de gestion restent.
   ------------------------------------------------------------ */

function lireGardees(cle) {
  try { return JSON.parse(localStorage.getItem(cle)) || []; } catch { return []; }
}

function ajouterActusPresse(liste) {
  const valables = (Array.isArray(liste) ? liste : [])
    .filter(a => a && typeof a.titre === 'string' && /^https:\/\//.test(a.lien) && versDate(a.date));
  DATA.actualites = [...DATA.actualites.filter(a => !a.lien), ...valables];
}

/** Vidéos des chaînes suivies. Elles restent sur YouTube et sont lues par son lecteur. */
function ajouterVideosChaines(liste) {
  const valables = (Array.isArray(liste) ? liste : [])
    .filter(v => v && /^[\w-]{11}$/.test(v.id) && typeof v.titre === 'string' && versDate(v.date))
    .map(v => ({
      titre: v.titre, date: v.date, categorie: v.chaine, automatique: true, premier: v.premier === true,
      fichier: 'https://www.youtube.com/watch?v=' + v.id,
      affiche: `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`
    }));
  DATA.videos = [...DATA.videos.filter(v => !v.automatique), ...valables];
}

/** Va chercher les nouveautés du service : actualités et vidéos. */
async function chercherNouveautes() {
  if (!SERVICE_NOTIFS) return;
  const nouveau = async (chemin, cle, ajouter) => {
    try {
      const r = await fetch(SERVICE_NOTIFS + chemin, { signal: AbortSignal.timeout?.(12000) });
      if (!r.ok) return null;
      const texte = await r.text();
      if (texte === localStorage.getItem(cle)) return null;
      const liste = JSON.parse(texte);
      localStorage.setItem(cle, texte);
      return () => ajouter(liste);
    } catch { return null; }     // hors ligne : ce qui était gardé reste affiché
  };
  const ajouts = (await Promise.all([
    nouveau('/actus', 'actus-presse', ajouterActusPresse),
    nouveau('/videos', 'videos-chaines', ajouterVideosChaines)
  ])).filter(Boolean);

  // On ne change rien sous les doigts de quelqu'un qui a déjà commencé à lire :
  // les nouveautés sont gardées et paraîtront à la prochaine ouverture.
  if (!ajouts.length || recherche || window.scrollY > 40 || !modal.hidden) return;
  ajouts.forEach(ajouter => ajouter());
  if (['accueil', 'actualites', 'videos'].includes(routeCourante())) afficher();
}

/* ---------------- Directs YouTube des chaînes suivies ----------------
   Demandés à l'ouverture, puis toutes les deux minutes tant que l'appli est à l'écran.
   Jamais gardés sur le téléphone : un direct fini ne doit pas rester annoncé. */
let directs = [];
let directsVus = 0;           // dernière réponse reçue

const carteDirect = (d, i) => `
  <article class="carte carte--direct">
    <button class="carte__vignette" data-direct="${i}" aria-label="Regarder le direct : ${esc(d.titre)}">
      <img src="https://i.ytimg.com/vi/${d.id}/hqdefault.jpg" alt="">
      <span class="badge-direct">En direct</span>
      <span class="lecture"><svg viewBox="0 0 24 24"><path d="M6 4l14 8-14 8z"/></svg></span>
    </button>
    <div class="carte__corps">
      <h3>${esc(d.titre)}</h3>
      <div class="carte__pied"><span class="etiquette">${esc(d.chaine)}</span></div>
    </div>
  </article>`;

/* Le direct de khassaïdes qui tourne jour et nuit : une ligne discrète, toujours au même endroit. */
const ligneNonStop = () => directs.map((d, i) => d.continu ? `
  <button class="vie vie--direct" type="button" data-direct="${i}">
    <img src="https://i.ytimg.com/vi/${d.id}/mqdefault.jpg" alt="">
    <span><strong>Khassaïdes non stop</strong><small><b>En direct</b> · ${esc(d.chaine)}</small></span>
    <span class="vie__lire"><svg viewBox="0 0 24 24"><path d="M6 4l14 8-14 8z"/></svg></span>
  </button>` : '').join('');

const blocDirects = () => {
  const cartes = directs.map((d, i) => d.continu ? '' : carteDirect(d, i)).join('');
  return (cartes ? `<section class="section">
    <div class="section__tete"><h2>En direct maintenant</h2></div>
    <div class="grille">${cartes}</div>
  </section>` : '') + ligneNonStop();
};

async function chercherDirects() {
  if (!SERVICE_NOTIFS || document.hidden || Date.now() - directsVus < 45e3) return;
  directsVus = Date.now();
  let liste;
  try {
    const rep = await fetch(SERVICE_NOTIFS + '/directs', { signal: AbortSignal.timeout?.(25000) });
    if (!rep.ok) return;
    liste = await rep.json();
  } catch { liste = []; }      // sans réseau, rien n'est en direct
  liste = (Array.isArray(liste) ? liste : [])
    .filter(d => d && /^[\w-]{11}$/.test(d.id) && typeof d.titre === 'string' && typeof d.chaine === 'string');
  if (JSON.stringify(liste) === JSON.stringify(directs)) return;
  directs = liste;
  document.documentElement.classList.toggle('a-un-direct', directs.some(d => !d.continu));
  // Sur l'accueil, rien ne bouge sous les doigts de quelqu'un qui lit plus bas.
  const zone = document.getElementById('directs');
  if (zone && (routeCourante() === 'direct' || window.scrollY <= 40)) {
    zone.innerHTML = { page: pageDirects, musiques: ligneNonStop }[zone.dataset.page]?.() ?? blocDirects();
  }
}

const pageDirects = () => (directs.some(d => !d.continu) || youtube(DATA.direct?.lien) ? '' : messageVide('Pas de direct de Serigne Ahmadou Mbacké ni de Jazboul Mouride pour le moment. Dès qu’un direct commence, il apparaît ici et sur l’accueil.')) + blocDirects();

/** Remplit les éléments marqués data-bind="site.xxx". */
function appliquerTextesSite() {
  document.querySelectorAll('[data-bind]').forEach(el => {
    const cle = el.dataset.bind.split('.')[1];
    if (DATA.site[cle]) el.textContent = DATA.site[cle];
  });
  if (DATA.site.nom) document.title = `${DATA.site.nom} — Communauté Mouride`;
}

/* ------------------------------------------------------------
   Fragments réutilisables
   ------------------------------------------------------------ */

function carteVideo(v, i) {
  const affiche = v.affiche
    ? `<img src="${esc(v.affiche)}" alt="" loading="lazy">`
    : '';
  return `
  <article class="carte">
    <button class="carte__vignette" data-video="${i}" aria-label="Lire : ${esc(v.titre)}">
      ${affiche}
      <span class="lecture"><svg viewBox="0 0 24 24"><path d="M6 4l14 8-14 8z"/></svg></span>
      ${v.duree ? `<span class="badge-duree">${esc(v.duree)}</span>` : ''}
    </button>
    <div class="carte__corps">
      <h3>${esc(v.titre)}</h3>
      ${v.description ? `<p>${esc(v.description)}</p>` : ''}
      <div class="carte__pied">
        ${v.categorie ? `<span class="etiquette">${esc(v.categorie)}</span>` : ''}
        ${v.date ? `<span class="meta">${esc(dateLongue(v.date))}</span>` : ''}
      </div>
    </div>
  </article>`;
}

function lignePiste(a, i) {
  const enCours = lecteur.index === i && !audio.paused;
  const surYoutube = !!youtube(a.fichier);
  const cover = a.affiche
    ? `<img class="piste__cover" src="${esc(a.affiche)}" alt="" loading="lazy">`
    : `<span class="piste__cover"></span>`;
  return `
  <div class="piste-ligne">
  <button class="piste ${lecteur.index === i ? 'joue' : ''}" data-piste="${i}">
    <span class="piste__num">${surYoutube ? '▶' : enCours ? EGALISEUR : LECTURE}</span>
    ${cover}
    <span class="piste__txt">
      <strong>${esc(a.titre)}</strong>
      <small>${esc(a.artiste || a.categorie || '')}</small>
    </span>
    ${a.duree ? `<span class="piste__duree">${esc(a.duree)}</span>` : ''}
  </button>
  </div>`;
}

function carteEvent(e) {
  const d = versDate(e.date);
  const aujourdhui = new Date(); aujourdhui.setHours(0, 0, 0, 0);
  const passe = d ? d < aujourdhui : false;
  const jours = d ? Math.round((d - aujourdhui) / 86400000) : null;

  let rebours = '';
  if (!passe && jours !== null) {
    rebours = e.estime ? `Dans environ ${Math.max(jours, 1)} jour${jours > 1 ? 's' : ''}`
      : jours === 0 ? "Aujourd'hui !" : jours === 1 ? 'Demain' : `Dans ${jours} jours`;
  }

  const photo = e.photo
    ? `<img class="event__photo" src="${esc(e.photo)}" alt="${esc(e.personne || e.titre)}" loading="lazy">`
    : '';
  const personne = e.personne
    ? `<p class="event__personne">Personne concernée : ${esc(e.personne)}</p>` : '';
  const contexte = e.contexte
    ? `<details class="event__contexte"><summary>Contexte historique</summary>${
        e.contexte.split(/\n\s*\n/).filter(p => p.trim()).map(p => `<p>${esc(p.trim())}</p>`).join('')}</details>`
    : '';

  return `
  <article class="event ${passe ? 'passe' : ''}">
    ${d
      ? `<div class="event__date">
          <span class="j">${d.getDate()}</span>
          <span class="m">${MOIS[d.getMonth()]} ${d.getFullYear()}</span>
          ${e.estime && !passe ? '<span class="event__estime">environ, date à confirmer</span>' : ''}
        </div>`
      : '<div class="event__date event__date--attente">Date à confirmer</div>'}
    <div class="event__corps">
      <h3>${esc(e.titre)}</h3>
      ${e.lieu ? `<span class="event__lieu">
        <svg viewBox="0 0 24 24"><path d="M12 21s7-6.3 7-11a7 7 0 1 0-14 0c0 4.7 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/></svg>
        ${esc(e.lieu)}${e.heure ? ` · ${esc(e.heure)}` : ''}</span>` : ''}
      ${e.description ? `<p>${esc(e.description)}</p>` : ''}
      ${photo}
      ${personne}
      ${contexte}
      ${rebours ? `<span class="compte-rebours">${esc(rebours)}</span>` : ''}
    </div>
  </article>`;
}

function carteActu(n, i) {
  return `
  <article class="actu" data-actu="${i}">
    ${n.image ? `<img src="${esc(n.image)}" alt="" loading="lazy">` : ''}
    <div class="actu__corps">
      <h3>${esc(n.titre)}</h3>
      <div class="actu__meta">${esc(dateLongue(n.date))}${n.auteur || n.source ? ` · ${esc(n.auteur || n.source)}` : ''}</div>
      ${n.resume ? `<p>${esc(n.resume)}</p>` : ''}
      ${n.contenu ? `<p class="actu__long">${esc(n.contenu)}</p>
        <button class="actu__plus">Lire la suite ▾</button>` : ''}
      ${n.lien ? `<a class="actu__lien" href="${esc(n.lien)}" target="_blank" rel="noopener">Lire l'article sur ${esc(n.source || 'le site')} ↗</a>` : ''}
    </div>
  </article>`;
}

/** Prix formaté à la sénégalaise : 12 500 FCFA */
function prixLisible(v) {
  const n = Number(String(v).replace(/[^0-9]/g, ''));
  if (!n) return String(v || '');
  return n.toLocaleString('fr-FR').replace(/ | /g, ' ') + ' FCFA';
}

/* Taux de conversion franc CFA → euro.
   Il est FIXE par traité depuis 1999 : 1 € = 655,957 FCFA.
   Il ne bouge pas, la conversion se fait donc sans service extérieur. */
const FCFA_PAR_EURO = 655.957;

/** Montant en chiffres, ou 0 si la valeur n'en contient aucun. */
function montant(v) {
  return Number(String(v).replace(/[^0-9]/g, '')) || 0;
}

function euroLisible(e) {
  return (e >= 10 ? Math.round(e).toLocaleString('fr-FR')
                  : e.toFixed(2).replace('.', ',')) + ' €';
}

/** Équivalent en euros d'un montant en FCFA : « ≈ 19 € ». */
function prixEnEuros(v) {
  const n = montant(v);
  return n ? '≈ ' + euroLisible(n / FCFA_PAR_EURO) : '';
}

/* Comment afficher le prix d'un article.
   La devise choisie dit dans quelle monnaie le prix a été saisi,
   et ce qui doit apparaître à l'écran. */
function affichagePrix(a) {
  const n = montant(a.prix);
  if (!n) return null;
  const devise = a.devise || 'FCFA + euro';

  if (devise === 'euro') {
    return { principal: euroLisible(n), secondaire: '' };
  }
  if (devise === 'FCFA') {
    return { principal: prixLisible(n), secondaire: '' };
  }
  return { principal: prixLisible(n), secondaire: prixEnEuros(n) };
}

/* Lien de commande WhatsApp, pré-rempli avec le nom de l'article.
   Chaque article peut porter son propre numéro — utile quand plusieurs
   personnes de la dahira vendent. À défaut, on prend le numéro général. */
function lienCommande(article) {
  const num = String(article.whatsapp || DATA.site.whatsapp || '').replace(/[^0-9]/g, '');
  if (!num) return null;
  const p = affichagePrix(article);
  const prix = p ? ` (${p.principal}${p.secondaire ? ' — ' + p.secondaire : ''})` : '';
  const texte = `Asalaa maalekum. Je souhaite commander : ${article.titre}${prix}.`;
  return `https://wa.me/${num}?text=${encodeURIComponent(texte)}`;
}

function carteArticle(a, i) {
  const lien = lienCommande(a);
  const prix = affichagePrix(a);
  const epuise = String(a.disponible).toLowerCase() === 'non';

  return `
  <article class="carte article ${epuise ? 'article--epuise' : ''}">
    ${a.image
      ? `<img class="article__photo" src="${esc(a.image)}" alt="" loading="lazy">`
      : `<div class="article__photo article__photo--vide"></div>`}
    <div class="carte__corps">
      <h3>${esc(a.titre)}</h3>
      ${a.description ? `<p>${esc(a.description)}</p>` : ''}
      <div class="article__pied">
        ${prix ? `<span class="article__prix">${esc(prix.principal)}
            ${prix.secondaire ? `<small class="article__euros">${esc(prix.secondaire)}</small>` : ''}</span>` : ''}
        ${epuise
          ? `<span class="article__epuise">Épuisé</span>`
          : lien
            ? `<a class="btn btn--gold article__commander" href="${esc(lien)}"
                  target="_blank" rel="noopener">Commander</a>`
            : ''}
      </div>
      ${a.categorie || a.vendeur ? `<div class="carte__pied">
        ${a.categorie ? `<span class="etiquette">${esc(a.categorie)}</span>` : ''}
        ${a.vendeur ? `<span class="meta">Vendu par ${esc(a.vendeur)}</span>` : ''}
      </div>` : ''}
    </div>
  </article>`;
}

function messageVide(texte) {
  return `<div class="vide">
    <svg viewBox="0 0 24 32" aria-hidden="true"><path d="M1 31V13C1 6 9 5 12 1c3 4 11 5 11 12v18z"/><path d="M6 31V17c0-4 4-5 6-8 2 3 6 4 6 8v14"/></svg>
    <p>${texte}</p>
  </div>`;
}

function barreFiltres(page, liste) {
  // Musiques : pas de « Tout », seulement les genres.
  const cats = categories(liste).slice(page === 'musiques' ? 1 : 0);
  if (cats.length <= (page === 'musiques' ? 1 : 2)) return '';
  return `<div class="filtres">${cats.map(c =>
    `<button class="filtre ${filtreActif[page] === c ? 'actif' : ''}" data-filtre="${esc(c)}">${esc(c)}</button>`
  ).join('')}</div>`;
}

/* Trois barres animées, à la place du bouton lecture du morceau en cours. */
const EGALISEUR = '<span class="egal" aria-hidden="true"><i></i><i></i><i></i></span>';

const LECTURE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3.5l14 8.5-14 8.5z"/></svg>';

/** La vie de Mame Cheikh Ibrahima Fall (data/biographie.json). */
let BIOGRAPHIE = null;

/** Les autres biographies (data/biographies.json) et les textes des khassaïdes (data/khassaides.json). */
let BIOGRAPHIES = {};
let KHASSAIDES = null;

/** Le texte écrit d'un morceau, quand on l'a. */
const texteEcrit = a => KHASSAIDES?.textes.find(t => t.cle && new RegExp(t.cle).test(nu(a.titre)));

/** Les biographies à lire, sauf celle qui est ouverte. */
function lignesBiographies(...sauf) {
  const toutes = [[null, BIOGRAPHIE], ...Object.entries(BIOGRAPHIES)].filter(([id, b]) => b && !sauf.includes(id));
  return toutes.map(([id, b]) => `<a class="vie" href="#/biographie${id ? '/' + id : ''}">
    ${b.image ? `<img src="${esc(b.image)}" alt="" loading="lazy">` : '<span class="vie__logo"></span>'}
    <span><strong>${esc(b.titre)}</strong><small>${esc(b.court || '')}</small></span></a>`).join('');
}

/** Compte à rebours : le Grand Magal en grand, puis les trois prochaines grandes dates. */
function comptesRebours() {
  const minuit = new Date(); minuit.setHours(0, 0, 0, 0);
  const dates = DATA.evenements
    .filter(e => FETES.some(f => f.cle.test(nu(e.titre))) || /magal/.test(nu(e.titre)))
    .map(e => ({ e, jours: e.date ? Math.round((versDate(e.date) - minuit) / JOUR_MS) : -1 }))
    .filter(x => x.jours >= 0)
    .sort((a, b) => a.jours - b.jours);
  if (!dates.length) return '';
  const grand = dates.find(x => /grand magal/.test(nu(x.e.titre))) || dates[0];
  const nom = e => esc(String(e.titre).replace(/\s*\b20\d\d\b/, ''));
  const quand = e => `${e.estime ? 'vers le ' : 'le '}${esc(dateLongue(e.date))}`;
  const nombre = ({ e, jours }) => jours === 0 ? (e.estime ? 'Ces jours-ci' : "Aujourd'hui") : `<b>${jours}</b> jour${jours > 1 ? 's' : ''}`;
  return `<section class="section decompte">
    <a class="decompte__grand" href="#/evenements"><h2>${nom(grand.e)}</h2><p class="decompte__n">${nombre(grand)}</p><p>${quand(grand.e)}</p></a>
    <ul>${dates.filter(x => x !== grand).slice(0, 3).map(x => `<li><span><strong>${nom(x.e)}</strong><small>${quand(x.e)}</small></span><span class="decompte__n">${nombre(x)}</span></li>`).join('')}</ul>
  </section>`;
}

/* Portrait d'accueil : la photo de couverture choisie dans l'espace de
   gestion, avec les cinq barres du logo qui dansent sur son bord. */
function portrait(site) {
  if (!site.couverture) return '';
  const barres = [[.55, .8], [.82, .6], [1, .95], [.82, .7], [.55, .52]]
    .map(([h, d]) => `<i style="--h:${h};--d:${d}s"></i>`).join('');
  const dedans = `<div class="portrait__cadre"><div class="portrait__photo"><img src="${esc(site.couverture)}" alt=""></div></div>
      <div class="voix">${barres}</div>`;
  // La biographie ne s'ouvre que depuis la photo de la personne dont elle parle.
  return BIOGRAPHIE && BIOGRAPHIE.photo === site.couverture
    ? `<a class="portrait" href="#/biographie" aria-label="Lire la biographie de ${esc(BIOGRAPHIE.titre)}">${dedans}<span class="portrait__mot" aria-hidden="true">Sa vie</span></a>`
    : `<div class="portrait" aria-hidden="true">${dedans}</div>`;
}

/** Découpe le titre en mots, pour qu'ils se lèvent l'un après l'autre.
    Ceux du nom du site s'allument d'or de temps en temps. */
function enMots(texte, nom) {
  const duNom = String(nom || '').toLowerCase().split(/\s+/);
  return String(texte).trim().split(/\s+/).map((m, n) =>
    `<span ${duNom.includes(m.toLowerCase()) ? 'class="nom" ' : ''}style="--n:${n}">${esc(m)}</span>`).join(' ')
    // Le nom reste entier : jamais coupé entre deux lignes.
    .replace(/<span class="nom".*<\/span>/, nomEntier => `<b class="hero__nom">${nomEntier}</b>`);
}

/** L'accueil ne s'anime en entier qu'une fois, à l'arrivée — pas à chaque retour. */
let accueilVu = false;

/* ------------------------------------------------------------
   Les pages
   ------------------------------------------------------------ */

const pages = {
  ...PAGES_OUTILS,      // assets/js/outils.js

  accueil() {
    const s = DATA.site;
    const enAvant = DATA.videos.filter(v => v.premier).sort(parDateDesc).slice(0, 4);
    const { jazboul, samFall } = contenuMameCheikh();
    const videos = DATA.videos.filter(v => !v.premier && !jazboul.includes(v)).sort(parDateDesc).slice(0, 4);
    const audios = DATA.audios.filter(a => !samFall.includes(a)).slice(0, 5);
    const aujourdhui = new Date(); aujourdhui.setHours(0, 0, 0, 0);
    const prochains = DATA.evenements
      .filter(e => { const d = versDate(e.date); return d && d >= aujourdhui; })
      .sort((a, b) => String(a.date).localeCompare(String(b.date)))
      .slice(0, 3);
    const actus = [...DATA.actualites].sort(parDateDesc).slice(0, 2);

    return `
    <div id="directs">${blocDirects()}</div>

    <section class="hero ${accueilVu ? '' : 'hero--ouvre'}">
      <h1>${enMots(s.titreAccueil || 'Bienvenue', s.nom)}</h1>
      ${portrait(s)}
      ${s.texteAccueil ? `<p>${esc(s.texteAccueil)}</p>` : ''}
      <div class="hero__actions">
        <a class="btn ${DATA.videos.length ? 'btn--gold' : 'btn--ligne'}" href="#/videos">Voir les vidéos</a>
        <a class="btn ${DATA.videos.length ? 'btn--ligne' : 'btn--gold'}" href="#/musiques">Écouter les khassaïdes</a>
        ${DATA.direct && DATA.direct.lien ? '<a class="btn btn--gold" href="#/direct">Voir le direct</a>' : ''}
        ${estInstallee() ? '' : '<button class="btn btn--ligne" id="btn-installer" type="button">Télécharger l\'application</button>'}
      </div>
    </section>

    ${accueilMameCheikh(jazboul, samFall)}

    ${invitationParole()}

    ${comptesRebours()}

    <div id="decouvrir">${accueilOutils()}</div>

    ${enAvant.length ? `<section class="section">
      <div class="section__tete"><h2>${esc(enAvant[0].categorie)}</h2><a href="#/videos">Tout voir →</a></div>
      <div class="grille">${enAvant.map((v) => carteVideo(v, DATA.videos.indexOf(v))).join('')}</div>
    </section>` : ''}

    ${videos.length ? `<section class="section">
      <div class="section__tete"><h2>Dernières vidéos</h2><a href="#/videos">Tout voir →</a></div>
      <div class="grille">${videos.map((v) => carteVideo(v, DATA.videos.indexOf(v))).join('')}</div>
    </section>` : ''}

    ${audios.length ? `<section class="section">
      <div class="section__tete"><h2>À écouter</h2><a href="#/musiques" data-voir-genre="${esc(audios[0].categorie || '')}">Tout voir →</a></div>
      <div class="rail">${audios.map((a) => lignePiste(a, DATA.audios.indexOf(a))).join('')}</div>
    </section>` : ''}

    ${prochains.length ? `<section class="section">
      <div class="section__tete"><h2>Prochains événements</h2><a href="#/evenements">Tout voir →</a></div>
      ${prochains.map(carteEvent).join('')}
    </section>` : ''}

    ${DAHIRA?.nom ? `<section class="section">
      <div class="section__tete"><h2>Notre dahira</h2></div>
      <a class="vie" href="#/dahira"><span class="vie__logo"></span><span><strong>${esc(DAHIRA.nom)}</strong><small>Lieu, rencontres et contact</small></span></a>
    </section>` : ''}

    ${lignesBiographies(null) ? `<section class="section">
      <div class="section__tete"><h2>Biographies</h2></div>
      <div class="vies">${lignesBiographies(null)}</div>
    </section>` : ''}

    ${actus.length ? `<section class="section">
      <div class="section__tete"><h2>Actualités</h2><a href="#/actualites">Tout voir →</a></div>
      <div class="actus">${actus.map((n) => carteActu(n, DATA.actualites.indexOf(n))).join('')}</div>
    </section>` : ''}

    ${!enAvant.length && !videos.length && !audios.length && !prochains.length && !actus.length
      ? messageVide("Aucun contenu pour le moment. Ajoute tes vidéos et musiques dans <code>data/contenu.json</code>.")
      : ''}`;
  },

  videos() {
    const cat = filtreActif.videos;
    const liste = DATA.videos
      .map((v, i) => ({ v, i }))
      .filter(({ v }) => (cat === 'Tout' || v.categorie === cat) && correspond(v, recherche))
      .sort((a, b) => parOrdreVideo(a.v, b.v));

    return `
    ${enTete('videos', 'Vidéos', 'Khassaïdes, conférences et moments forts de la communauté.')}
    <div id="directs">${blocDirects()}</div>
    ${barreFiltres('videos', [...DATA.videos].sort(parOrdreVideo))}
    ${liste.length
      ? `<div class="grille">${liste.map(({ v, i }) => carteVideo(v, i)).join('')}</div>`
      : messageVide(
          recherche ? `Aucune vidéo ne correspond à « ${esc(recherche)} ».`
          : DATA.videos.length ? 'Aucune vidéo dans cette catégorie.'
          : 'Les vidéos arrivent bientôt, incha Allah.')}`;
  },

  musiques() {
    const genres = categories(DATA.audios).slice(1);
    if (!genres.includes(filtreActif.musiques)) filtreActif.musiques = genres[0] || 'Tout';
    const cat = filtreActif.musiques;
    const liste = DATA.audios
      .map((a, i) => ({ a, i }))
      .filter(({ a }) => (cat === 'Tout' || a.categorie === cat) && correspond(a, recherche));

    return `
    ${enTete('musiques', 'Musiques & Khassaïdes', 'Chants religieux, récitations et enregistrements audio.')}
    <div id="directs" data-page="musiques">${ligneNonStop()}</div>
    ${barreFiltres('musiques', DATA.audios)}
    ${liste.length
      ? `<div class="liste-pistes">${liste.map(({ a, i }) => lignePiste(a, i)).join('')}</div>`
      : messageVide(
          recherche ? `Aucun audio ne correspond à « ${esc(recherche)} ».`
          : DATA.audios.length ? 'Aucun audio dans cette catégorie.'
          : 'Les khassaïdes arrivent bientôt, incha Allah.')}`;
  },

  boutique() {
    const cat = filtreActif.boutique || 'Tout';
    const liste = DATA.boutique
      .map((a, i) => ({ a, i }))
      .filter(({ a }) => (cat === 'Tout' || a.categorie === cat) && correspond(a, recherche));

    // On n'alerte que si des articles se retrouvent réellement sans contact.
    const orphelins = DATA.boutique.filter(a => !a.whatsapp && !DATA.site.whatsapp).length;

    return `
    ${enTete('boutique', 'Boutique', 'La commande se fait par WhatsApp.')}
    ${orphelins ? `<div class="avis">
      ${orphelins} article${orphelins > 1 ? 's n\'ont' : " n'a"} aucun numéro WhatsApp :
      le bouton « Commander » y reste caché. Renseigne un numéro général,
      ou un numéro propre à ces articles.
    </div>` : ''}
    ${barreFiltres('boutique', DATA.boutique)}
    ${liste.length
      ? `<div class="grille">${liste.map(({ a, i }) => carteArticle(a, i)).join('')}</div>`
      : messageVide(
          recherche ? `Aucun article ne correspond à « ${esc(recherche)} ».`
          : DATA.boutique.length ? 'Aucun article dans cette catégorie.'
          : 'La boutique ouvrira bientôt, incha Allah.')}`;
  },

  evenements() {
    const aujourdhui = new Date(); aujourdhui.setHours(0, 0, 0, 0);
    const tous = DATA.evenements.filter(e => correspond(e, recherche));
    // Sans date (à confirmer) : considéré à venir, classé après les dates connues.
    const avenir = tous.filter(e => { const d = versDate(e.date); return !d || d >= aujourdhui; })
                       .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));
    const passes = tous.filter(e => { const d = versDate(e.date); return d && d < aujourdhui; })
                       .sort(parDateDesc);

    return `
    ${enTete('evenements', 'Événements', 'Magal, gamous, ziars et rencontres de la communauté.')}
    ${avenir.length ? `<section class="section">
      <div class="section__tete"><h2>À venir</h2></div>
      ${avenir.map(carteEvent).join('')}
    </section>` : ''}
    ${passes.length ? `<section class="section">
      <div class="section__tete"><h2>Passés</h2></div>
      ${passes.map(carteEvent).join('')}
    </section>` : ''}
    ${!tous.length ? messageVide(recherche
        ? `Aucun événement ne correspond à « ${esc(recherche)} ».`
        : 'Le calendrier sera publié prochainement.') : ''}`;
  },

  direct() {
    const d = DATA.direct || {};
    const integration = youtube(d.lien);
    return `
    ${enTete('direct', d.titre || 'Direct', d.texte || 'Suis le direct de la communauté.')}
    ${integration
      ? `<div class="direct">
          <iframe src="${integration}" title="Direct" loading="lazy"
            allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture"
            allowfullscreen></iframe>
        </div>`
      : ''}
    <div id="directs" data-page="page">${pageDirects()}</div>`;
  },

  /* La parole du jour : c'est ici qu'arrive la personne qui touche la notification. */
  parole() {
    const p = paroleDuJour();
    return `
    ${enTete('parole', 'La parole du jour', 'Mame Cheikh Ibra Fall')}
    ${p ? `<img class="parole__affiche" src="${esc(p.image)}" width="1080" height="1350" alt="${esc(p.wo + ' — ' + p.fr)}">`
        : messageVide('La parole du jour arrive bientôt, incha Allah.')}
    <div class="parole__reglage">${boutonParole()}</div>`;
  },

  biographie() {
    const id = sousPage();
    const b = id ? BIOGRAPHIES[id] : BIOGRAPHIE;
    if (!b) return messageVide('La biographie arrive bientôt, incha Allah.');
    return `
    <a class="bio__retour" href="#/accueil">← Accueil</a>
    <div class="page-tete"><h1>${esc(b.titre)}</h1><p>${esc(b.sous)}</p></div>
    <article class="bio">
      ${b.image ? `<figure class="bio__photo"><img src="${esc(b.image)}" alt="${esc(b.titre)}" width="${(b.taille || [765])[0]}" height="${(b.taille || [0, 1071])[1]}"><figcaption>${esc(b.legende)}</figcaption></figure>` : ''}
      <dl class="bio__reperes">${b.reperes.map(([t, d]) => `<div><dt>${esc(t)}</dt><dd>${esc(d)}</dd></div>`).join('')}</dl>
      ${b.parties.map(p => `<section><h2>${esc(p.titre)}</h2>${p.dates ? `<p class="bio__dates">${esc(p.dates)}</p>` : ''}
        ${p.textes.map(t => `<p>${esc(t)}</p>`).join('')}
        ${p.liste ? `<ol>${p.liste.map(l => `<li>${esc(l)}</li>`).join('')}</ol>` : ''}</section>`).join('')}
      <footer><p>${esc(b.note)}</p>
        <p>Sources : ${b.sources.map(([n, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(n)}</a>`).join(' ; ')}.</p></footer>
    </article>
    ${lignesBiographies(id || null) ? `<section class="section"><div class="section__tete"><h2>Lire aussi</h2></div><div class="vies">${lignesBiographies(id || null)}</div></section>` : ''}`;
  },

  /* Le texte d'un khassaïde, à suivre pendant l'écoute : le lecteur reste en bas. */
  lire() {
    if (KHASSAIDES && !sousPage()) return `
      <a class="bio__retour" href="#/accueil">← Accueil</a>
      <div class="page-tete"><h1>Lire les khassaïdes</h1><p>${KHASSAIDES.textes.length} livres, dans leur écriture à la main.</p></div>
      <div><div class="livres livres--tous">${couvertures(KHASSAIDES.textes)}</div></div>`;
    const t = KHASSAIDES?.textes.find(x => x.id === sousPage());
    if (!t) return messageVide('Le texte arrive bientôt, incha Allah.');
    const pistes = DATA.audios.map((a, i) => ({ a, i })).filter(({ a }) => texteEcrit(a) === t);
    const choix = [t.livre && ['livre', 'Le livre'], t.traduction && ['traduction', 'Traduction'], t.lignes && ['texte', 'Texte simple']].filter(Boolean);
    // Sans réseau, le livre ne peut pas s'afficher : on montre le texte gardé dans l'appli.
    const vu = choix.some(([c]) => c === onglet) ? onglet : !navigator.onLine && t.lignes ? 'texte' : choix[0][0];
    // Deux lignes par vers, vingt vers par bloc : l'écran ne dessine que les blocs visibles.
    const blocs = [];
    for (let n = 0; vu === 'texte' && n < t.lignes.length; n += 40) blocs.push(t.lignes.slice(n, n + 40));
    return `
    <a class="bio__retour" href="#/lire">← Les khassaïdes</a>
    <div class="page-tete"><h1>${esc(t.titre)}</h1><p>${esc(t.note)}</p></div>
    ${pistes.length ? `<div class="liste-pistes">${pistes.map(({ a, i }) => lignePiste(a, i)).join('')}</div>` : ''}
    ${choix.length > 1 ? `<div class="filtres filtres--lire">${choix.map(([c, n]) => `<button class="filtre ${c === vu ? 'actif' : ''}" data-onglet="${c}">${n}</button>`).join('')}</div>` : ''}
    ${vu !== 'texte' ? livre(t[vu]) : `<article class="khassaide" lang="ar" dir="rtl">
      ${blocs.map(b => `<div class="khassaide__bloc" style="--l:${b.length}">${b.map((l, k) => `<p${k % 2 ? ' class="fin"' : ''}>${esc(l)}</p>`).join('')}</div>`).join('')}
    </article>
    <p class="khassaide__source">Texte arabe : <a href="${esc(KHASSAIDES.source[1])}" target="_blank" rel="noopener">${esc(KHASSAIDES.source[0])}</a>. ${esc(t.controle)}</p>`}`;
  },

  dahira() {
    const d = DAHIRA;
    if (!d?.nom) return messageVide('La page du dahira arrive bientôt, incha Allah.');
    const tel = String(d.whatsapp || '').replace(/\D/g, '');
    return `
    <div class="page-tete"><h1>${esc(d.nom)}</h1>${d.presentation ? `<p>${esc(d.presentation)}</p>` : ''}</div>
    <article class="bio">
      ${d.photo ? `<figure class="bio__photo"><img src="${esc(d.photo)}" alt="${esc(d.nom)}"></figure>` : ''}
      <dl class="bio__reperes">
        ${d.lieu ? `<div><dt>Lieu</dt><dd>${esc(d.lieu)}</dd></div>` : ''}
        ${(d.rencontres || []).map(r => `<div><dt>${esc(r.jour)}</dt><dd>${esc([r.nom || 'Rencontre', r.heure, r.lieu].filter(Boolean).join(' · '))}</dd></div>`).join('')}
        ${d.contact ? `<div><dt>Contact</dt><dd>${esc(d.contact)}</dd></div>` : ''}
      </dl>
      <p class="hero__actions dahira__actions">
        ${tel ? `<a class="btn btn--gold" href="https://wa.me/${tel}" target="_blank" rel="noopener">Écrire sur WhatsApp</a>` : ''}
        ${d.lieu ? `<a class="btn btn--ligne" href="https://www.google.com/maps/search/?api=1&amp;query=${encodeURIComponent(d.lieu)}" target="_blank" rel="noopener">Voir sur la carte</a>` : ''}
      </p>
    </article>`;
  },

  actualites() {
    const liste = DATA.actualites
      .map((n, i) => ({ n, i }))
      .filter(({ n }) => correspond(n, recherche))
      .sort((a, b) => parDateDesc(a.n, b.n));

    return `
    ${enTete('actualites', 'Actualités', 'Annonces et nouvelles de la communauté.')}
    ${liste.length
      ? `<div class="actus">${liste.map(({ n, i }) => carteActu(n, i)).join('')}</div>`
      : messageVide('Aucune actualité pour le moment.')}`;
  },

  /* Page affichée pendant une recherche : elle balaie TOUTES les rubriques. */
  resultats() {
    const videos = DATA.videos.map((v, i) => ({ v, i })).filter(({ v }) => correspond(v, recherche));
    const audios = DATA.audios.map((a, i) => ({ a, i })).filter(({ a }) => correspond(a, recherche));
    const events = DATA.evenements.filter(e => correspond(e, recherche));
    const actus = DATA.actualites.map((n, i) => ({ n, i })).filter(({ n }) => correspond(n, recherche));
    const total = videos.length + audios.length + events.length + actus.length;

    return `
    <div class="page-tete">
      <h1>Recherche</h1>
      <p>${total} résultat${total > 1 ? 's' : ''} pour « ${esc(recherche)} »</p>
    </div>

    ${videos.length ? `<section class="section">
      <div class="section__tete"><h2>Vidéos</h2></div>
      <div class="grille">${videos.map(({ v, i }) => carteVideo(v, i)).join('')}</div>
    </section>` : ''}

    ${audios.length ? `<section class="section">
      <div class="section__tete"><h2>Musiques</h2></div>
      <div class="liste-pistes">${audios.map(({ a, i }) => lignePiste(a, i)).join('')}</div>
    </section>` : ''}

    ${events.length ? `<section class="section">
      <div class="section__tete"><h2>Événements</h2></div>
      ${events.sort(parDateDesc).map(carteEvent).join('')}
    </section>` : ''}

    ${actus.length ? `<section class="section">
      <div class="section__tete"><h2>Actualités</h2></div>
      <div class="actus">${actus.map(({ n, i }) => carteActu(n, i)).join('')}</div>
    </section>` : ''}

    ${!total ? messageVide(`Rien trouvé pour « ${esc(recherche)} ».<br>Essaie un autre mot.`) : ''}`;
  }
};

/* ------------------------------------------------------------
   Routeur
   ------------------------------------------------------------ */

function routeCourante() {
  const r = location.hash.replace(/^#\/?/, '').split(/[?/]/)[0];
  return ROUTES.includes(r) ? r : 'accueil';
}

/** « touba » dans #/biographie/touba. */
const sousPage = () => location.hash.replace(/^#\/?/, '').split('?')[0].split('/')[1] || '';

/* Mouvement des pages : le titre se lève, puis chaque élément arrive quand
   il entre à l'écran. Rien n'est caché si le navigateur ne sait pas le
   faire, ou si la personne a demandé moins d'animations. */
const animable = 'IntersectionObserver' in window && 'animate' in Element.prototype
  && !matchMedia('(prefers-reduced-motion: reduce)').matches;
const SORTIE = 'cubic-bezier(.22, 1, .36, 1)';

function apparait(el, delai) {
  el.style.opacity = '';
  el.animate([{ opacity: 0, transform: 'translateY(46px) scale(.96)' }, { opacity: 1, transform: 'none' }],
    { duration: 850, delay: delai, easing: SORTIE, fill: 'backwards' });
}

const guetteur = animable && new IntersectionObserver(entrees => {
  entrees.filter(e => e.isIntersecting).forEach((e, n) => {
    guetteur.unobserve(e.target);
    apparait(e.target, Math.min(n, 7) * 95);
  });
}, { rootMargin: '0px 0px -6% 0px' });

const veilleuse = animable && new IntersectionObserver(([e]) =>
  e.target.classList.toggle('hero--pause', !e.isIntersecting));

function animerPage() {
  if (!animable) return;
  app.querySelectorAll('.page-tete > *').forEach((el, n) => apparait(el, n * 90));
  app.querySelectorAll('.section__tete, .piste-ligne, .event, .actu, .carte').forEach(el => {
    el.style.opacity = '0';
    guetteur.observe(el);
  });
}

let derniereRoute = null;

function afficher() {
  const route = routeCourante();
  if (animable) { guetteur.disconnect(); veilleuse.disconnect(); }
  // Une recherche en cours remplace la page par les résultats globaux.
  app.innerHTML = recherche ? pages.resultats() : pages[route]();

  accueilVu = true;

  // Un filtre ou une recherche ne rejoue pas l'arrivée de la page.
  const adresse = route + '/' + sousPage();
  if (!recherche && adresse !== derniereRoute) animerPage();
  derniereRoute = recherche ? null : adresse;
  const hero = app.querySelector('.hero');
  if (hero && animable) veilleuse.observe(hero);

  document.querySelectorAll('[data-route]').forEach(a =>
    a.classList.toggle('actif', !recherche && a.dataset.route === (route === 'lire' ? 'accueil' : route)));
  apresAffichage(recherche ? '' : route);
  montrerTexte();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

// Changer de page annule la recherche en cours.
window.addEventListener('hashchange', () => {
  if (recherche) { recherche = ''; champRecherche.value = ''; barreRecherche.hidden = true; }
  afficher();
});

/* ------------------------------------------------------------
   Lecteur audio persistant
   ------------------------------------------------------------ */

const audio = document.getElementById('audio');
const elPlayer = document.getElementById('player');
const elSeek = document.getElementById('player-seek');
const icPlay = document.getElementById('ic-play');
const icPause = document.getElementById('ic-pause');

/* État du lecteur.
   repetition : 'aucune' | 'toutes' | 'une'
   Les deux réglages sont retenus d'une visite à l'autre. */
const lecteur = {
  index: -1,
  aleatoire: (() => { try { return localStorage.getItem('aleatoire') === 'oui'; } catch { return false; } })(),
  repetition: (() => { try { return localStorage.getItem('repetition') || 'aucune'; } catch { return 'aucune'; } })()
};

function jouerPiste(i) {
  const a = DATA.audios[i];
  if (!a || !a.fichier) return;

  /* Une adresse YouTube n'est pas un fichier son : l'élément audio ne sait
     pas la lire. On l'ouvre donc dans le lecteur vidéo, qui sait le faire. */
  if (youtube(a.fichier)) {
    audio.pause();
    ouvrirMedia({ titre: a.titre, description: a.artiste || '', fichier: a.fichier });
    return;
  }

  if (lecteur.index === i) {           // même piste : bascule lecture/pause
    audio.paused ? audio.play().catch(() => {}) : audio.pause();
    return;
  }

  lecteur.index = i;
  audio.src = sourceDe(a);
  audio.play().catch(err => console.warn('Lecture impossible :', err));
  garderSiPasDeja(a.fichier);   // écouter = garder sur le téléphone

  elPlayer.hidden = false;
  document.body.classList.add('avec-lecteur');
  document.getElementById('player-title').textContent = a.titre || '';
  document.getElementById('player-artist').textContent = a.artiste || a.categorie || '';
  document.getElementById('player-cover').src = a.affiche || 'assets/logo/logo-sur-vert.svg';

  montrerTexte();
  annoncerAuTelephone(a);
  majPistes();
}

/** « Lire le texte », dans le lecteur, quand le morceau en cours a son texte. */
function montrerTexte() {
  const t = DATA.audios[lecteur.index] && texteEcrit(DATA.audios[lecteur.index]);
  const lien = document.getElementById('player-lire');
  lien.hidden = !t || (routeCourante() === 'lire' && sousPage() === t.id);   // déjà sous les yeux
  if (t) lien.href = '#/lire/' + t.id;
}

/* Fiche transmise au téléphone : c'est elle qui s'affiche sur l'écran
   verrouillé, avec la pochette, et qui alimente les boutons du système. */
function annoncerAuTelephone(a) {
  if (!('mediaSession' in navigator)) return;

  const pochette = a.affiche || 'assets/icons/icon-512.png';
  const absolue = new URL(pochette, location.href).href;
  const type = /\.png$/i.test(pochette) ? 'image/png'
             : /\.svg$/i.test(pochette) ? 'image/svg+xml' : 'image/jpeg';

  navigator.mediaSession.metadata = new MediaMetadata({
    title: a.titre || '',
    artist: a.artiste || DATA.site.nom || '',
    album: a.categorie || DATA.site.nom || '',
    // Plusieurs tailles : chaque téléphone choisit celle qui lui convient.
    artwork: [96, 192, 256, 384, 512].map(t => ({
      src: absolue, sizes: `${t}x${t}`, type
    }))
  });

  const poser = (action, fn) => {
    try { navigator.mediaSession.setActionHandler(action, fn); } catch {}
  };
  poser('play', () => audio.play().catch(() => {}));
  poser('pause', () => audio.pause());
  poser('previoustrack', () => pisteSuivante(-1));
  poser('nexttrack', () => pisteSuivante(1));
  poser('seekbackward', e => { audio.currentTime = Math.max(0, audio.currentTime - (e.seekOffset || 10)); });
  poser('seekforward', e => { audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + (e.seekOffset || 10)); });
  poser('seekto', e => { if (e.fastSeek && audio.fastSeek) audio.fastSeek(e.seekTime); else audio.currentTime = e.seekTime; });
}

/* Passe à la piste suivante ou précédente.
   En lecture aléatoire on tire une autre piste au hasard ; sinon on suit
   l'ordre de la liste, en revenant au début une fois arrivé au bout. */
function pisteSuivante(pas) {
  const n = DATA.audios.length;
  if (!n) return;

  if (lecteur.aleatoire && n > 1) {
    let tire;
    do { tire = Math.floor(Math.random() * n); } while (tire === lecteur.index);
    return jouerPiste(tire);
  }
  jouerPiste((lecteur.index + pas + n) % n);
}

/** Enchaînement à la fin d'une piste, selon le mode de répétition. */
function pisteTerminee() {
  const n = DATA.audios.length;

  if (lecteur.repetition === 'une') {     // la même piste, en boucle
    audio.currentTime = 0;
    audio.play().catch(() => {});
    return;
  }

  const derniere = lecteur.index >= n - 1;
  if (derniere && lecteur.repetition !== 'toutes' && !lecteur.aleatoire) {
    audio.pause();                         // fin de la liste : on s'arrête
    return;
  }
  pisteSuivante(1);
}

/** Rafraîchit l'état visuel des pistes sans re-rendre toute la page. */
function majPistes() {
  document.querySelectorAll('[data-piste]').forEach(el => {
    const i = Number(el.dataset.piste);
    const actif = i === lecteur.index;
    el.classList.toggle('joue', actif);
    const num = el.querySelector('.piste__num');
    // Le triangle des pistes YouTube doit survivre au rafraîchissement,
    // sinon le repère posé à l'affichage disparaît aussitôt.
    if (num) {
      num.innerHTML = youtube(DATA.audios[i]?.fichier) ? '▶'
                      : (actif && !audio.paused) ? EGALISEUR : LECTURE;
    }
  });
}

/* Un élément SVG ne reflète pas la propriété « hidden » vers son attribut :
   écrire icPlay.hidden = true ne cache rien du tout. Il faut donc poser
   et retirer l'attribut à la main. C'est ce qui empêchait le symbole
   « pause » d'apparaître pendant la lecture. */
function montrer(svg, visible) {
  if (visible) svg.removeAttribute('hidden');
  else svg.setAttribute('hidden', '');
}

function majIcones() {
  montrer(icPlay, audio.paused);
  montrer(icPause, !audio.paused);
  // L'écran verrouillé du téléphone doit refléter l'état réel.
  if ('mediaSession' in navigator) {
    navigator.mediaSession.playbackState = audio.paused ? 'paused' : 'playing';
  }
  majPistes();
}

audio.addEventListener('play', majIcones);
audio.addEventListener('pause', majIcones);
audio.addEventListener('ended', pisteTerminee);
audio.addEventListener('error', () => {
  document.getElementById('player-artist').textContent = navigator.onLine
    ? 'Fichier introuvable'
    : "Hors connexion — ce morceau n'est pas gardé sur le téléphone";
});

audio.addEventListener('timeupdate', () => {
  if (audio.duration) {
    elSeek.value = Math.round((audio.currentTime / audio.duration) * 1000);
  }
  document.getElementById('player-cur').textContent = mmss(audio.currentTime);
});
audio.addEventListener('loadedmetadata', () => {
  document.getElementById('player-dur').textContent = mmss(audio.duration);
});

elSeek.addEventListener('input', () => {
  if (audio.duration) audio.currentTime = (elSeek.value / 1000) * audio.duration;
});

document.getElementById('player-play').onclick = () =>
  audio.paused ? audio.play().catch(() => {}) : audio.pause();
document.getElementById('player-next').onclick = () => pisteSuivante(1);
document.getElementById('player-prev').onclick = () =>
  audio.currentTime > 3 ? (audio.currentTime = 0) : pisteSuivante(-1);

/* Lecture aléatoire et répétition */

/** Petite bulle de confirmation, le temps de comprendre ce qu'on a activé. */
let minuteurBulle;
function messageBref(texte, duree = 2200) {
  let bulle = document.getElementById('bulle');
  if (!bulle) {
    bulle = document.createElement('div');
    bulle.id = 'bulle';
    bulle.className = 'bulle';
    bulle.setAttribute('role', 'status');
    document.body.appendChild(bulle);
  }
  bulle.textContent = texte;
  bulle.hidden = false;
  clearTimeout(minuteurBulle);
  minuteurBulle = setTimeout(() => { bulle.hidden = true; }, duree);
}

const btnAleatoire = document.getElementById('player-aleatoire');
const btnBoucle = document.getElementById('player-boucle');
const marqueUne = document.getElementById('player-boucle-un');

function majModes() {
  btnAleatoire.setAttribute('aria-pressed', String(lecteur.aleatoire));
  btnAleatoire.title = lecteur.aleatoire ? 'Lecture aléatoire activée' : 'Lecture aléatoire';

  btnBoucle.setAttribute('aria-pressed', String(lecteur.repetition !== 'aucune'));
  marqueUne.hidden = lecteur.repetition !== 'une';
  btnBoucle.title = lecteur.repetition === 'une' ? 'Répéter cette piste'
                  : lecteur.repetition === 'toutes' ? 'Répéter toute la liste'
                  : 'Répéter';

  try {
    localStorage.setItem('aleatoire', lecteur.aleatoire ? 'oui' : 'non');
    localStorage.setItem('repetition', lecteur.repetition);
  } catch {}
}

btnAleatoire.onclick = () => {
  lecteur.aleatoire = !lecteur.aleatoire;
  majModes();
  messageBref(lecteur.aleatoire ? 'Lecture aléatoire activée' : 'Lecture dans l\'ordre');
};

// Trois positions successives : aucune → toute la liste → une seule piste
btnBoucle.onclick = () => {
  lecteur.repetition = lecteur.repetition === 'aucune' ? 'toutes'
                     : lecteur.repetition === 'toutes' ? 'une' : 'aucune';
  majModes();
  messageBref(lecteur.repetition === 'toutes' ? 'Répétition de toute la liste'
         : lecteur.repetition === 'une' ? 'Répétition de cette piste'
         : 'Répétition désactivée');
};

majModes();
document.getElementById('player-close').onclick = () => {
  audio.pause();
  audio.removeAttribute('src');   // un son resté ouvert bloque l'arrivée d'une nouvelle version
  audio.load();
  elPlayer.hidden = true;
  document.body.classList.remove('avec-lecteur');
  lecteur.index = -1;
  majPistes();
};

/* ------------------------------------------------------------
   Fenêtre vidéo
   ------------------------------------------------------------ */

const modal = document.getElementById('modal');
const modalMedia = document.getElementById('modal-media');

/** Ouvre le lecteur plein écran, pour une vidéo comme pour un lien YouTube. */
function ouvrirMedia(v) {
  if (!v) return;

  audio.pause();
  const embed = youtube(v.fichier);
  modalMedia.innerHTML = embed
    ? `<iframe src="${esc(embed)}" allow="accelerometer; autoplay; encrypted-media; picture-in-picture"
         allowfullscreen title="${esc(v.titre)}"></iframe>`
    : `<video src="${esc(v.fichier)}" controls autoplay playsinline
         ${v.affiche ? `poster="${esc(v.affiche)}"` : ''}></video>`;

  document.getElementById('modal-title').textContent = v.titre || '';
  document.getElementById('modal-desc').textContent = v.description || '';
  modal.hidden = false;
  document.body.style.overflow = 'hidden';
}

function ouvrirVideo(i) { ouvrirMedia(DATA.videos[i]); }

function fermerVideo() {
  modalMedia.innerHTML = '';       // stoppe la lecture
  modal.hidden = true;
  document.body.style.overflow = '';
}

modal.addEventListener('click', e => { if (e.target.closest('[data-close]')) fermerVideo(); });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { if (!modal.hidden) fermerVideo(); else fermerRecherche(); }
});

/* ------------------------------------------------------------
   Clics délégués dans la zone de contenu
   ------------------------------------------------------------ */

app.addEventListener('click', e => {
  const vignette = e.target.closest('[data-video]');
  if (vignette) return ouvrirVideo(Number(vignette.dataset.video));

  const enDirect = e.target.closest('[data-direct]');
  if (enDirect) {
    const d = directs[Number(enDirect.dataset.direct)];
    return ouvrirMedia(d && { titre: d.continu ? 'Khassaïdes non stop' : d.titre, description: 'En direct · ' + d.chaine, fichier: 'https://www.youtube.com/watch?v=' + d.id });
  }

  const piste = e.target.closest('[data-piste]');
  if (piste) return jouerPiste(Number(piste.dataset.piste));

  const filtre = e.target.closest('[data-filtre]');
  if (filtre) {
    filtreActif[routeCourante()] = filtre.dataset.filtre;
    return afficher();
  }

  const plus = e.target.closest('.actu__plus');
  if (plus) {
    const carte = plus.closest('.actu');
    const ouvert = carte.classList.toggle('ouvert');
    plus.textContent = ouvert ? 'Réduire ▴' : 'Lire la suite ▾';
  }
});

/* ------------------------------------------------------------
   Recherche
   ------------------------------------------------------------ */

const barreRecherche = document.getElementById('searchbar');
const champRecherche = document.getElementById('search-input');

function fermerRecherche() {
  if (barreRecherche.hidden) return;
  barreRecherche.hidden = true;
  champRecherche.value = '';
  recherche = '';
  afficher();
}

document.getElementById('btn-search').onclick = () => {
  barreRecherche.hidden = !barreRecherche.hidden;
  if (!barreRecherche.hidden) champRecherche.focus();
  else fermerRecherche();
};
document.getElementById('search-close').onclick = fermerRecherche;

let minuteur;
champRecherche.addEventListener('input', () => {
  clearTimeout(minuteur);
  minuteur = setTimeout(() => {
    recherche = champRecherche.value.trim();
    afficher();
  }, 220);
});

/* ------------------------------------------------------------
   Thème clair / sombre
   ------------------------------------------------------------ */

function appliquerTheme(t) {
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')
    .setAttribute('content', t === 'sombre' ? '#0B0907' : '#E4DAC6');
  try { localStorage.setItem('theme-choisi', t); } catch {}
}

/* Le site est noir et or pour tout le monde ; la version sable reste un
   choix, avec le bouton en forme de lune. */
appliquerTheme((() => {
  try { return localStorage.getItem('theme-choisi'); } catch { return null; }
})() || 'sombre');

document.getElementById('btn-theme').onclick = () =>
  appliquerTheme(document.documentElement.dataset.theme === 'sombre' ? 'clair' : 'sombre');

/* ------------------------------------------------------------
   Installation de l'application (PWA)
   ------------------------------------------------------------ */

const btnInstall = document.getElementById('btn-install');
btnInstall.onclick = () => installer();

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () =>
    navigator.serviceWorker.register('sw.js').catch(e => console.warn('SW :', e)));

  /* Une nouvelle version s'affiche toute seule, sans fermer l'application.
     Mais jamais au milieu d'une écoute (lecteur ouvert), d'une vidéo, d'une
     recherche ou d'une lecture : elle attend que la personne ait fini. */
  let nouvelleVersion = false;
  const occupe = () => !elPlayer.hidden || !modal.hidden || recherche || notifEnCours
    || document.querySelector('.voile');
  const afficherNouvelleVersion = () => {
    if (nouvelleVersion && !occupe()) { nouvelleVersion = false; location.reload(); }
  };

  if (navigator.serviceWorker.controller) {        // pas à la toute première visite
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      nouvelleVersion = true;
      if (window.scrollY < 300) afficherNouvelleVersion();
    });
  }
  window.addEventListener('hashchange', () => setTimeout(afficherNouvelleVersion));
  document.addEventListener('visibilitychange', () => {
    // Sur iPhone, l'application se rouvre sans se recharger : on vérifie ici.
    if (!document.hidden) {
      navigator.serviceWorker.getRegistration().then(r => r?.update()).catch(() => {});
    }
    afficherNouvelleVersion();
  });
}

/* ------------------------------------------------------------
   Démarrage
   ------------------------------------------------------------ */

document.getElementById('year').textContent = new Date().getFullYear();

/* ------------------------------------------------------------
   Hors ligne automatique : un morceau est gardé sur le téléphone
   dès qu'on le lance. Rien à appuyer, rien à afficher.
   ------------------------------------------------------------ */

function adresseComplete(fichier) {
  return new URL(fichier, location.href).href;
}

const enCoursDeGarde = new Set();

/* Un morceau pèse jusqu'à 90 Mo. Il est donc gardé par parts : si l'application
   est fermée avant la fin, ce qui est déjà là reste, et la suite reprend à la
   prochaine ouverture. sw.js relit ces parts (mêmes adresses « ?infos », « ?part= »). */
const TAILLE_PART = 2 * 1024 * 1024;

/* Adresses gardées en entier. Sert aux téléphones qui avaient déjà l'original (plus lourd) :
   il continue de servir hors connexion tant que la copie légère n'est pas arrivée. */
const gardes = new Set();
const sourceDe = a => a.original && gardes.has(adresseComplete(a.original)) && !gardes.has(adresseComplete(a.fichier))
  ? a.original : a.fichier;

/** Garde le morceau sur le téléphone, en arrière-plan, s'il ne l'est pas déjà. */
async function garderSiPasDeja(fichier, discret = false) {
  if (!fichier || youtube(fichier) || !('caches' in window)) return;
  const url = adresseComplete(fichier);
  if (enCoursDeGarde.has(url)) return;
  enCoursDeGarde.add(url);
  try {
    const cache = await caches.open(CACHE_MEDIAS);
    if (await cache.match(url)) return void gardes.add(url);              // gardé en entier par une version précédente
    // Demande au téléphone de ne pas effacer ce stockage quand il manque de place.
    navigator.storage?.persist?.();

    let infos = await cache.match(url + '?infos').then(r => r && r.json());
    if (infos?.complet) return void gardes.add(url);
    const noter = () => cache.put(url + '?infos', new Response(JSON.stringify(infos)));

    for (let n = 0; !infos || n * infos.part < infos.taille; n++) {
      if (infos && await cache.match(`${url}?part=${n}`)) continue;
      const debut = n * TAILLE_PART;
      const rep = await fetch(url, { priority: 'low', headers: { Range: `bytes=${debut}-${debut + TAILLE_PART - 1}` } });
      if (rep.status !== 206) {                      // serveur sans tranches : d'un bloc
        if (rep.ok) { await cache.put(url, rep); gardes.add(url); }
        return;
      }
      const taille = Number(rep.headers.get('Content-Range').split('/')[1]);
      if (infos && infos.taille !== taille) return effacerParts(cache, url);   // fichier remplacé
      const bloc = await rep.blob();
      if (bloc.size !== Math.min(TAILLE_PART, taille - debut)) return;         // part coupée
      await cache.put(`${url}?part=${n}`, new Response(bloc));
      if (!infos) {
        infos = { taille, part: TAILLE_PART, type: rep.headers.get('Content-Type') || 'audio/mpeg' };
        await noter();
      }
    }
    infos.complet = true;
    await noter();
    gardes.add(url);
    if (!discret) messageBref('Son gardé : tu peux l\'écouter sans connexion', 3500);
  } catch {
    // Sans gravité : la suite sera gardée à la prochaine ouverture.
  } finally {
    enCoursDeGarde.delete(url);
  }
}

async function effacerParts(cache, url) {
  for (const cle of await cache.keys()) {
    if (cle.url.startsWith(url + '?')) await cache.delete(cle);
  }
}

/** Garde les sons, un par un, dès l'ouverture de l'application installée : du plus léger au plus lourd
    pour que le premier soit prêt vite. Dans un simple navigateur, seulement ceux déjà commencés. */
let gardeEnCours = false;
async function reprendreLesGardes() {
  if (gardeEnCours || !('caches' in window) || !navigator.onLine) return;
  gardeEnCours = true;
  try {
    const cache = await caches.open(CACHE_MEDIAS);
    const cles = new Set((await cache.keys()).map(r => r.url));
    const aGarder = DATA.audios.filter(a => a.fichier && !youtube(a.fichier));
    for (const a of aGarder) {
      if (!a.original) continue;
      const url = adresseComplete(a.original);
      if (cles.has(url) || (await cache.match(url + '?infos').then(r => r && r.json()))?.complet) gardes.add(url);
    }
    const tout = estInstallee() && !navigator.connection?.saveData;   // « économiseur de données » respecté
    const commence = a => [a.fichier, a.original].some(f => f && (cles.has(adresseComplete(f)) || cles.has(adresseComplete(f) + '?infos')));
    const manquaient = aGarder.filter(a => !gardes.has(adresseComplete(a.fichier)));
    for (const a of [...aGarder].sort((x, y) => (x.poids || 99) - (y.poids || 99))) {
      if (!tout && !commence(a)) continue;
      await garderSiPasDeja(a.fichier, true);
      if (!a.original || !gardes.has(adresseComplete(a.fichier))) continue;
      // La copie légère est là : l'ancienne, plus lourde, libère la place (sauf si on l'écoute).
      const vieux = adresseComplete(a.original);
      if (audio.src === vieux) continue;
      await cache.delete(vieux);
      await effacerParts(cache, vieux);
      gardes.delete(vieux);
    }
    const nouveaux = manquaient.some(a => !cles.has(adresseComplete(a.fichier)) && gardes.has(adresseComplete(a.fichier)));
    let dit = true; try { dit = localStorage.getItem('sons-gardes') === 'oui'; } catch {}
    if (tout && nouveaux && !dit && aGarder.every(a => gardes.has(adresseComplete(a.fichier)))) {
      try { localStorage.setItem('sons-gardes', 'oui'); } catch {}
      messageBref('Tous les chants sont gardés : tu peux les écouter sans connexion', 4500);
    }
  } catch {
  } finally { gardeEnCours = false; }
}
window.addEventListener('load', () => setTimeout(reprendreLesGardes, 1000));
window.addEventListener('online', reprendreLesGardes);
document.addEventListener('visibilitychange', () => { if (!document.hidden) reprendreLesGardes(); });

/* ------------------------------------------------------------
   Télécharger / installer l'application
   Android : le bouton installe directement, sans vidéo. iPhone ne le
   permet pas : on montre alors les étapes et la vidéo.
   ------------------------------------------------------------ */

let invitationInstaller = null;

function estInstallee() {
  return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
}

function estIphone() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent);
}

window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  invitationInstaller = e;
  btnInstall.hidden = false;
});

window.addEventListener('appinstalled', () => {
  invitationInstaller = null;
  btnInstall.hidden = true;
  document.getElementById('btn-installer')?.remove();
  messageBref('FAALA GEUN arrive sur ton téléphone', 5000);
});

const ETAPES_INSTALLER = {
  iphone: [
    'Ouvre Safari, le navigateur bleu.',
    'Va sur wadelaye16-sketch.github.io/faala-geun.',
    'Appuie sur Partager, le carré avec une flèche.',
    "Choisis « Sur l'écran d'accueil ».",
    'Appuie sur « Ajouter » en haut à droite.'
  ],
  android: [
    'Appuie sur les trois petits points, en haut à droite.',
    "Choisis « Installer l'application ».",
    'Appuie sur « Installer ».'
  ],
  ordinateur: [
    "Regarde en haut, au bout de la barre d'adresse : clique sur l'icône d'installation.",
    'Clique sur « Installer ».',
    "Pas d'icône ? Ouvre cette page dans Chrome ou Edge."
  ]
};

/** Chrome n'installe pas deux fois : il faut le dire, au lieu de montrer des étapes. */
async function dejaInstallee() {
  try { return (await navigator.getInstalledRelatedApps()).length > 0; } catch { return false; }
}

/* Dans TikTok, Instagram ou Facebook, la page s'ouvre dans un navigateur qui
   ne sait pas installer : ce lien la rouvre dans Chrome. */
const OUVRIR_CHROME = 'intent://wadelaye16-sketch.github.io/faala-geun/#Intent;scheme=https;package=com.android.chrome;end';

function horsDeChrome() {
  return /Android/.test(navigator.userAgent)
    && (!/Chrome\/\d/.test(navigator.userAgent)
      || /; wv\)|FBAN|FBAV|Instagram|musical_ly|TikTok|Bytedance|SamsungBrowser|OPR\/|EdgA\//.test(navigator.userAgent));
}

/** Le bouton « Télécharger l'application ». */
async function installer() {
  if (!estIphone() && !horsDeChrome()) {
    if (!invitationInstaller && await dejaInstallee()) return ouvrirInstallation(true);
    // Chrome met parfois quelques secondes à autoriser l'installation.
    if (!invitationInstaller) messageBref('Un instant…', 3000);
    for (let n = 0; n < 30 && !invitationInstaller; n++) await new Promise(r => setTimeout(r, 100));
  }
  const invitation = invitationInstaller;
  if (!invitation) return ouvrirInstallation();
  invitationInstaller = null;                     // une invitation ne sert qu'une fois
  try { await invitation.prompt(); } catch { ouvrirInstallation(); }
}

/** Quand l'installation directe n'est pas possible : quoi faire, étape par étape. */
function ouvrirInstallation(installee = false) {
  if (document.querySelector('.voile')) return;
  const iphone = estIphone();
  const chrome = horsDeChrome();
  const ordinateur = !iphone && !/Android/.test(navigator.userAgent);
  const etapes = ETAPES_INSTALLER[iphone ? 'iphone' : ordinateur ? 'ordinateur' : 'android'].map(t => `<li>${esc(t)}</li>`).join('');

  const voile = document.createElement('div');
  voile.className = 'voile';
  voile.innerHTML = `<div class="fenetre" role="dialog" aria-modal="true" aria-labelledby="fenetre-titre">
      <h2 id="fenetre-titre">${installee ? 'Déjà installée' : iphone ? 'Installer sur iPhone' : "Installer l'application"}</h2>
      ${installee ? `<p>FAALA GEUN est déjà sur ${ordinateur ? 'cet ordinateur' : 'ton téléphone'}. Ouvre-la avec son icône.</p>` : chrome ? `<p>Ouvre la page dans Chrome, puis appuie encore sur « Télécharger l'application ».</p>
        <p><a class="btn btn--gold" href="${OUVRIR_CHROME}">Ouvrir dans Chrome</a></p>` : `<ol>${etapes}</ol>`}
      ${ordinateur && !installee ? "<p>Si l'application est déjà installée ici, ouvre-la avec son icône : elle ne s'installe pas deux fois.</p>" : ''}
      ${iphone ? '<p class="fenetre__videos"><a href="medias/videos/installer-iphone.mp4" download>Télécharger la vidéo iPhone</a></p>' : ''}
      <button class="btn ${chrome ? 'btn--ligne' : 'btn--gold'}" id="fermer-installation" type="button">Fermer</button>
    </div>`;
  document.body.appendChild(voile);
  voile.addEventListener('click', e => {
    if (e.target === voile || e.target.id === 'fermer-installation') voile.remove();
  });
  voile.querySelector('#fermer-installation').focus();
}

document.addEventListener('click', e => {
  if (e.target.closest('#btn-installer')) installer();
});

/* ------------------------------------------------------------
   La parole du jour et sa notification du soir
   ------------------------------------------------------------ */

/* Adresse du service d'envoi. Vide : le bouton n'apparaît pas. */
const SERVICE_NOTIFS = 'https://faala-geun-notifications.wadelaye16.workers.dev';
const CLE_NOTIFS = 'BBYDcgJbZns3FoSBM7vQcODjzO0Cc-1SBprO0NEfJiYUz5BHQEH6L8Ia-7GWvPPSh74gO48SI5dzXfxIqZyiSVE';

let PAROLES = null;
let notifActive = false;
let notifEnCours = null;      // une seule inscription à la fois
let notifSouci = '';          // ce qui a bloqué, montré sous le bouton
let notifBloquee = false;     // autorisation refusée, ou question que le navigateur ne pose plus

function surOrdinateur() {
  return !estIphone() && !/Android/.test(navigator.userAgent);
}

/** Où autoriser les notifications quand le navigateur ne pose plus la question. */
function aideAutorisation() {
  if (estIphone()) return 'Va dans Réglages, puis Notifications, puis FAALA GEUN, et autorise.';
  if (estInstallee() && !surOrdinateur()) return "Appuie longtemps sur l'icône FAALA GEUN, puis Infos sur l'appli, puis Notifications, et autorise.";
  return `${estInstallee() ? 'Ouvre le site dans ton navigateur. ' : ''}${surOrdinateur() ? 'Clique' : 'Appuie'} sur la petite icône à gauche de l'adresse du site, puis mets Notifications sur « Autoriser ».`;
}

/** La même règle existe dans sw.js : les deux doivent donner la même parole. */
function paroleDuJour() {
  if (!PAROLES || !PAROLES.paroles.length) return null;
  const n = Math.floor(Date.now() / 864e5) - Math.floor(Date.parse(PAROLES.debut) / 864e5);
  return PAROLES.paroles[Math.max(0, n) % PAROLES.paroles.length];
}

function notifsPossibles() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

/** Sur iPhone, seule l'application installée peut recevoir des notifications. */
function boutonParole(invitation = false) {
  if (!SERVICE_NOTIFS) return '';
  if (notifEnCours) return '<button class="btn btn--ligne" id="btn-parole" type="button" disabled>Activation en cours…</button>';
  if (notifActive) return '<button class="btn btn--ligne" id="btn-parole" type="button">Arrêter la notification du soir</button>';
  if (notifBloquee) return `<div class="parole__bloquee" role="status">
      <p>Ton navigateur bloque les notifications. ${esc(aideAutorisation())}</p>
      <button class="btn btn--ligne" id="btn-parole" type="button">Réessayer</button>
      ${invitation ? '<button class="btn btn--ligne" id="btn-parole-masquer" type="button">Ne plus afficher</button>' : ''}
    </div>`;
  if (notifsPossibles()) return `<button class="btn btn--gold" id="btn-parole" type="button">${notifSouci ? 'Réessayer' : 'Recevoir chaque soir'}</button>
    ${notifSouci ? `<p class="parole__souci" role="alert">L'activation n'a pas abouti. Vérifie ta connexion et réessaie.<br><small>${esc(notifSouci)}</small></p>` : ''}`;
  return estIphone() && !estInstallee()
    ? '<button class="btn btn--gold" id="btn-parole" type="button">Installer pour la recevoir</button>' : '';
}

function invitationParole() {
  // Quelqu'un qui revient ne doit pas retrouver l'invitation qu'il a écartée.
  if (notifActive || localStorage.getItem('parole-masquee')) return '';
  const bouton = boutonParole(true);
  return bouton && `<section class="section invite">
      <div><h2>Une parole chaque soir</h2><p>Reçois une parole de Mame Cheikh Ibra Fall sur ${surOrdinateur() ? 'cet ordinateur' : 'ton téléphone'}.</p></div>
      <div class="invite__bouton">${bouton}</div>
    </section>`;
}

async function direAuService(chemin, adresse) {
  const r = await fetch(SERVICE_NOTIFS + chemin, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ adresse }),
    signal: AbortSignal.timeout?.(12000)
  });
  if (!r.ok) throw new Error('service ' + r.status);
}

const patienter = ms => new Promise(r => setTimeout(r, ms));

/** Le service worker, une fois vraiment en marche (il peut être en train de se mettre à jour). */
async function moteur() {
  await navigator.serviceWorker.register('sw.js');
  const sw = await Promise.race([navigator.serviceWorker.ready, patienter(15000)]);
  if (!sw || !sw.active) throw new Error('application pas prête');
  return sw;
}

async function essayerAbonnement() {
  const sw = await moteur();
  const cle = Uint8Array.from(atob(CLE_NOTIFS.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const abo = await sw.pushManager.getSubscription()
    || await sw.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: cle });
  await direAuService('/abonner', abo.endpoint);
  localStorage.setItem('parole-notif', abo.endpoint);
}

/** Inscrit le téléphone, en réessayant : réseau faible ou mise à jour en cours. */
function sAbonner() {
  notifEnCours ||= (async () => {
    notifSouci = '';
    for (const attente of [0, 2000, 5000]) {
      await patienter(attente);
      try { await essayerAbonnement(); notifActive = true; break; }
      catch (e) { console.warn('Notification :', e); notifSouci = `${e.name} : ${e.message}`; }
    }
    if (notifActive) notifSouci = '';
    notifEnCours = null;
    rafraichirParole();
    return notifActive;
  })();
  rafraichirParole();
  return notifEnCours;
}

async function changerNotif() {
  if (!notifsPossibles()) return ouvrirInstallation();
  if (notifActive) {
    localStorage.setItem('parole-arret', '1');
    try {
      const abo = await (await moteur()).pushManager.getSubscription();
      if (abo) { await direAuService('/desabonner', abo.endpoint); await abo.unsubscribe(); }
      localStorage.removeItem('parole-notif');
      notifActive = false;
      messageBref('Notification arrêtée', 4000);
    } catch (e) {
      console.warn('Notification :', e);
      localStorage.removeItem('parole-arret');
      messageBref('Cela n\'a pas marché. Vérifie ta connexion et réessaie.', 5000);
    }
    return rafraichirParole();
  }
  if (await Notification.requestPermission() !== 'granted') {
    notifBloquee = true;
    return rafraichirParole();
  }
  notifBloquee = false;
  localStorage.removeItem('parole-arret');
  if (await sAbonner()) messageBref('C\'est activé : une parole chaque soir, incha Allah', 5000);
}

/** Remet à jour le seul bouton, sans rejouer toute la page. */
function rafraichirParole() {
  const invite = app.querySelector('.invite');
  if (invite && notifActive) invite.remove();
  else if (invite) invite.querySelector('.invite__bouton').innerHTML = boutonParole(true);
  const reglage = app.querySelector('.parole__reglage');
  if (reglage) reglage.innerHTML = boutonParole();
}

document.addEventListener('click', e => {
  const b = e.target.closest('#btn-parole');
  if (b && !notifEnCours) changerNotif();
  if (e.target.closest('#btn-parole-masquer')) {
    localStorage.setItem('parole-masquee', '1');
    app.querySelector('.invite')?.remove();
  }
});

(async () => {
  try { BIOGRAPHIE = await (await fetch('data/biographie.json')).json(); } catch { return; }
  if (recherche) return;
  if (routeCourante() === 'biographie') return afficher();
  // L'accueil déjà affiché : la photo devient touchable, sans redessiner la page.
  const photo = app.querySelector('div.portrait');
  if (photo) photo.outerHTML = portrait(DATA.site);
  const vie = document.getElementById('vie-mame-cheikh');
  if (vie) vie.outerHTML = lignesMameCheikh();
})();

/* Biographies, textes et dahira : chargés après la première page, sans la retarder. */
(async () => {
  const lire = f => fetch(`data/${f}.json`).then(r => r.ok ? r.json() : null).catch(() => null);
  const [vies, textes, dahira, galerie] = await Promise.all(
    ['biographies', 'khassaides', 'dahira', 'galerie'].map(lire));
  BIOGRAPHIES = vies || {};
  KHASSAIDES = textes;
  DAHIRA = dahira;
  GALERIE = galerie;
  montrerTexte();
  if (DAHIRA?.nom) noterVeilles();
  // On ne redessine pas sous les doigts de quelqu'un qui a déjà fait défiler la page.
  const route = routeCourante();
  if (!recherche && (['biographie', 'lire', 'dahira', 'galerie'].includes(route) || (route === 'accueil' && scrollY < 40))) afficher();
  // Accueil déjà défilé : on remplit seulement « Découvrir », sans remonter la page.
  else document.getElementById('decouvrir')?.replaceChildren(document.createRange().createContextualFragment(accueilOutils()));
})();

(async () => {
  try { PAROLES = await (await fetch('data/paroles.json')).json(); } catch { /* hors ligne, première visite */ }
  if (PAROLES && routeCourante() === 'parole' && !recherche) afficher();

  // Autorisation donnée mais inscription inachevée, ou adresse changée par le
  // téléphone : on termine tout seul, à l'ouverture et au retour du réseau.
  const terminer = async () => {
    if (!SERVICE_NOTIFS || !notifsPossibles() || Notification.permission !== 'granted' || localStorage.getItem('parole-arret')) return;
    const connue = localStorage.getItem('parole-notif');
    if (connue) {
      notifActive = true;
      rafraichirParole();
      const abo = await moteur().then(m => m.pushManager.getSubscription()).catch(() => undefined);
      if (abo === undefined || abo?.endpoint === connue) return;
      notifActive = false;
    }
    await sAbonner();
  };
  // Autorisation donnée depuis les réglages du navigateur : on termine aussitôt.
  navigator.permissions?.query({ name: 'notifications' }).then(p => {
    p.onchange = () => {
      if (p.state !== 'granted' || !notifBloquee) return;
      notifBloquee = false;
      localStorage.removeItem('parole-arret');
      terminer();
    };
  }).catch(() => {});
  await terminer();
  window.addEventListener('online', () => { if (!notifActive) terminer(); });
})();

if (chargerDonnees()) {
  afficher();
  chercherNouveautes();
  chercherDirects();
  setInterval(chercherDirects, 120e3);
  document.addEventListener('visibilitychange', chercherDirects);
}
