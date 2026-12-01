/* =========================================================
   dates-render.js — rendu HTML des dates (partagé navigateur + Node)

   Le même code sert à deux endroits :
   - dans le navigateur (script.js) pour mettre les dates à jour en direct ;
   - dans tools/prerender.js (lancé par GitHub Actions) pour écrire les dates
     directement dans index.html. Google, Bing et les IA (ChatGPT, Claude,
     Perplexity…) qui ne lisent pas le JavaScript voient donc aussi les dates.
   Toute modification de l'affichage d'une date se fait ici, une seule fois.
   ========================================================= */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AIDNDates = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SITE = 'https://djaidn.fr/';
  const BOOKING_MAIL = 'mailto:contact@djaidn.fr?subject=Demande%20de%20booking%20DJ%20AIDN';
  const CITY_NAMES = { SJDM: 'Saint-Jean-de-Monts' };
  const cityName = c => CITY_NAMES[c] || c || '';

  // Tout texte venu du JSON est échappé : dates.json ne peut pas injecter de HTML
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const pad = n => String(n).padStart(2, '0');

  /* Date du jour à Paris (AAAA-MM-JJ), quel que soit le fuseau de la machine :
     le serveur GitHub tourne en UTC, les dates sont en heure française. */
  function todayParis(now = new Date()) {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(now);
  }

  /* Horaires d'une date. Format écrit par ARTIST Studio : time = "22:00" (heure de début)
     et duration = 360 (durée du set en MINUTES). L'ancien format duration = "22:00 - 04:00"
     reste accepté, et chaque champ est optionnel (une date sans horaires s'affiche quand même). */
  function getHours(x) {
    const fmtLen = min => min < 60
      ? `${min} min de set`
      : `${Math.floor(min / 60)} h${min % 60 ? ' ' + pad(min % 60) : ''} de set`;

    // ancien format "22:00 - 04:00" dans duration
    const range = typeof x.duration === 'string'
      ? /(\d{1,2})[:h](\d{2})\s*[-–—]\s*(\d{1,2})[:h](\d{2})/.exec(x.duration)
      : null;
    if (range) {
      let d = (+range[3] * 60 + +range[4]) - (+range[1] * 60 + +range[2]);
      if (d <= 0) d += 24 * 60;
      return { label: `${pad(range[1])}:${range[2]} – ${pad(range[3])}:${range[4]}`, length: fmtLen(d) };
    }

    const hm = /^(\d{1,2})[:h](\d{2})$/.exec(String(x.time || '').trim());
    const start = hm ? +hm[1] * 60 + +hm[2] : null;
    const dur = Number(x.duration);
    const hasDur = x.duration !== undefined && x.duration !== null && x.duration !== '' && Number.isFinite(dur) && dur > 0;

    if (start !== null && hasDur) {              // début + durée -> heure de fin calculée (passe minuit)
      const end = (start + dur) % (24 * 60);
      return { label: `${pad(hm[1])}:${hm[2]} – ${pad(Math.floor(end / 60))}:${pad(end % 60)}`, length: fmtLen(dur) };
    }
    if (start !== null) return { label: `${pad(hm[1])}:${hm[2]}`, length: 'Début du set' };
    if (hasDur) return { label: '', length: fmtLen(dur) };
    return { label: '', length: '' };
  }

  /* Lien d'une date, par ordre de priorité :
     1. un champ « url » sur la date dans dates.json ;
     2. le lien du lieu, rempli à la main dans venues.json (un lien par lieu, valable pour toutes ses dates) ;
     3. à défaut, la recherche Google Maps du lieu.
     Dans venues.json : "Nom du lieu": "https://www.instagram.com/xxx/" (ou "@xxx", ou l'adresse d'un site).
     Le nom est comparé sans tenir compte des majuscules, accents ni ponctuation. */
  const slugKey = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  function cleanLink(v) {   // "@pseudo" -> Instagram ; "site.fr" -> https://site.fr ; autre chose que http(s) -> ignoré
    let s = String(v || '').trim();
    if (!s) return null;
    if (/^@[\w.]{2,30}$/.test(s)) s = 'https://www.instagram.com/' + s.slice(1) + '/';
    else if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s;
    if (!/^https?:\/\//i.test(s)) return null;
    return { url: s, label: /instagram\.com/i.test(s) ? 'Instagram' : 'Site' };
  }
  function venueMap(json) {   // contenu de venues.json -> { slug du lieu: lien }
    const map = {};
    for (const [name, v] of Object.entries(json || {})) {
      const link = cleanLink(v);
      if (link) map[slugKey(name)] = link;
    }
    return map;
  }
  function venueLink(x, venues) {
    const own = cleanLink(x.url);
    if (own) return own;
    const known = (venues || {})[slugKey(x.venue)];
    if (known) return known;
    const q = [x.venue, cityName(x.city)].filter(Boolean).join(' ');
    return { url: 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q), label: 'Carte' };
  }
  const srOpen = link => `ouvrir ${link.label === 'Carte' ? 'la carte' : 'la page'} du lieu (nouvel onglet)`;

  /* Tri chronologique (ancien -> récent) puis séparation à venir / historique */
  function split(data, today) {
    const all = ((data && data.dates) || [])
      .filter(x => x.status !== 'cancelled')
      .sort((a, b) => a.date.localeCompare(b.date) || String(a.time || '').localeCompare(String(b.time || '')));
    return {
      upcoming: all.filter(x => x.date >= today),
      historical: all.filter(x => x.date < today)   // ordre chronologique : on lit la montée
    };
  }

  /* Une date à venir = un seul <a> cliquable de bout en bout.
     next : bandeau « Prochaine date » — past : carte compacte
     (dup : copie du défilement, ignorée du clavier et des lecteurs d'écran). */
  function cardHTML(x, { next = false, past = false, dup = false } = {}, venues) {
    const d = new Date(x.date + 'T12:00');
    const venueName = String(x.venue || '');
    const link = venueLink(x, venues);
    const month = cap(d.toLocaleDateString('fr-FR', { month: 'short' }).replace('.', ''));
    const tail = past ? String(d.getFullYear()) : cap(d.toLocaleDateString('fr-FR', { weekday: 'short' }).replace('.', ''));

    // rail : texte lisible pour la prochaine date, simple hachure décorative sinon
    const rail = next
      ? '<span class="dc-rail dc-flag">Prochaine date</span>'
      : '<span class="dc-rail" aria-hidden="true"></span>';

    // horaires : uniquement pour les dates à venir (l'historique reste compact)
    let hours = '';
    if (!past) {
      const h = getHours(x);
      hours = '<div class="dc-hours">'
        + (h.label ? `<b>${esc(h.label)}</b>` : '')
        + (h.length ? `<span>${esc(h.length)}</span>` : '')
        + (!h.label && !h.length ? '<b>—</b>' : '')
        // Une date à venir est forcément confirmée : seul « À confirmer » mérite une pastille
        + (x.status === 'pending' ? '<span class="dc-pending">À confirmer</span>' : '')
        + '</div>';
    }

    const cls = 'date-card' + (next ? ' is-next' : '') + (past ? ' is-past' : '');
    return (dup ? '<li class="h-dup" aria-hidden="true">' : '<li>')
      + `<a class="${cls}" href="${esc(link.url)}" target="_blank" rel="noopener noreferrer"${dup ? ' tabindex="-1"' : ''}>`
      + rail
      + `<time class="dc-date" datetime="${esc(x.date)}"><b>${pad(d.getDate())}</b><span>${esc(month + ' / ' + tail)}</span></time>`
      // nom du lieu : 2 copies pour la boucle du marquee (la 2e est masquée aux lecteurs d'écran)
      + `<div class="dc-venue"><strong class="dc-name"><span class="dc-marq" style="--len:${venueName.length}">`
      + `<span>${esc(venueName)}</span><span aria-hidden="true">${esc(venueName)}</span></span></strong>`
      + `<span class="dc-city">${esc(cityName(x.city))}</span></div>`
      + hours
      + `<span class="dc-go"><span class="dc-go-l">${esc(link.label)} <i aria-hidden="true">↗</i></span></span>`
      + `<span class="sr">, ${srOpen(link)}</span></a></li>`;
  }

  function upcomingHTML(upcoming, venues) {
    return upcoming.map((x, i) => cardHTML(x, { next: i === 0 }, venues)).join('\n');
  }

  /* Une étape de la frise : le lieu en très gros, la date en petit.
     pass : n-ième passage dans ce lieu (à partir de 2, une pastille « Re-booké »). */
  function stopHTML(x, pass, venues) {
    const d = new Date(x.date + 'T12:00');
    const link = venueLink(x, venues);
    const city = cityName(x.city);
    const badge = pass > 1 ? `<span class="stop-badge">${pass === 2 ? 'Re-booké' : pass + 'e passage'}</span>` : '';
    return '<li class="stop">'
      + `<a class="stop-link" href="${esc(link.url)}" target="_blank" rel="noopener noreferrer">`
      + '<span class="stop-node" aria-hidden="true"></span>'
      + `<time class="stop-date" datetime="${esc(x.date)}">${esc(d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' }))}</time>`
      + `<strong class="stop-venue">${esc(x.venue)}</strong>`
      + '<span class="stop-meta">'
      + (city ? `<span class="stop-city">${esc(city)}</span>` : '')
      + `<span class="stop-go">${esc(link.label)} <i aria-hidden="true">↗</i></span>`
      + badge
      + '</span>'
      + `<span class="sr"> : ${srOpen(link)}</span></a></li>`;
  }

  // Historique complet + dernière étape : le fil mène à la prochaine date, celle du visiteur
  function historyHTML(historical, venues) {
    const seen = {};
    const stops = historical.map(x => {
      const key = slugKey(x.venue);
      seen[key] = (seen[key] || 0) + 1;
      return stopHTML(x, seen[key], venues);
    });
    stops.push('<li class="stop stop-end">'
      + `<a class="stop-link" href="${BOOKING_MAIL}">`
      + '<span class="stop-node" aria-hidden="true"></span>'
      + '<span class="stop-date">Prochaine étape</span>'
      + '<strong class="stop-venue">Ton événement</strong>'
      + '<span class="stop-meta"><span class="stop-go">Demander un devis ↗</span></span>'
      + '</a></li>');
    return stops.join('\n');
  }

  // Message sous l'agenda. Aucune date à venir : on transforme le vide en invitation à booker
  function note(upcoming) {
    return upcoming.length
      ? { open: false, html: "D'autres dates arrivent" }
      : {
          open: true,
          html: '<span>Prochaines dates en préparation. La suivante peut être la tienne.</span>'
            + `<a class="agenda-cta" href="${BOOKING_MAIL}">Réserver une date ↗</a>`
        };
  }

  /* Décalage horaire de Paris (« +01:00 » l'hiver, « +02:00 » l'été) pour une heure locale donnée */
  function parisOffset(y, m, d, hh, mm) {
    try {
      const probe = new Date(Date.UTC(y, m - 1, d, hh, mm) - 60 * 60000);
      const part = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Paris', timeZoneName: 'longOffset' })
        .formatToParts(probe).find(p => p.type === 'timeZoneName');
      const off = /GMT([+-]\d{2}:\d{2})/.exec((part && part.value) || '');
      return off ? off[1] : '';
    } catch (e) { return ''; }
  }

  /* SEO : les prochaines dates confirmées en données structurées (schema.org/MusicEvent).
     Pré-rendues dans index.html et remises à jour par script.js. */
  function eventsLD(upcoming) {
    const events = upcoming.filter(x => x.status === 'confirmed').map(x => {
      const city = cityName(x.city);
      const hm = /^(\d{1,2})[:h](\d{2})$/.exec(String(x.time || '').trim());
      const [y, m, d] = x.date.split('-').map(Number);
      const ev = {
        '@type': 'MusicEvent',
        name: `AIDN en DJ set - ${x.venue}, ${city}`,
        description: `DJ set d’AIDN, DJ et producteur de Vendée, à ${x.venue} (${city}) : rap, hip-hop, afro, amapiano, shatta, trap, dancehall, hard techno et open format.`,
        startDate: x.date,
        eventStatus: 'https://schema.org/EventScheduled',
        eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
        location: {
          '@type': 'Place',
          name: x.venue,
          address: { '@type': 'PostalAddress', addressLocality: city, addressCountry: 'FR' }
        },
        performer: { '@id': SITE + '#aidn', '@type': 'Person', name: 'AIDN', url: SITE },
        image: SITE + 'assets/og-aidn.jpg',
        url: SITE + '#dates'
      };
      if (hm) {
        const start = Date.UTC(y, m - 1, d, +hm[1], +hm[2]);   // heure locale du lieu
        const iso = t => {
          const u = new Date(t);
          const parts = [u.getUTCFullYear(), u.getUTCMonth() + 1, u.getUTCDate(), u.getUTCHours(), u.getUTCMinutes()];
          return `${parts[0]}-${pad(parts[1])}-${pad(parts[2])}T${pad(parts[3])}:${pad(parts[4])}` + parisOffset(...parts);
        };
        ev.startDate = iso(start);
        const dur = Number(x.duration);
        if (Number.isFinite(dur) && dur > 0) ev.endDate = iso(start + dur * 60000);
      }
      return ev;
    });
    return { '@context': 'https://schema.org', '@graph': events };
  }

  return { SITE, cityName, slugKey, todayParis, split, venueMap, upcomingHTML, historyHTML, note, eventsLD };
});
