/* ============================================================
   Prepare la version publique du site, dans le dossier dist/.

   Netlify execute ce script a chaque modification du depot,
   puis met en ligne le contenu de dist/.

   Tout ce qui sert uniquement sur ton ordinateur (espace de
   gestion, serveur local, fichiers .bat) est ecarte : ces
   fichiers restent sur GitHub mais ne sont jamais publies.
   ============================================================ */

'use strict';

const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');

const RACINE = __dirname;
const CIBLE = path.join(RACINE, 'dist');

/* Ne part jamais en ligne.
   L'espace de gestion (admin.html), lui, EST publie : c'est ce qui permet
   de modifier le site depuis un telephone. Il est inutilisable sans la
   cle personnelle GitHub, qui n'est stockee que sur l'appareil du gerant. */
const PRIVE = [
  'dist', 'node_modules', '.git', '.github', '.claude', '.netlify', '.publication',
  'reparer.html', 'serveur.js', 'build.js',
  'data/contenu.js.precedent',
  'GUIDE.md', 'LIEN-TELEPHONE.txt', '.gitignore', 'netlify.toml'
];

function estPrive(complet) {
  const rel = path.relative(RACINE, complet).split(path.sep).join('/');
  if (!rel) return false;
  if (rel.endsWith('.bat')) return true;
  return PRIVE.some(p => rel === p || rel.startsWith(p + '/'));
}

(async function construire() {
  await fsp.rm(CIBLE, { recursive: true, force: true });
  await fsp.mkdir(CIBLE, { recursive: true });

  let nb = 0, octets = 0;

  async function copier(dossier) {
    for (const e of await fsp.readdir(dossier, { withFileTypes: true })) {
      const source = path.join(dossier, e.name);
      if (estPrive(source)) continue;

      const destination = path.join(CIBLE, path.relative(RACINE, source));
      if (e.isDirectory()) {
        await fsp.mkdir(destination, { recursive: true });
        await copier(source);
      } else {
        await fsp.mkdir(path.dirname(destination), { recursive: true });
        await fsp.copyFile(source, destination);
        octets += (await fsp.stat(source)).size;
        nb++;
      }
    }
  }

  await copier(RACINE);

  /* Numerote le code de l'espace de gestion avec la date de construction.
     Sans ca, un telephone peut continuer d'executer une ancienne version
     gardee en cache et afficher des erreurs deja corrigees. */
  const version = new Date().toISOString().replace(/[^0-9]/g, '').slice(0, 14);

  /* Meme probleme, en pire, pour le mode hors-connexion : tant que la
     version du service worker ne change pas, les visiteurs deja venus
     rejouent l'ancienne application indefiniment. On la date donc a
     chaque publication, au lieu de compter sur une mise a jour manuelle. */
  const worker = path.join(CIBLE, 'sw.js');
  if (fs.existsSync(worker)) {
    const js = await fsp.readFile(worker, 'utf8');
    const remplace = js.replace(/const VERSION = '[^']*'/, `const VERSION = 'faala-geun-${version}'`);
    if (remplace === js) {
      console.error('ERREUR : impossible de dater sw.js — les visiteurs garderaient une version perimee.');
      process.exit(1);
    }
    await fsp.writeFile(worker, remplace, 'utf8');
    console.log('Mode hors-connexion date : faala-geun-' + version);
  }
  const pageGestion = path.join(CIBLE, 'admin.html');
  if (fs.existsSync(pageGestion)) {
    const html = await fsp.readFile(pageGestion, 'utf8');
    await fsp.writeFile(pageGestion, html.split('DATE_CONSTRUCTION').join(version), 'utf8');
    console.log('Espace de gestion numerote : v' + version);
  }

  /* Liste des fichiers que le téléphone gardera dès la première visite :
     toute l'application et les images. Les morceaux et les vidéos sont
     exclus : trop lourds pour être téléchargés d'office, ils se gardent
     à la demande, depuis le bouton ⬇. */
  if (fs.existsSync(worker)) {
    const tous = [];
    const parcourir = async d => {
      for (const e of await fsp.readdir(d, { withFileTypes: true })) {
        const c = path.join(d, e.name);
        if (e.isDirectory()) await parcourir(c);
        else tous.push(path.relative(CIBLE, c).split(path.sep).join('/'));
      }
    };
    await parcourir(CIBLE);

    const exclus = /^(sw\.js$|admin\.html$|assets\/js\/admin\.js$|assets\/css\/admin\.css$|medias\/(audios|audios-96k|videos)\/|assets\/paroles\/|\.)/;
    const liste = tous.filter(f => !exclus.test(f)).map(f => './' + f).sort();

    const js = await fsp.readFile(worker, 'utf8');
    const remplace = js.replace(/const PRECACHE = \[[\s\S]*?\];/,
      'const PRECACHE = ' + JSON.stringify(liste, null, 2) + ';');
    if (remplace === js) {
      console.error('ERREUR : liste hors ligne impossible à écrire dans sw.js.');
      process.exit(1);
    }
    await fsp.writeFile(worker, remplace, 'utf8');
    console.log('Hors ligne : ' + liste.length + ' fichiers gardés dès la première visite.');
  }

  // Sans index.html, le site serait vide : mieux vaut echouer bruyamment.
  if (!fs.existsSync(path.join(CIBLE, 'index.html'))) {
    console.error('ERREUR : index.html absent de dist/ — publication interrompue.');
    process.exit(1);
  }

  // Verification : aucun outil local ne doit se retrouver en ligne.
  const interdits = ['serveur.js', 'reparer.html', 'build.js'];
  const fuites = interdits.filter(f => fs.existsSync(path.join(CIBLE, f)));
  if (fuites.length) {
    console.error('ERREUR : fichiers prives dans dist/ : ' + fuites.join(', '));
    process.exit(1);
  }

  console.log(`Version publique prete : ${nb} fichiers, ${(octets / 1024).toFixed(0)} Ko`);
})();
