#!/usr/bin/env node
/* =========================================================
   tools/prerender.js — écrit dans les fichiers du site ce que le JS calcule

   Pourquoi : Google, Bing et les IA (ChatGPT, Claude, Perplexity…) ne lisent pas
   toujours le JavaScript. Sans ce script, les dates et l'historique (la meilleure
   preuve locale : les lieux de Nantes et de Vendée) n'existent pas pour eux.

   Ce que fait le script (sans dépendance, Node 18+) :
   1. index.html : prochaines dates, historique et message de l'agenda, rendus avec
      dates-render.js (le même code que dans le navigateur) ;
   2. index.html : données structurées MusicEvent (#events-ld) et FAQPage (#faq-ld),
      la FAQ étant relue depuis la section #faq visible sur la page ;
   3. llms.txt : fiche texte pour les IA, avec les dates à jour ;
   4. sitemap.xml : lastmod de l'accueil quand index.html change.

   Lancé par .github/workflows/prerender.yml à chaque mise à jour de dates.json
   (ARTIST Studio) et chaque nuit. En local : node tools/prerender.js
   dates.json n'est jamais modifié.
   ========================================================= */
'use strict';
const fs = require('fs');
const path = require('path');
const R = require('../dates-render.js');

const ROOT = path.join(__dirname, '..');
// Fins de ligne : on travaille en LF et chaque fichier est réécrit avec les siennes (CRLF sous Windows)
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const SITE = R.SITE;
const today = process.env.PRERENDER_TODAY || R.todayParis();   // PRERENDER_TODAY=AAAA-MM-JJ pour tester

const data = JSON.parse(read('dates.json'));
let venues = {};
try { venues = R.venueMap(JSON.parse(read('venues.json'))); }
catch (e) { console.warn('venues.json ignoré :', e.message); }
const { upcoming, historical } = R.split(data, today);

/* ---------- 1 et 2 : index.html ---------- */
function replaceOnce(html, re, fn, label) {
  if (!re.test(html)) throw new Error(`Repère introuvable dans index.html : ${label}`);
  return html.replace(re, fn);   // fonction : aucun « $ » d'un nom de lieu n'est interprété
}
const indent = (s, pad) => s.split('\n').map(l => pad + l).join('\n');
const ldJSON = obj => JSON.stringify(obj, null, 2).replace(/</g, '\\u003c');   // jamais de </script> dans le JSON

