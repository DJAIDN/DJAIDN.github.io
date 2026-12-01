/* =========================================================
   script.js — AIDN · homepage (JS vanilla, aucune dépendance)
   ========================================================= */

// Signale au CSS que le JS tourne (sinon les .reveal restent visibles)
document.documentElement.classList.add('js');

document.addEventListener('DOMContentLoaded', () => {
  initLoader();
  initDates();
  initMarquee();
  setTimeout(initMediaWallSlideshow, 0);
  initNavScroll();
  initReveal();
  initPauseOffscreen();
  initPlayer();
  initDownloadGate();
});

/* Bandeau : on duplique le contenu pour une boucle sans coupure
   (le CSS décale la piste de -50%) */
function initMarquee() {
  const track = document.getElementById('track');
  if (track) track.innerHTML += track.innerHTML;
}

/* Mur d'images : toutes les 3 s, une photo est remplacée par une autre de la galerie.
   La nouvelle photo remonte par-dessus l'ancienne avec un bord de papier déchiré (voir .mw-next en CSS). */
function initMediaWallSlideshow() {
  const wall = document.getElementById('galleryTriggerMobile');
  if (!wall || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const cells = [...wall.querySelectorAll('.mw-cell')];
  const photos = [...new Set(
    [...document.querySelectorAll('.gallery-tile.has-img')]
      .map(tile => tile.dataset.src)
      .filter(Boolean)
      .map(src => new URL(src, document.baseURI).href)
  )];
  if (!cells.length || photos.length <= cells.length) return;

  let timer = null;
  let wallIsVisible = false;
  let isChanging = false;

  const stop = () => {
    if (timer === null) return;
    window.clearInterval(timer);
    timer = null;
  };

  const syncTimer = () => {
    if (!wallIsVisible || document.hidden) {
      stop();
    } else if (timer === null) {
      timer = window.setInterval(showRandomPhoto, 3200);
    }
  };

  function showRandomPhoto() {
    if (isChanging) return;

    const displayed = new Set(cells.map(c => new URL(c.querySelector('img').src).href));
    const available = photos.filter(src => !displayed.has(src));
    if (!available.length) return;

    const cell = cells[Math.floor(Math.random() * cells.length)];
    const base = cell.querySelector('img');
    const nextSrc = available[Math.floor(Math.random() * available.length)];
    const preload = new Image();
    isChanging = true;

    preload.onload = () => {
      const next = document.createElement('img');
      next.className = 'mw-next';
      next.alt = '';
      next.decoding = 'async';
      next.src = nextSrc;
      cell.append(next);

      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        base.src = nextSrc;                               // la photo de base prend la place...
        (base.decode ? base.decode() : Promise.resolve())
          .catch(() => {})
          .then(() => { next.remove(); isChanging = false; }); // ...puis on retire le calque sans à-coup
      };
      next.addEventListener('animationend', finish, { once: true });
      window.setTimeout(finish, 1300);                    // filet de sécurité
    };

    preload.onerror = () => {
      console.error(`Impossible de charger la photo du mur d'images : ${nextSrc}`);
      isChanging = false;
    };
    preload.src = nextSrc;
  }

  new IntersectionObserver(([entry]) => {
    wallIsVisible = entry.isIntersecting;
    syncTimer();
  }).observe(wall);
  document.addEventListener('visibilitychange', syncTimer);
}

/* Nav : se compacte + progression du scroll (1 mise à jour max par image) */
function initNavScroll() {
  const nav = document.getElementById('nav');
  if (!nav) return;
  let ticking = false;
  const update = () => {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    nav.classList.toggle('scrolled', window.scrollY > 40);
    nav.style.setProperty('--p', max > 0 ? (window.scrollY / max).toFixed(3) : 0);
    ticking = false;
  };
  update();
  window.addEventListener('scroll', () => {
    if (!ticking) { ticking = true; requestAnimationFrame(update); }
  }, { passive: true });
}

/* Apparition douce des sections au scroll */
function initReveal() {
  const items = document.querySelectorAll('.reveal');
  const io = new IntersectionObserver((entries) => {
    entries.forEach(e => {
      if (!e.isIntersecting) return;
      e.target.classList.add('in');
      io.unobserve(e.target);
    });
  }, { threshold: .15 });
  items.forEach(el => {
    [...el.children].forEach((c, i) => c.style.setProperty('--i', i));
    io.observe(el);
  });
}

