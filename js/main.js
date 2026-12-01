/* Muhammadh Hassan — portfolio interactions
   Smooth scroll (Lenis) + scroll-driven story (GSAP ScrollTrigger).
   Everything degrades to a plain, readable page if a library fails to load
   or the visitor prefers reduced motion. */
(() => {
  'use strict';

  const root = document.documentElement;
  const $ = (s, c = document) => c.querySelector(s);
  const $$ = (s, c = document) => Array.from(c.querySelectorAll(s));

  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const finePointer = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const hasGSAP = !!(window.gsap && window.ScrollTrigger);
  const animate = hasGSAP && !reduced;

  let lenis = null;
  let velocity = 0;
  let scrollDir = 1;

  /* ---------------- Theme ---------------- */
  const themeBtn = $('.theme');
  const themeText = $('.theme__text');
  const themeMeta = $('meta[name="theme-color"]');

  function paintThemeUI() {
    const t = root.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    if (themeText) themeText.textContent = t === 'dark' ? 'Dark' : 'Light';
    if (themeBtn) themeBtn.setAttribute('aria-label', `Switch to ${t === 'dark' ? 'light' : 'dark'} theme`);
    if (themeMeta) themeMeta.setAttribute('content', t === 'dark' ? '#0A0A0C' : '#F1EEE6');
  }

  function setTheme(next, ev) {
    const apply = () => {
      root.setAttribute('data-theme', next);
      try { localStorage.setItem('mh-theme', next); } catch (e) {}
      paintThemeUI();
    };
    if (!document.startViewTransition || reduced) { apply(); return; }
    const x = ev && ev.clientX ? ev.clientX : innerWidth - 60;
    const y = ev && ev.clientY ? ev.clientY : 40;
    const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    const vt = document.startViewTransition(apply);
    vt.ready.then(() => {
      root.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
        { duration: 750, easing: 'cubic-bezier(.7,0,.2,1)', pseudoElement: '::view-transition-new(root)' }
      );
    }).catch(() => {});
  }

  if (themeBtn) {
    themeBtn.addEventListener('click', (e) => {
      setTheme(root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark', e);
      Sound.play('pop');
    });
  }
  paintThemeUI();

  /* ---------------- Sound (opt-in) ----------------
     Off by default. It only ever starts after the visitor chooses it — on the entry
     screen or with the nav toggle — which is also what browsers require.
     Everything is synthesised with the Web Audio API, so there are no audio files.
     All of it is deliberately very quiet:
       hum      a steady, continuous low hum in the background
       welcome  a gentle start-up chime (soft pad + four rising glass notes) on "Enter with sound"
       flip / unflip, tick (chapter change), blip (hover), pop (theme switch)        */
  const Sound = (() => {
    const SILENT_TEST = /[?&]silent(=|&|$)/.test(location.search); // builds everything but mutes the speakers
    const HUM_LEVEL = 0.04;
    const btn = $('.sound');
    const txt = $('.sound__text');

    let ctx = null, master = null, fx = null, hum = null, analyser = null, noiseBuf = null;
    let on = false;

    function paint() {
      root.classList.toggle('sound-on', on);
      if (btn) {
        btn.setAttribute('aria-pressed', String(on));
        btn.setAttribute('aria-label', on ? 'Turn sound off' : 'Turn sound on');
      }
      if (txt) txt.textContent = on ? 'Sound on' : 'Sound off';
    }
    function remember(v) { try { localStorage.setItem('mh-sound', v ? 'on' : 'off'); } catch (e) {} }
    function preferred() { try { return localStorage.getItem('mh-sound'); } catch (e) { return null; } }

    /* ---- building blocks (work on a live or an offline context) ---- */
    function makeNoise(ac) {
      const len = Math.floor(ac.sampleRate * 2);
      const b = ac.createBuffer(1, len, ac.sampleRate);
      const d = b.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      return b;
    }

    function envelope(ac, dest, t, peak, attack, release) {
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + attack + release);
      g.connect(dest);
      return g;
    }

    function tone(ac, dest, t, o) {
      const attack = o.attack || 0.005, release = o.release || 0.15;
      const osc = ac.createOscillator();
      osc.type = o.type || 'sine';
      osc.frequency.setValueAtTime(o.f, t);
      if (o.f2) osc.frequency.exponentialRampToValueAtTime(o.f2, t + attack + release);
      osc.connect(envelope(ac, dest, t, o.peak, attack, release));
      osc.start(t);
      osc.stop(t + attack + release + 0.05);
    }

    function sweep(ac, dest, nbuf, t, o) {
      const src = ac.createBufferSource();
      src.buffer = nbuf;
      src.loop = true;
      const bp = ac.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = o.q || 1.2;
      bp.frequency.setValueAtTime(o.from, t);
      bp.frequency.exponentialRampToValueAtTime(o.to, t + o.dur);
      src.connect(bp);
      bp.connect(envelope(ac, dest, t, o.peak, o.dur * 0.4, o.dur * 0.6));
      src.start(t);
      src.stop(t + o.dur + 0.1);
    }

    // A steady, continuous hum: one low note (A) with its fifth (E), rounded off by a low-pass
    // filter. The second A is detuned by a hair so the tone feels alive without pulsing.
    function makeHum(ac, dest) {
      const gain = ac.createGain();
      gain.gain.value = 0;
      const filter = ac.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 380;
      filter.Q.value = 0.5;
      filter.connect(gain);
      gain.connect(dest);
      [[55, 'sine', 0.5], [110, 'triangle', 0.36], [110.1, 'triangle', 0.3],
       [164.81, 'sine', 0.2], [220, 'sine', 0.1]].forEach((v) => {
        const osc = ac.createOscillator();
        osc.type = v[1];
        osc.frequency.value = v[0];
        const g = ac.createGain();
        g.gain.value = v[2];
        osc.connect(g);
        g.connect(filter);
        osc.start();
      });
      return { gain, filter };
    }

    const FX = {
      tick(ac, d, n, t) {
        tone(ac, d, t, { f: 660, peak: 0.035, release: 0.12 });
        tone(ac, d, t + 0.05, { f: 990, peak: 0.025, release: 0.18 });
      },
      blip(ac, d, n, t) { tone(ac, d, t, { f: 520, peak: 0.016, release: 0.06 }); },
      pop(ac, d, n, t) { tone(ac, d, t, { f: 320, f2: 170, peak: 0.05, release: 0.1 }); },
      flip(ac, d, n, t) { sweep(ac, d, n, t, { from: 320, to: 2600, dur: 0.38, peak: 0.24 }); },
      unflip(ac, d, n, t) { sweep(ac, d, n, t, { from: 2200, to: 300, dur: 0.32, peak: 0.1 }); },
      // Start-up chime: a warm pad swells underneath while four glassy notes rise and ring out.
      welcome(ac, d, n, t) {
        tone(ac, d, t, { f: 220, peak: 0.022, attack: 0.7, release: 3.2 });      // A3 pad
        tone(ac, d, t, { f: 329.63, peak: 0.018, attack: 0.9, release: 3.0 });   // E4 pad
        [[659.25, 0.25, 0.032], [880, 0.55, 0.028], [1108.73, 0.85, 0.024], [1318.51, 1.25, 0.022]].forEach((v) => {
          tone(ac, d, t + v[1], { f: v[0], peak: v[2], attack: 0.03, release: 2.4 });        // E5, A5, C#6, E6
          tone(ac, d, t + v[1], { f: v[0] * 2, peak: 0.005, attack: 0.03, release: 1.2 });   // faint shimmer above each
        });
      }
    };

    /* ---- live graph: [hum + effects] -> master -> limiter -> speakers ---- */
    function build() {
      if (ctx) return true;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      noiseBuf = makeNoise(ctx);
      master = ctx.createGain();
      master.gain.value = 0;
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -14;
      limiter.knee.value = 10;
      limiter.ratio.value = 8;
      limiter.attack.value = 0.005;
      limiter.release.value = 0.25;
      // the compressor adds its own make-up gain (about +6 dB here), so trim it back out
      const trim = ctx.createGain();
      trim.gain.value = 0.52;
      analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      const out = ctx.createGain();
      out.gain.value = SILENT_TEST ? 0 : 1;
      master.connect(limiter);
      limiter.connect(trim);
      trim.connect(analyser);
      analyser.connect(out);
      out.connect(ctx.destination);
      fx = ctx.createGain();
      fx.gain.value = 1;
      fx.connect(master);
      hum = makeHum(ctx, master);
      return true;
    }

    function ramp(param, to, seconds) {
      const t = ctx.currentTime;
      param.cancelScheduledValues(t);
      param.setValueAtTime(param.value, t);
      param.linearRampToValueAtTime(to, t + seconds);
    }

    // Must be called from inside a click / tap / key handler.
    function enable(withWelcome) {
      if (!build()) return;
      on = true;
      remember(true);
      paint();
      if (ctx.state === 'suspended') ctx.resume();
      ramp(master.gain, 1, 0.5);
      ramp(hum.gain.gain, HUM_LEVEL, withWelcome ? 5 : 2.5);
      if (withWelcome) FX.welcome(ctx, fx, noiseBuf, ctx.currentTime + 0.05);
    }

    function disable() {
      on = false;
      remember(false);
      paint();
      if (!ctx) return;
      ramp(master.gain, 0, 0.4);
      setTimeout(() => { if (!on && ctx.state === 'running') ctx.suspend(); }, 650);
    }

    function play(name) {
      if (!on || !ctx || ctx.state !== 'running' || !FX[name]) return;
      FX[name](ctx, fx, noiseBuf, ctx.currentTime + 0.01);
    }

    if (btn) btn.addEventListener('click', () => { if (on) disable(); else enable(false); });
    document.addEventListener('visibilitychange', () => {
      if (!ctx) return;
      if (document.hidden) ctx.suspend();
      else if (on) ctx.resume();
    });
    paint();

    /* ---- test hooks: measure loudness without making a sound ---- */
    async function offline(name, seconds) {
      const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      const secs = seconds || 3;
      const ac = new OAC(1, Math.floor(44100 * secs), 44100);
      const n = makeNoise(ac);
      if (name === 'hum') makeHum(ac, ac.destination).gain.gain.value = HUM_LEVEL;
      else FX[name](ac, ac.destination, n, 0.02);
      const d = (await ac.startRendering()).getChannelData(0);
      let peak = 0, sum = 0;
      for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > peak) peak = a; sum += d[i] * d[i]; }
      return { peak: +peak.toFixed(3), rms: +Math.sqrt(sum / d.length).toFixed(4) };
    }
    function status() {
      let rms = 0;
      if (analyser) {
        const d = new Float32Array(analyser.fftSize);
        analyser.getFloatTimeDomainData(d);
        let s = 0;
        for (let i = 0; i < d.length; i++) s += d[i] * d[i];
        rms = Math.sqrt(s / d.length);
      }
      return { on, context: ctx ? ctx.state : 'none', rms: +rms.toFixed(4), mutedForTest: SILENT_TEST };
    }
    window.__mhSound = { offline, status };

    return { enable, disable, play, remember, preferred, isOn: () => on };
  })();

  /* ---------------- Text helpers ---------------- */
  function splitChars(el) {
    const text = el.textContent;
    el.textContent = '';
    for (const ch of text) {
      const s = document.createElement('span');
      s.className = 'char';
      s.textContent = ch === ' ' ? ' ' : ch;
      el.appendChild(s);
    }
  }

  // Wraps every word in <span class="{cls}"><span class="{cls}i">word</span></span>, keeping nested tags.
  function splitWords(el, cls) {
    const walk = (node) => {
      Array.from(node.childNodes).forEach((n) => {
        if (n.nodeType === 3) {
          const frag = document.createDocumentFragment();
          n.textContent.split(/(\s+)/).forEach((tok) => {
            if (!tok) return;
            if (/^\s+$/.test(tok)) { frag.appendChild(document.createTextNode(' ')); return; }
            const w = document.createElement('span');
            w.className = cls;
            const i = document.createElement('span');
            i.className = cls + 'i';
            i.textContent = tok;
            w.appendChild(i);
            frag.appendChild(w);
          });
          n.replaceWith(frag);
        } else if (n.nodeType === 1) {
          walk(n);
        }
      });
    };
    walk(el);
    return $$('.' + cls + 'i', el);
  }

  // Scales a line of text so it spans the full width of its box.
  function fitAll() {
    $$('[data-fit]').forEach((el) => {
      if (el.closest('.hero__lines--outline')) return; // synced from the solid copy below
      const inner = el.firstElementChild;
      if (!inner) return;
      el.style.fontSize = '100px';
      const w = inner.getBoundingClientRect().width;
      const target = el.getBoundingClientRect().width;
      if (w > 0 && target > 0) el.style.fontSize = ((100 * target) / w).toFixed(3) + 'px';
    });
    // the outline copy of the name must match the solid copy exactly
    const solid = $$('.hero__lines--solid [data-fit]');
    $$('.hero__lines--outline [data-fit]').forEach((el, i) => {
      if (solid[i]) el.style.fontSize = solid[i].style.fontSize;
    });
    fitSkills();
  }

  // Strength rows: shrink the names together until the longest one ("Problem solving")
  // fits its column, leaving room for the slide-right on hover. Keeps every row the same size.
  function fitSkills() {
    const list = $('.skills');
    if (!list) return;
    list.style.removeProperty('--skill-fs');
    if (!matchMedia('(min-width: 900px)').matches) return; // small screens wrap instead
    const names = $$('.skill__name', list);
    if (!names.length) return;
    const hoverShift = innerWidth * 0.016;
    let ratio = 1;
    names.forEach((n) => {
      const avail = n.clientWidth - hoverShift - 8;
      const need = n.scrollWidth;
      if (avail > 0 && need > 0) ratio = Math.min(ratio, avail / need);
    });
    if (ratio < 1) {
      const base = parseFloat(getComputedStyle(names[0]).fontSize);
      list.style.setProperty('--skill-fs', (base * ratio).toFixed(2) + 'px');
    }
  }

  /* ---------------- Static DOM prep ---------------- */
  function buildMarquees() {
    $$('.marquee').forEach((m) => {
      const track = $('.marquee__track', m);
      const items = (m.dataset.items || '').split('|').filter(Boolean);
      if (!track || !items.length) return;
      const set = items.map((t) => `<span class="marquee__item">${t}</span>`).join('');
      track.innerHTML = set.repeat(8); // two identical halves of 4 sets each
    });
  }

  function prepHero() {
    $$('[data-chars]').forEach(splitChars);
    const solid = $('.hero__lines--solid');
    if (solid) {
      const outline = document.createElement('div');
      outline.className = solid.className.replace('hero__lines--solid', 'hero__lines--outline');
      outline.setAttribute('aria-hidden', 'true');
      outline.dataset.depth = solid.dataset.depth || '0';
      outline.innerHTML = solid.innerHTML;
      const sr = $('.sr', outline);
      if (sr) sr.remove();
      solid.parentElement.appendChild(outline);
    }
  }

  function buildRail(sections) {
    const list = $('.rail__list');
    if (!list) return [];
    list.innerHTML = sections.map((s) => `<li>${s.dataset.chapter}</li>`).join('');
    return $$('li', list);
  }

  function killLoader() {
    const l = $('.loader');
    if (l) l.remove();
    root.classList.remove('is-loading');
  }

  /* ---------------- Boot ---------------- */
  buildMarquees();
  prepHero();
  fitAll();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitAll);
  if ('ResizeObserver' in window) {
    // refit whenever the available width changes (resize, scrollbar appearing, …)
    let lastW = 0;
    const ro = new ResizeObserver((entries) => {
      const w = Math.round(entries[0].contentRect.width);
      if (w !== lastW) { lastW = w; fitAll(); }
    });
    const heroName = $('.hero__name');
    if (heroName) ro.observe(heroName);
  }
  // keep the strength names fitted the moment the window size changes
  addEventListener('resize', fitSkills);

  const sections = $$('[data-chapter]');
  const railItems = buildRail(sections);
  const nav = $('.nav');
  const rail = $('.rail');
  const chNo = $('.nav__chapter-no');
  const chName = $('.nav__chapter-name');
  let currentChapter = -1;

  function setChapter(i) {
    if (i === currentChapter || !sections[i]) return;
    if (currentChapter !== -1) Sound.play('tick'); // not on the very first paint
    currentChapter = i;
    const sec = sections[i];
    railItems.forEach((li, n) => li.classList.toggle('is-active', n === i));
    if (rail) rail.dataset.tone = sec.dataset.tone || 'base';
    if (!chNo || !chName) return;
    const swap = () => {
      chNo.textContent = 'CH.' + sec.dataset.chapter;
      chName.textContent = sec.dataset.name || '';
    };
    if (!animate) { swap(); return; }
    gsap.killTweensOf([chNo, chName]);
    gsap.to([chNo, chName], {
      yPercent: -120, duration: .25, ease: 'power2.in', stagger: .04,
      onComplete() {
        swap();
        gsap.fromTo([chNo, chName], { yPercent: 120 }, { yPercent: 0, duration: .5, ease: 'expo.out', stagger: .04 });
      }
    });
  }

  /* ---------------- Portrait card flip ----------------
     Desktop (mouse): flips while the cursor is over the card.
     Touch screens:   flips by itself once you start scrolling, flips back at the top,
                      and a tap toggles it too.
     Keyboard:        Enter / Space toggles; it flips back when focus leaves.
     Every route sets the same .is-flipped class; CSS does the turning. */
  (function initFlip() {
    const card = $('.hero__card');
    if (!card) return;
    const hoverMQ = matchMedia('(hover: hover) and (pointer: fine)'); // read live: the device mode can change
    const isFlipped = () => card.classList.contains('is-flipped');
    const set = (on) => {
      if (on === isFlipped()) return;
      card.classList.toggle('is-flipped', on);
      card.setAttribute('aria-pressed', String(on));
      Sound.play(on ? 'flip' : 'unflip');
    };

    // Hover. The card only flips back after the cursor has stayed off it for a moment,
    // so brushing the edge (or the card drifting slightly under the cursor) cannot make it flicker.
    let leaveTimer = 0;
    card.addEventListener('pointerenter', (e) => {
      if (e.pointerType !== 'mouse' || !hoverMQ.matches) return;
      clearTimeout(leaveTimer);
      set(true);
    });
    card.addEventListener('pointerleave', (e) => {
      if (e.pointerType !== 'mouse' || !hoverMQ.matches) return;
      clearTimeout(leaveTimer);
      leaveTimer = setTimeout(() => set(false), 180);
    });

    card.addEventListener('click', () => { if (!hoverMQ.matches) set(!isFlipped()); });
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); set(!isFlipped()); }
    });
    card.addEventListener('blur', () => { if (hoverMQ.matches && !card.matches(':hover')) set(false); });

    // Scroll-driven flip for touch screens. It acts only when the threshold is crossed,
    // so a manual tap in between is not immediately undone.
    let past = false;
    addEventListener('scroll', () => {
      if (hoverMQ.matches || root.classList.contains('is-loading')) return;
      const now = (window.scrollY || root.scrollTop || 0) > innerHeight * 0.07;
      if (now !== past) { past = now; set(now); }
    }, { passive: true });
  })();

  /* ---------------- No-motion fallback ---------------- */
  if (!animate) {
    killLoader();
    addEventListener('resize', fitAll);
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((entries) => {
        entries.forEach((en) => {
          if (!en.isIntersecting) return;
          const i = sections.indexOf(en.target);
          setChapter(i);
          if (nav) nav.dataset.tone = en.target.dataset.tone || 'base';
        });
      }, { rootMargin: '-45% 0px -45% 0px' });
      sections.forEach((s) => io.observe(s));
    }
    return;
  }

  /* =========================================================
     Motion
     ========================================================= */
  gsap.registerPlugin(ScrollTrigger);
  root.classList.add('is-loading', 'motion');

  /* ---------- Smooth scroll ---------- */
  if (window.Lenis) {
    lenis = new Lenis({ lerp: 0.085, smoothWheel: true });
    lenis.on('scroll', (e) => {
      velocity = e.velocity || 0;
      if (Math.abs(velocity) > 0.01) scrollDir = velocity > 0 ? 1 : -1;
      ScrollTrigger.update();
    });
    gsap.ticker.add((t) => lenis.raf(t * 1000));
    gsap.ticker.lagSmoothing(0);
    lenis.stop();
  } else {
    ScrollTrigger.create({
      start: 0, end: 'max',
      onUpdate(self) {
        velocity = self.getVelocity() / 60;
        if (Math.abs(velocity) > 0.01) scrollDir = velocity > 0 ? 1 : -1;
      }
    });
  }

  $$('a[href^="#"]').forEach((a) => {
    a.addEventListener('click', (e) => {
      const id = a.getAttribute('href');
      if (!id || id === '#') return;
      const el = id === '#top' ? null : $(id);
      if (id !== '#top' && !el) return;
      e.preventDefault();
      const target = el ? (el.closest('.pin-spacer') || el) : 0;
      if (lenis) lenis.scrollTo(target, { duration: 1.6 });
      else if (el) target.scrollIntoView({ behavior: 'smooth' });
      else scrollTo({ top: 0, behavior: 'smooth' });
    });
  });

  /* ---------- Story: pinned horizontal chapters ---------- */
  function initStory() {
    const sec = $('.story');
    const track = $('.story__track');
    if (!sec || !track) return;
    const bar = $('.story__bar i');
    const now = $('#storyNow');
    const chapters = $$('.panel:not(.panel--intro):not(.panel--outro)', track);
    const mm = gsap.matchMedia();

    mm.add('(min-width: 900px)', () => {
      const dist = () => Math.max(0, track.scrollWidth - innerWidth);

      const tween = gsap.to(track, {
        x: () => -dist(),
        ease: 'none',
        // runs as the (smoothed) track actually moves, so the HUD matches what is on screen
        onUpdate() {
          if (bar) bar.style.transform = `scaleX(${this.progress().toFixed(4)})`;
          if (now && chapters.length) {
            const mid = innerWidth / 2;
            let idx = 0;
            chapters.forEach((p, i) => { if (p.getBoundingClientRect().left < mid) idx = i; });
            const txt = String(idx + 1).padStart(2, '0');
            if (now.textContent !== txt) now.textContent = txt;
          }
        },
        scrollTrigger: {
          trigger: sec,
          start: 'top top',
          end: () => '+=' + dist(),
          pin: true,
          scrub: 0.6,
          anticipatePin: 1,
          invalidateOnRefresh: true,
          refreshPriority: 10
        }
      });

      $$('.panel', track).forEach((p) => {
        const num = $('.panel__num', p);
        const icon = $('.panel__icon', p);
        const big = $('.panel__big', p);
        const st = (extra) => Object.assign({ trigger: p, containerAnimation: tween, start: 'left right', end: 'right left', scrub: true }, extra);
        if (num) gsap.fromTo(num, { xPercent: 32 }, { xPercent: -32, ease: 'none', scrollTrigger: st() });
        if (icon) gsap.fromTo(icon, { rotate: -50 }, { rotate: 50, ease: 'none', scrollTrigger: st() });
        if (big && !p.classList.contains('panel--intro')) gsap.fromTo(big, { xPercent: 14 }, { xPercent: -6, ease: 'none', scrollTrigger: st() });
        const bits = $$('.panel__body > *', p);
        if (bits.length) {
          gsap.from(bits, {
            y: 60, opacity: 0, duration: 1, ease: 'expo.out', stagger: 0.09,
            scrollTrigger: { trigger: p, containerAnimation: tween, start: 'left 72%', toggleActions: 'play none none reverse' }
          });
        }
      });

      return () => { gsap.set(track, { clearProps: 'transform' }); };
    });

    mm.add('(max-width: 899px)', () => {
      $$('.panel', track).forEach((p) => {
        const bits = $$('.panel__body > *, .panel__big, .panel__icon', p);
        if (bits.length) gsap.from(bits, { y: 50, opacity: 0, duration: 1, ease: 'expo.out', stagger: 0.08, scrollTrigger: { trigger: p, start: 'top 75%' } });
        const num = $('.panel__num', p);
        if (num) gsap.fromTo(num, { yPercent: 20 }, { yPercent: -20, ease: 'none', scrollTrigger: { trigger: p, start: 'top bottom', end: 'bottom top', scrub: true } });
      });
    });
  }

  /* ---------- Hero ---------- */
  function initHero() {
    const hero = $('.hero');
    if (!hero) return;
    const lines = $$('.hero__lines', hero);
    const card = $('.hero__card', hero);
    const st = { trigger: hero, start: 'top top', end: 'bottom top', scrub: true };

    gsap.to(lines, { yPercent: 34, ease: 'none', scrollTrigger: st });
    if (card) gsap.to(card, { yPercent: -26, rotation: 9, ease: 'none', scrollTrigger: st });
    // the portrait drifts a little inside its card for extra depth
    const portrait = $('.hero__img', hero);
    if (portrait) gsap.to(portrait, { yPercent: 7, ease: 'none', scrollTrigger: st });
    gsap.to('.hero__foot', { yPercent: -60, opacity: 0, ease: 'none', scrollTrigger: { trigger: hero, start: 'top top', end: '45% top', scrub: true } });

    if (finePointer) {
      const layers = $$('[data-depth]', hero).map((el) => ({
        d: parseFloat(el.dataset.depth) || 0,
        x: gsap.quickTo(el, 'x', { duration: 1, ease: 'power3.out' }),
        y: gsap.quickTo(el, 'y', { duration: 1, ease: 'power3.out' })
      }));
      hero.addEventListener('mousemove', (e) => {
        const nx = e.clientX / innerWidth - 0.5;
        const ny = e.clientY / innerHeight - 0.5;
        layers.forEach((l) => { l.x(nx * l.d * innerWidth); l.y(ny * l.d * innerHeight); });
      });
    }
  }

  function heroIntro() {
    const tl = gsap.timeline({ defaults: { ease: 'expo.out' } });
    // solid + outline copies get identical tweens so they stay locked together
    ['.hero__lines--solid', '.hero__lines--outline'].forEach((layer) => {
      tl.from(`${layer} .hero__line--1 .char`, { yPercent: 112, duration: 1.3, stagger: 0.035 }, 0)
        .from(`${layer} .hero__line--2 .char`, { yPercent: 112, duration: 1.3, stagger: 0.045 }, 0.12);
    });
    // clip-path is cleared afterwards: leaving it on would flatten the 3D card flip
    tl.from('.hero__card-in', { clipPath: 'inset(100% 0% 0% 0% round 28px)', yPercent: 18, rotation: -10, duration: 1.5, clearProps: 'clipPath' }, 0.2)
      .from('.hero__foot > *', { y: 36, opacity: 0, duration: 1.1, stagger: 0.08 }, 0.7)
      .from('.nav > *', { y: -30, opacity: 0, duration: 1, stagger: 0.07 }, 0.55)
      .from('.rail, .draft', { opacity: 0, duration: 1 }, 1);
    return tl;
  }

  /* ---------- Marquees (speed follows scroll) ---------- */
  function initMarquees() {
    const tracks = $$('.marquee').map((m) => {
      const track = $('.marquee__track', m);
      return { track, dir: parseFloat(m.dataset.dir) || 1, x: 0, half: track.scrollWidth / 2 };
    });
    const measure = () => tracks.forEach((t) => { t.half = t.track.scrollWidth / 2; });
    ScrollTrigger.addEventListener('refresh', measure);
    gsap.ticker.add((time, dt) => {
      const f = Math.min(dt, 50) / 16.67;
      const speed = (1.1 + Math.min(Math.abs(velocity), 60) * 0.55) * scrollDir * f;
      tracks.forEach((t) => {
        if (!t.half) return;
        t.x -= speed * t.dir;
        if (t.x <= -t.half) t.x += t.half;
        if (t.x > 0) t.x -= t.half;
        t.track.style.transform = `translate3d(${t.x.toFixed(2)}px,0,0)`;
      });
    });
  }

  /* ---------- Section reveals ---------- */
  function initReveals() {
    // Headline words rise out of a mask
    $$('[data-split]').forEach((el) => {
      const words = splitWords(el, 'w');
      gsap.from(words, {
        yPercent: 118, duration: 1.2, ease: 'expo.out', stagger: 0.07,
        scrollTrigger: { trigger: el, start: 'top 90%' }
      });
    });

    // Prologue: words fill in as you scroll
    $$('[data-words]').forEach((el) => {
      splitWords(el, 'pw');
      const words = $$('.pw', el);
      gsap.fromTo(words, { opacity: 0.13 }, {
        opacity: 1, ease: 'none', stagger: 0.1,
        scrollTrigger: { trigger: el, start: 'top 78%', end: 'bottom 48%', scrub: 0.4 }
      });
    });

    $$('[data-reveal]').forEach((el, i) => {
      gsap.from(el, {
        y: 50, opacity: 0, duration: 1.1, ease: 'expo.out', delay: (i % 4) * 0.07,
        scrollTrigger: { trigger: el, start: 'top 92%' }
      });
    });

    $$('.sec-head').forEach((el) => {
      const rule = $('i', el);
      if (rule) gsap.from(rule, { scaleX: 0, transformOrigin: 'left center', duration: 1.4, ease: 'expo.out', scrollTrigger: { trigger: el, start: 'top 92%' } });
    });

    // Skill rows: the reveal itself is a CSS transition; JS only flips the class
    $$('.skill').forEach((row) => {
      ScrollTrigger.create({
        trigger: row, start: 'top 92%', once: true,
        onEnter() {
          row.classList.add('is-in');
          setTimeout(() => row.classList.add('is-done'), 1200);
        }
      });
    });

    $$('.tile__media').forEach((m) => {
      gsap.from(m, { clipPath: 'inset(100% 0% 0% 0%)', duration: 1.4, ease: 'expo.out', scrollTrigger: { trigger: m, start: 'top 90%' } });
    });

    // Generic parallax
    $$('[data-speed]').forEach((el) => {
      const s = parseFloat(el.dataset.speed) || 0;
      gsap.fromTo(el, { y: () => s * innerHeight * 0.5 }, {
        y: () => -s * innerHeight * 0.5, ease: 'none',
        scrollTrigger: { trigger: el, start: 'top bottom', end: 'bottom top', scrub: true, invalidateOnRefresh: true }
      });
    });

    // Number counters (only for stats that have real values)
    $$('[data-count]').forEach((el) => {
      const end = parseFloat(el.dataset.count) || 0;
      const o = { v: 0 };
      ScrollTrigger.create({
        trigger: el, start: 'top 88%', once: true,
        onEnter() {
          gsap.to(o, { v: end, duration: 2, ease: 'power3.out', onUpdate() { el.textContent = String(Math.round(o.v)).padStart(2, '0'); } });
        }
      });
    });

    // Contact: the big button drifts in, footer wordmark slides up
    const cta = $('.cta');
    if (cta) gsap.from(cta, { scale: 0, rotation: -40, duration: 1.4, ease: 'expo.out', scrollTrigger: { trigger: cta, start: 'top 95%' } });
    const mark = $('.footer__mark .fit__inner');
    if (mark) gsap.from(mark, { yPercent: 60, ease: 'none', scrollTrigger: { trigger: '.footer', start: 'top bottom', end: 'bottom bottom', scrub: true } });
  }

  /* ---------- Chapter tracking ---------- */
  function initChapters() {
    sections.forEach((sec, i) => {
      ScrollTrigger.create({
        trigger: sec, start: 'top center', end: 'bottom center',
        onToggle(self) { if (self.isActive) setChapter(i); }
      });
      ScrollTrigger.create({
        trigger: sec, start: 'top 40px', end: 'bottom 40px',
        onToggle(self) { if (self.isActive && nav) nav.dataset.tone = sec.dataset.tone || 'base'; }
      });
    });
    const fill = $('.rail__line i');
    if (fill) ScrollTrigger.create({ start: 0, end: 'max', onUpdate(self) { fill.style.transform = `scaleY(${self.progress.toFixed(4)})`; } });
    if (nav) ScrollTrigger.create({ start: 60, end: 'max', onToggle(self) { nav.classList.toggle('is-scrolled', self.isActive); } });
    setChapter(0);
  }

  /* ---------- Cursor + magnetic ---------- */
  function initPointer() {
    if (!finePointer) return;
    const cur = $('.cursor');
    const label = $('.cursor__label');
    if (cur) {
      root.classList.add('has-cursor');
      const x = gsap.quickTo(cur, 'x', { duration: 0.35, ease: 'power3.out' });
      const y = gsap.quickTo(cur, 'y', { duration: 0.35, ease: 'power3.out' });
      addEventListener('mousemove', (e) => {
        x(e.clientX); y(e.clientY);
        cur.classList.add('is-on');
        const t = e.target instanceof Element ? e.target : null;
        const lab = t && t.closest('[data-cursor]');
        const link = t && t.closest('a, button, [role="button"]');
        cur.classList.toggle('is-label', !!lab);
        cur.classList.toggle('is-link', !lab && !!link);
        cur.classList.toggle('on-accent', !!(t && t.closest('.tone-accent, .skill, .hero__card')));
        if (lab && label && label.textContent !== lab.dataset.cursor) label.textContent = lab.dataset.cursor;
      }, { passive: true });
      document.addEventListener('mouseleave', () => cur.classList.remove('is-on'));
    }

    // quiet hover blips (only audible when the visitor has sound on)
    $$('.skill, .cta, .tile, .nav__links a').forEach((el) => {
      el.addEventListener('mouseenter', () => Sound.play('blip'));
    });

    $$('[data-magnetic]').forEach((el) => {
      const mx = gsap.quickTo(el, 'x', { duration: 0.6, ease: 'power3.out' });
      const my = gsap.quickTo(el, 'y', { duration: 0.6, ease: 'power3.out' });
      el.addEventListener('mousemove', (e) => {
        const r = el.getBoundingClientRect();
        mx((e.clientX - (r.left + r.width / 2)) * 0.32);
        my((e.clientY - (r.top + r.height / 2)) * 0.32);
      });
      el.addEventListener('mouseleave', () => {
        gsap.to(el, { x: 0, y: 0, duration: 1.1, ease: 'elastic.out(1, 0.35)' });
      });
    });
  }

  /* ---------- Loader → intro ---------- */
  function runLoader(onReveal) {
    const loader = $('.loader');
    if (!loader) { onReveal(); return; }
    const countEl = $('#loaderCount');
    const bar = $('.loader__bar i');
    const c = { v: 0 };
    const fontsReady = Promise.race([
      document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve(),
      new Promise((r) => setTimeout(r, 2500))
    ]);
    // Loading is done: show the entry choice, then lift the curtain once the visitor picks.
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      gsap.killTweensOf(c);
      if (countEl) countEl.textContent = '100';
      if (bar) bar.style.transform = 'scaleX(1)';
      fitAll();
      ScrollTrigger.refresh();
      openGate(loader).then(() => {
        let revealed = false;
        const reveal = () => { if (!revealed) { revealed = true; onReveal(); } };
        gsap.timeline({ onComplete() { loader.remove(); } })
          .to('.loader__in', { yPercent: -30, opacity: 0, duration: 0.5, ease: 'power2.in' })
          .to(loader, { clipPath: 'inset(0% 0% 100% 0%)', duration: 1, ease: 'expo.inOut' }, '-=0.1')
          .add(reveal, '-=0.72');
        // if animation frames are barely running, never strand the visitor behind the curtain
        setTimeout(() => { if (document.body.contains(loader)) loader.remove(); reveal(); }, 3500);
      });
    };
    skipToGate = finish;

    gsap.to(c, {
      v: 100, duration: 1.5, ease: 'power2.inOut',
      onUpdate() {
        if (countEl) countEl.textContent = Math.round(c.v);
        if (bar) bar.style.transform = `scaleX(${c.v / 100})`;
      },
      onComplete() { fontsReady.then(finish); }
    });
  }

  // Entry choice. Resolves once the visitor picks "with sound" or "without sound".
  // Sound is switched on inside the click itself, which is what browsers require.
  let gateOpen = false;
  let skipToGate = null;
  function openGate(loader) {
    return new Promise((resolve) => {
      const gate = $('.loader__gate', loader);
      if (!gate) { resolve(false); return; }
      gateOpen = true;
      const label = $('#loaderLabel');
      if (label) label.textContent = 'The story is ready';
      gate.classList.add('is-open'); // the reveal itself is a CSS transition
      const buttons = $$('[data-enter]', gate);
      const preferred = Sound.preferred() === 'off' ? 'silent' : 'sound';
      const first = buttons.find((b) => b.dataset.enter === preferred);
      if (first) first.focus({ preventScroll: true });
      buttons.forEach((b) => {
        b.addEventListener('click', () => {
          const withSound = b.dataset.enter === 'sound';
          if (withSound) Sound.enable(true); else Sound.remember(false);
          buttons.forEach((x) => { x.disabled = true; });
          resolve(withSound);
        }, { once: true });
      });
    });
  }

  /* ---------- Go ---------- */
  ScrollTrigger.addEventListener('refreshInit', fitAll);

  initStory();      // first: it pins, everything below depends on its spacing
  initHero();
  initMarquees();
  initReveals();
  initChapters();
  initPointer();

  runLoader(() => {
    root.classList.remove('is-loading');
    if (lenis) lenis.start();
    heroIntro();
  });

  // Safety net: if the loading animation stalls (slow device, throttled tab), skip the
  // count-up and go straight to the entry choice rather than leaving the page locked.
  const safetyNet = () => {
    if (!$('.loader') || gateOpen) return;
    // a tab opened in the background has not really started yet: wait until it is looked at
    if (document.hidden) {
      document.addEventListener('visibilitychange', () => setTimeout(safetyNet, 4000), { once: true });
      return;
    }
    if (skipToGate) skipToGate();
    else { killLoader(); if (lenis) lenis.start(); }
  };
  setTimeout(safetyNet, 6000);
})();