// Texte brut d'un fragment HTML (pour la FAQ en données structurées)
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', hellip: '…' };
const toText = s => s.replace(/<[^>]+>/g, '')
  .replace(/&(#\d+|[a-z]+);/gi, (m, e) => e[0] === '#' ? String.fromCharCode(+e.slice(1)) : (ENTITIES[e.toLowerCase()] ?? m))
  .replace(/\s+/g, ' ').trim();

const indexBefore = read('index.html');
let html = indexBefore;

const list = R.upcomingHTML(upcoming, venues);
html = replaceOnce(html, /(<ul class="agenda" id="dates-list">)[\s\S]*?(<\/ul>)/,
  (m, open, close) => open + (list ? '\n' + indent(list, '      ') + '\n    ' : '') + close, 'liste des dates');

html = replaceOnce(html, /<div class="agenda-head" id="dates-head" aria-hidden="true"( hidden)?>/,
  () => `<div class="agenda-head" id="dates-head" aria-hidden="true"${upcoming.length ? '' : ' hidden'}>`, 'en-tête de l’agenda');

const n = R.note(upcoming);
html = replaceOnce(html, /<p class="agenda-note( is-open)?" id="dates-note" role="status">[\s\S]*?<\/p>/,
  () => `<p class="agenda-note${n.open ? ' is-open' : ''}" id="dates-note" role="status">${n.html}</p>`, 'message de l’agenda');

html = replaceOnce(html, /<div class="archive" id="dates-history"( hidden)?>/,
  () => `<div class="archive" id="dates-history"${historical.length ? '' : ' hidden'}>`, 'bloc historique');

const hist = historical.length ? R.historyHTML(historical, venues) : '';
html = replaceOnce(html, /(<ol class="trail-list" id="history-list">)[\s\S]*?(<\/ol>)/,
  (m, open, close) => open + (hist ? '\n' + indent(hist, '          ') + '\n        ' : '') + close, 'liste de l’historique');

html = replaceOnce(html, /(<script type="application\/ld\+json" id="events-ld">)[\s\S]*?(<\/script>)/,
  (m, open, close) => open + '\n' + ldJSON(R.eventsLD(upcoming)) + '\n' + close, 'données MusicEvent');

const faq = [...html.matchAll(/<details class="faq-item">\s*<summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g)]
  .map(([, q, a]) => ({ '@type': 'Question', name: toText(q), acceptedAnswer: { '@type': 'Answer', text: toText(a) } }));
const faqLD = faq.length
  ? { '@context': 'https://schema.org', '@type': 'FAQPage', '@id': SITE + '#faq', url: SITE + '#faq', inLanguage: 'fr-FR', isPartOf: { '@id': SITE + '#website' }, about: { '@id': SITE + '#aidn' }, mainEntity: faq }
  : {};
html = replaceOnce(html, /(<script type="application\/ld\+json" id="faq-ld">)[\s\S]*?(<\/script>)/,
  (m, open, close) => open + '\n' + ldJSON(faqLD) + '\n' + close, 'données FAQPage');

/* ---------- 3 : llms.txt ---------- */
const longDate = iso => new Date(iso + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
const places = {};   // lieux déjà joués, dans l'ordre de la 1re date, avec le nombre de passages
for (const x of historical) {
  const key = R.slugKey(x.venue);
  places[key] = places[key] || { venue: x.venue, city: R.cityName(x.city), count: 0 };
  places[key].count++;
}
const llms = [
  '# AIDN, DJ et producteur à Nantes et en Vendée',
  '',
  '> AIDN (aussi appelé DJ AIDN) est un DJ et producteur originaire de Vendée, disponible pour des événements à Nantes, en Vendée et dans l’Ouest de la France (Loire-Atlantique, Pays de la Loire) : bars, clubs, campings et soirées privées. Styles : rap, hip-hop, afro, amapiano, shatta, trap, dancehall, hard techno et open format. Il produit aussi ses propres remix et edits.',
  '',
  `Site officiel : ${SITE}`,
  '',
  '## Booking',
  '',
  '- E-mail : contact@djaidn.fr (devis sur demande, contact 7j/7)',
  '- Instagram, en message privé : https://www.instagram.com/aidn1dj',
  '- Zone : Nantes et alentours, Vendée, Loire-Atlantique, Pays de la Loire, en semaine comme le week-end',
  '- Événements : bars, clubs, campings, soirées privées',
  `- Rider technique : ${SITE}#booking`,
  '',
  '## Prochaines dates',
  '',
  ...(upcoming.length
    ? upcoming.map(x => `- ${longDate(x.date)} : ${x.venue}, ${R.cityName(x.city)}${x.status === 'pending' ? ' (à confirmer)' : ''}`)
    : ['- Prochaines dates en préparation : contact@djaidn.fr']),
  '',
  ...(historical.length ? [
    '## Lieux où AIDN a déjà joué',
    '',
    ...Object.values(places).map(p => `- ${p.venue}${p.city ? ', ' + p.city : ''}${p.count > 1 ? ` (${p.count} dates)` : ''}`),
    ''
  ] : []),
  '## Pages',
  '',
  `- [Presskit AIDN](${SITE}) : bio, booking, rider technique, dates et historique, médias, FAQ, contact`,
  `- [Musique](${SITE}musique.html) : remix et edits produits par AIDN, écoute en ligne`,
  '',
  '## Réseaux',
  '',
  '- Instagram : https://www.instagram.com/aidn1dj',
  '- TikTok : https://www.tiktok.com/@dj_aidn',
  '- SoundCloud : https://soundcloud.com/aidn_off',
  ''
].join('\n');

/* ---------- 4 : sitemap.xml ---------- */
let sitemap = read('sitemap.xml');
if (html !== indexBefore) {
  sitemap = sitemap.replace(/(<loc>https:\/\/djaidn\.fr\/<\/loc>\s*<lastmod>)[^<]*(<\/lastmod>)/, (m, a, b) => a + today + b);
}

/* ---------- écriture (seulement si quelque chose change) ---------- */
let changed = 0;
for (const [file, content] of [['index.html', html], ['llms.txt', llms], ['sitemap.xml', sitemap]]) {
  const p = path.join(ROOT, file);
  const before = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
  const out = before && before.includes('\r\n') ? content.replace(/\n/g, '\r\n') : content;
  if (before === out) continue;
  fs.writeFileSync(p, out);
  changed++;
  console.log(`Mis à jour : ${file}`);
}
console.log(`Pré-rendu du ${today} : ${upcoming.length} date(s) à venir, ${historical.length} dans l'historique, ${faq.length} question(s) FAQ. ${changed ? changed + ' fichier(s) modifié(s).' : 'Rien à changer.'}`);