/* Lecteur audio : un seul <audio> partagé, un seul titre joué à la fois */
function initPlayer() {
  if (!document.querySelector('.track')) return; // page sans lecteur
  const audio = new Audio();
  audio.preload = 'metadata';
  let current = null;
  const fmt = s => isFinite(s) ? Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0') : '0:00';

  document.querySelectorAll('.track').forEach(track => {
    const btn = track.querySelector('.t-play');
    const seek = track.querySelector('.t-seek');
    const time = track.querySelector('.t-time');
    const src = track.querySelector('.t-dl').getAttribute('href');

    btn.addEventListener('click', () => {
      if (current === track) { audio.paused ? audio.play() : audio.pause(); return; }
      if (current) reset(current);
      current = track;
      audio.src = src;
      audio.play();
    });
    seek.addEventListener('input', () => {
      if (current === track && audio.duration) audio.currentTime = audio.duration * seek.value / 100;
    });
  });

  function reset(t) {
    t.classList.remove('playing');
    t.querySelector('.t-play').textContent = '▶';
    t.querySelector('.t-seek').value = 0;
    t.querySelector('.t-time').textContent = '0:00';
  }
  const ui = () => current && (
    current.classList.toggle('playing', !audio.paused),
    current.querySelector('.t-play').textContent = audio.paused ? '▶' : '❚❚'
  );
  audio.addEventListener('play', ui);
  audio.addEventListener('pause', ui);
  audio.addEventListener('ended', () => current && reset(current));
  audio.addEventListener('timeupdate', () => {
    if (!current || !audio.duration) return;
    current.querySelector('.t-seek').value = audio.currentTime / audio.duration * 100;
    current.querySelector('.t-time').textContent = fmt(audio.currentTime) + ' / ' + fmt(audio.duration);
  });
}

/* Téléchargement : confirmation « DJ uniquement » avant de lancer le fichier */
function initDownloadGate() {
  const dlg = document.getElementById('dlDialog');
  const ok = document.getElementById('dlOk');
  const go = document.getElementById('dlGo');
  if (!dlg || typeof dlg.showModal !== 'function') return; // sans <dialog>, le lien reste direct
  let pending = null;

  document.querySelectorAll('.t-dl').forEach(a => a.addEventListener('click', e => {
    e.preventDefault();
    pending = a;
    ok.checked = false;
    go.disabled = true;
    dlg.showModal();
  }));
  ok.addEventListener('change', () => { go.disabled = !ok.checked; });
  go.addEventListener('click', () => {
    if (!pending) return;
    const l = document.createElement('a');
    l.href = pending.href; l.download = '';
    l.click();
  });
}

/* Pause des animations infinies quand l'élément n'est pas à l'écran */
function initPauseOffscreen() {
  const els = document.querySelectorAll('.marquee, .bio-star, .history-marquee');
  if (!els.length) return;
  const io = new IntersectionObserver(entries => {
    entries.forEach(e => e.target.classList.toggle('is-paused', !e.isIntersecting));
  });
  els.forEach(el => io.observe(el));
}

/* Loader : affiché une seule fois par session (l'état « loading » est posé
   dans le <head> avant le premier rendu). Dure au moins ~1,6 s, reste à 90 %
   tant que la page n'est pas totalement chargée, coupe à 5 s max.
   Sortie animée (~1,2 s) : le hero démarre pendant que le rideau monte. */
function initLoader() {
  const el = document.getElementById('loader');
  const root = document.documentElement;
  if (!el) { root.classList.add('ready'); return; }
  if (!root.classList.contains('loading')) {
    el.remove();
    root.classList.add('ready');
    return;
  }

  const counters = el.querySelectorAll('.ld-n');
  const MIN = 1400, start = performance.now();
  let loaded = document.readyState === 'complete';
  window.addEventListener('load', () => { loaded = true; });

  const paint = p => {
    el.style.setProperty('--p', p.toFixed(3));
    const label = String(Math.round(p * 100)).padStart(3, '0');
    counters.forEach(c => { c.textContent = label; });
  };

  (function tick(now) {
    const t = Math.min((now - start) / MIN, 1);
    const eased = 1 - Math.pow(1 - t, 2);              // démarre vite, termine doucement
    const p = loaded ? eased : Math.min(eased, .9);    // reste à 90 % tant que la page charge
    paint(p);
    if (p < 1 && now - start < 5000) return requestAnimationFrame(tick);

    paint(1);
    el.classList.add('done');                           // le mot passe au rose
    setTimeout(() => el.classList.add('out'), 220);     // les deux volets s'ouvrent
    setTimeout(() => root.classList.add('ready'), 520); // le hero entre pendant l'ouverture
    setTimeout(() => {                                  // fin : on nettoie et on libère le scroll
      root.classList.remove('loading');
      el.remove();
    }, 1300);
    try { sessionStorage.setItem('aidn-seen', '1'); } catch (e) {}
  })(start);
}

/* Dates : lues depuis dates.json (écrit par ARTIST Studio). Le HTML d'une date est
   produit par dates-render.js, partagé avec tools/prerender.js : index.html contient
   déjà les dates pré-rendues (pour Google et les IA qui ne lisent pas le JS), et ce
   script les remet à jour dans le navigateur (date du jour, dernières modifications). */
async function initDates() {
  const list = document.getElementById('dates-list');
  const R = window.AIDNDates;
  if (!list || !R) return;
  const head = document.getElementById('dates-head');
  const note = document.getElementById('dates-note');
  const historyWrap = document.getElementById('dates-history');
  const historyList = document.getElementById('history-list');
  const trail = document.getElementById('history-trail');

  try {
    const res = await fetch('dates.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(res.status);
    const data = await res.json();
    let venues = {};
    try {   // liens des lieux (venues.json) : facultatif, sans lui on retombe sur Google Maps
      const vr = await fetch('venues.json', { cache: 'no-cache' });
      if (vr.ok) venues = R.venueMap(await vr.json());
    } catch (e) { /* ignoré */ }

    const { upcoming, historical } = R.split(data, R.todayParis());
    list.innerHTML = R.upcomingHTML(upcoming, venues);
    if (head) head.hidden = !upcoming.length;
    const n = R.note(upcoming);
    note.innerHTML = n.html;
    note.classList.toggle('is-open', n.open);
    const ld = document.getElementById('events-ld');
    if (ld) ld.textContent = JSON.stringify(R.eventsLD(upcoming));
    if (historyList && historyWrap) {
      historyList.innerHTML = historical.length ? R.historyHTML(historical, venues) : '';
      historyWrap.hidden = !historical.length;
    }
  } catch (err) {
    console.error('Dates : chargement impossible', err);
    // Les dates pré-rendues restent affichées ; sans elles, on prévient le visiteur
    const prerendered = list.children.length || (historyWrap && !historyWrap.hidden);
    if (!prerendered) note.textContent = 'Dates momentanément indisponibles. Contacte-moi pour connaître mes disponibilités.';
  }

  // Historique : frise verticale animée. Bloc isolé : un souci de la frise ne masque jamais les dates.
  if (historyWrap && !historyWrap.hidden) try {
    initTrail(trail);
  } catch (e) {
    console.error('Historique des dates : affichage impossible', e);
    trail?.classList.add('is-static');
    historyList.querySelectorAll('.stop').forEach(li => li.classList.add('is-lit'));
  }
}

/* Frise de l'historique : le fil néon suit le scroll (doigt ou molette) et allume
   chaque lieu quand sa pastille passe la ligne de lecture, placée à 62 % de l'écran.
   Réversible : en remontant, les lieux se rééteignent. Calcul limité à 1 fois par image,
   et uniquement quand la frise est à l'écran. Mouvement réduit : tout est allumé d'emblée. */
function initTrail(trail) {
  if (!trail) return;
  const stops = [...trail.querySelectorAll('.stop')];
  if (!stops.length) return;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  let nodeY = [], height = 0, ticking = false, active = false;

  const measure = () => {
    const box = trail.getBoundingClientRect();
    height = box.height;
    nodeY = stops.map(s => {
      const n = s.querySelector('.stop-node').getBoundingClientRect();
      return n.top + n.height / 2 - box.top;
    });
    trail.style.setProperty('--h', height.toFixed(1));
  };

  const update = () => {
    ticking = false;
    if (reduce.matches) {
      trail.classList.add('is-static');
      trail.style.setProperty('--p', 1);
      stops.forEach(s => s.classList.add('is-lit'));
      return;
    }
    trail.classList.remove('is-static');
    const top = trail.getBoundingClientRect().top;
    const reach = Math.min(Math.max(window.innerHeight * 0.62 - top, 0), height);
    trail.style.setProperty('--p', height ? (reach / height).toFixed(4) : 0);
    let current = -1;
    stops.forEach((s, i) => {
      const lit = reach >= nodeY[i];
      s.classList.toggle('is-lit', lit);
      if (lit) current = i;
    });
    stops.forEach((s, i) => s.classList.toggle('is-current', i === current));
  };

  const schedule = () => {
    if (active && !ticking) { ticking = true; requestAnimationFrame(update); }
  };

  measure();
  update();
  trail.classList.add('is-ready');
  new IntersectionObserver(([e]) => { active = e.isIntersecting; if (active) schedule(); },
    { rootMargin: '20% 0px' }).observe(trail);
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', () => { measure(); schedule(); });
  if (document.fonts) document.fonts.ready.then(() => { measure(); schedule(); });
  reduce.addEventListener && reduce.addEventListener('change', () => { measure(); update(); });
}
