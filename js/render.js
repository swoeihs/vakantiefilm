// Speelt het draaiboek af op een canvas (voorvertoning) en neemt het op (opslaan). Alles lokaal.
import { letterFont, letterKleur } from './lettertype.js';
import { zoekNaar, laadFoto, laadKlein, sluitVideo } from './clips.js';

const POOL = 6;     // video-elementen die om de beurt gebruikt worden
const VOORUIT = 4;  // zoveel segmenten vooruit klaarzetten
const VIDEO_VOORUIT = 2; // video's minder ver: telefoons kunnen er maar een paar tegelijk openen
const BEELDTIJD = 1 / 30 - 0.006; // niet vaker dan 30 keer per seconde tekenen, ook niet op een 120 Hz-scherm
const KLEUR = 'saturate(1.12) contrast(1.05) brightness(1.02)';

// kleuren van een foto een keer vooraf bewerken in plaats van bij elk beeld
function bewerk(b, kleur) {
  if (!kleur) return b;
  const cv = new OffscreenCanvas(b.width, b.height);
  const cx = cv.getContext('2d');
  cx.filter = KLEUR;
  cx.drawImage(b, 0, 0);
  b.close();
  return cv.transferToImageBitmap();
}

const ease = (q) => q < 0.5 ? 2 * q * q : 1 - (-2 * q + 2) ** 2 / 2;
const klem = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));

// lange titel over twee regels, zo gelijk mogelijk verdeeld
function verdeel(cx, titel, max) {
  if (cx.measureText(titel).width <= max) return [titel];
  const w = titel.split(/\s+/);
  let beste = [titel], breed = Infinity;
  for (let i = 1; i < w.length; i++) {
    const r = [w.slice(0, i).join(' '), w.slice(i).join(' ')];
    const b = Math.max(...r.map((x) => cx.measureText(x).width));
    if (b < breed) { breed = b; beste = r; }
  }
  return beste;
}

function nieuweVideo() {
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto';
  v._seg = -1; v._clip = null; v._klaar = null;
  return v;
}

export class Speler {
  constructor(canvas, ac) {
    this.cv = canvas;
    this.cx = canvas.getContext('2d', { alpha: false });
    this.ac = ac;
    this.els = Array.from({ length: POOL }, nieuweVideo);
    this.klein = document.createElement('canvas');
    this.kleinCx = this.klein.getContext('2d');
    this.gain = ac.createGain();
    this.gain.connect(ac.destination);
    this.speelt = false;
    this.pos = 0;
    this.bijTijd = () => {};
    this.bijEinde = () => {};
    this.bijStart = () => {};
    this._start = null;
  }

  laad(plan, muziek, opties) {
    this.stop();
    this.plan = plan; this.muziek = muziek; this.opties = opties;
    this.zetMaat(false);
    for (const el of this.els) { el._seg = -1; el._klaar = null; }
    this.pos = 0;
    this.huidig = null;
    this.teken(0);
  }

  // het voorbeeld is kleiner dan de film: scherp genoeg op het scherm en veel lichter
  zetMaat(vol) {
    const { kwaliteit, formaat } = this.opties;
    const film = kwaliteit === 720 ? 720 : 1080;
    const a = vol ? film : matchMedia('(pointer: coarse)').matches ? 540 : 720;
    const b = Math.round(a * 16 / 9);
    [this.cv.width, this.cv.height] = formaat === 'staand' ? [a, b] : [b, a];
    this.klein.width = 96; this.klein.height = Math.max(32, Math.round(96 * this.cv.height / this.cv.width));
    this.fotoMax = vol ? (film === 720 ? 1920 : 2560) : 0; // 0: kleine kopie
    this.getekend = false;
  }

  // alle video's sluiten, zodat de analyse ze kan openen
  laatLos() {
    this.stop();
    for (const el of this.els) { this.sluit(el); el._seg = -1; }
  }
  sluit(el) {
    if (el._clip) { sluitVideo(el); el._clip = null; }
    el._still?.close(); el._still = null;
  }

  get duur() { return this.plan ? this.plan.eind : 0; }
  get tijd() { return this.speelt ? this.ac.currentTime - this.t0 : this.pos; }

  el(j) { return this.els[j % POOL]; }

  zichtbaar(s) { return [s.start - s.voor, s.eind + s.na]; }

  // zet segment j klaar op het juiste bronmoment voor tijd t
  zetKlaar(j, t = null) {
    const s = this.plan.segs[j];
    if (!s) return Promise.resolve();
    const el = this.el(j);
    if (el._seg === j && t == null) return el._klaar;
    el._seg = j;
    const [vs] = this.zichtbaar(s);
    const doel = s.bron + Math.max(0, (t ?? vs) - vs) * s.snelheid;
    el.pause();
    const tok = {};
    el._tok = tok; el._bezig = true;
    el._klaar = (async () => {
      try {
        if (s.clip.soort === 'foto') {
          this.sluit(el);
          const { fotoMax } = this, { kleur } = this.opties, soort = `${fotoMax}${kleur}`;
          if (el._fotoClip === s.clip && el._fotoSoort === soort && el._foto) return;
          el._foto?.close();
          el._foto = null; el._fotoClip = s.clip; el._fotoSoort = soort;
          const b = bewerk(fotoMax ? await laadFoto(s.clip.file, fotoMax) : await laadKlein(s.clip), kleur);
          if (el._tok === tok) el._foto = b; else b.close();
          return;
        }
        el._foto?.close();
        el._foto = null; el._fotoClip = null;
        if (el._clip !== s.clip) {
          this.sluit(el);
          el._clip = s.clip;
          if (s.clip.klein) createImageBitmap(s.clip.klein).then((b) => { if (el._clip === s.clip) { el._still?.close(); el._still = b; } else b.close(); }).catch(() => {});
          for (let poging = 0; poging < 2 && el._tok === tok; poging++) {
            el.src = s.clip.url;
            const goed = await new Promise((ok) => {
              const klaar = (e) => { el.removeEventListener('loadeddata', klaar); el.removeEventListener('error', klaar); ok(e.type === 'loadeddata'); };
              el.addEventListener('loadeddata', klaar); el.addEventListener('error', klaar);
            });
            if (goed) break;
            await new Promise((ok) => setTimeout(ok, 150)); // vaak was er even geen decoder vrij
          }
        }
        if (el._tok !== tok) return;
        el.playbackRate = s.snelheid;
        await zoekNaar(el, Math.min(doel, s.clip.duur - 0.05));
      } catch { /* toon wat er is */ } finally {
        if (el._tok === tok) el._bezig = false;
      }
    })();
    return el._klaar;
  }

  actief(t) {
    const uit = [];
    const segs = this.plan.segs;
    for (let j = Math.max(0, this.huidig - 2); j < segs.length; j++) {
      const [a, b] = this.zichtbaar(segs[j]);
      if (a > t) break;
      if (t < b) uit.push(j);
    }
    return uit;
  }

  nuNodig(j) {
    const s = this.plan.segs[j];
    return !!s && (s.clip.soort === 'foto' || j <= this.huidig + VIDEO_VOORUIT);
  }

  zoekIndex(t) {
    const segs = this.plan.segs;
    let i = 0;
    while (i + 1 < segs.length && segs[i + 1].start - segs[i + 1].voor <= t) i++;
    return i;
  }

  async speel(vanaf = this.pos, { voorStart } = {}) {
    if (!this.plan || this.speelt || this._start) return;
    const start = this._start = {}; // stop() trekt dit in; zo loopt er nooit meer dan een keer muziek
    if (vanaf >= this.duur - 0.05) vanaf = 0;
    await this.ac.resume();
    if (this._start !== start) return;
    this.huidig = this.zoekIndex(vanaf);
    for (const el of this.els) el._seg = -1;
    const klaar = [];
    for (let j = Math.max(0, this.huidig - 1); j <= this.huidig + VOORUIT && j < this.plan.segs.length; j++) if (this.nuNodig(j)) klaar.push(this.zetKlaar(j, vanaf));
    await Promise.race([Promise.all(klaar), new Promise((ok) => setTimeout(ok, 6000))]);
    if (this._start !== start) return;
    this.teken(vanaf);
    if (voorStart) await voorStart();
    if (this._start !== start) return;
    this._start = null;
    this.bijStart();

    const bron = this.ac.createBufferSource();
    bron.buffer = this.muziek.buffer;
    bron.connect(this.gain);
    const nu = this.ac.currentTime + 0.08;
    this.t0 = nu - vanaf;
    const g = this.gain.gain;
    g.cancelScheduledValues(0);
    const fadeStart = this.duur - this.plan.uitfade;
    g.setValueAtTime(vanaf > fadeStart ? klem(1 - (vanaf - fadeStart) / this.plan.uitfade) : 1, nu);
    if (vanaf < fadeStart) g.setValueAtTime(1, this.t0 + fadeStart);
    g.linearRampToValueAtTime(0.0001, this.t0 + this.duur);
    bron.start(nu, vanaf, this.duur - vanaf + 0.2);
    this.bron = bron;
    this.speelt = true;
    let vorige = -1;
    this.beelden = 0; this.traag = 0;
    const lus = () => {
      if (!this.speelt) return;
      const t = this.tijd;
      if (t < this.duur && t - vorige < BEELDTIJD) { this.volgende(lus); return; }
      vorige = t;
      this.beelden++;
      if (t >= this.duur) { this.pos = this.duur; this.stop(true); this.teken(this.duur); this.bijEinde(); return; }
      this.stuur(t);
      this.teken(t);
      this.bijTijd(t);
      this.volgende(lus);
    };
    this.volgende(lus);
  }

  // op de achtergrond staat requestAnimationFrame stil; dan met een timer verder (tab speelt geluid, dus niet afgeremd)
  volgende(f) {
    if (document.hidden) this.timer = setTimeout(f, 33);
    else this.raf = requestAnimationFrame(f);
  }

  // speelt al, of is bezig met starten
  get bezig() { return this.speelt || !!this._start; }

  pauzeer() {
    if (!this.speelt) { this._start = null; return; }
    this.pos = this.tijd;
    this.stop();
  }

  stop(einde = false) {
    this._start = null;
    if (this.speelt && !einde) this.pos = this.tijd;
    this.speelt = false;
    cancelAnimationFrame(this.raf);
    clearTimeout(this.timer);
    try { this.bron?.stop(); } catch { /* al gestopt */ }
    this.bron = null;
    for (const el of this.els) el.pause();
  }

  async spring(t) {
    const was = this.bezig;
    this.stop();
    this.pos = klem(t, 0, this.duur);
    if (was) return this.speel(this.pos);
    if (!this.plan) return;
    this.huidig = this.zoekIndex(this.pos);
    for (const el of this.els) el._seg = -1;
    await Promise.all(this.actief(this.pos).map((j) => this.zetKlaar(j, this.pos)));
    this.teken(this.pos);
    this.bijTijd(this.pos);
  }

  // video-elementen laten lopen, bijsturen en vooruit klaarzetten
  stuur(t) {
    const segs = this.plan.segs;
    while (this.huidig + 1 < segs.length && segs[this.huidig + 1].start - segs[this.huidig + 1].voor <= t) this.huidig++;
    for (let j = this.huidig + 1; j <= this.huidig + VOORUIT && j < segs.length; j++) if (this.nuNodig(j)) this.zetKlaar(j);
    const actief = new Set(this.actief(t));
    for (const j of actief) {
      const el = this.el(j), s = segs[j];
      if (el._seg !== j) { this.zetKlaar(j, t); continue; }
      if (s.clip.soort === 'foto') continue;
      const [vs] = this.zichtbaar(s);
      const verwacht = s.bron + (t - vs) * s.snelheid;
      if (el.paused && !el._bezig && !el.seeking && verwacht < s.clip.duur - 0.05) el.play().catch(() => {});
      if (!el._bezig && !el.seeking && Math.abs(el.currentTime - verwacht) > 0.3 && verwacht < s.clip.duur - 0.1) el.currentTime = verwacht;
    }
    for (let k = 0; k < POOL; k++) {
      const el = this.els[k];
      if (actief.has(el._seg)) continue;
      if (!el.paused) el.pause();
      if (el._clip && el._seg < this.huidig) this.sluit(el); // geweest: decoder vrijgeven
    }
  }

  tekenBeeld(el, z, dx, dy, alpha, blur, schuif = 0, kleurKlaar = false) {
    const vw = el.videoWidth ?? el.width, vh = el.videoHeight ?? el.height;
    if (!vw) return;
    const { cx, cv } = this;
    const W = cv.width, H = cv.height;
    const va = vw / vh, ca = W / H;
    const filters = [];
    if (this.opties.kleur && !kleurKlaar) filters.push(KLEUR);
    blur *= Math.min(W, H) / 1080;
    if (blur > 0.5) filters.push(`blur(${blur.toFixed(1)}px)`);
    cx.save();
    cx.globalAlpha = alpha;
    const passend = (this.opties.formaat === 'staand' && this.opties.vullen && va > ca) || Math.abs(Math.log(va / ca)) < 0.3;
    if (!passend) {
      // achtergrond: zelfde beeld, groot en wazig, iets donkerder
      const k = this.klein, kc = this.kleinCx;
      const ks = Math.max(k.width / vw, k.height / vh);
      kc.filter = 'blur(3px)';
      kc.drawImage(el, (k.width - vw * ks) / 2 - 4, (k.height - vh * ks) / 2 - 4, vw * ks + 8, vh * ks + 8);
      cx.imageSmoothingQuality = 'high';
      cx.filter = 'brightness(0.55) saturate(1.1)';
      cx.drawImage(k, -W * 0.05, -H * 0.05, W * 1.1, H * 1.1);
    }
    cx.filter = filters.length ? filters.join(' ') : 'none';
    const s = (passend ? Math.max(W / vw, H / vh) : Math.min(W / vw, H / vh) * 0.98) * z;
    const overX = passend ? Math.max(0, vw * s - W) : 0, overY = passend ? Math.max(0, vh * s - H) : 0;
    cx.translate(W / 2 + dx * W + schuif * overX, H / 2 + dy * H + schuif * overY);
    cx.drawImage(el, -vw * s / 2, -vh * s / 2, vw * s, vh * s);
    cx.restore();
  }

  // wat er nu van segment j te tekenen valt: het beeld zelf, anders na even wachten een stilstaand beeld van de clip
  bronVan(j, t) {
    const s = this.plan.segs[j], el = this.el(j);
    if (el._seg !== j) return null;
    if (s.clip.soort === 'foto') return el._foto;
    if (!el._bezig && el.readyState >= 2 && el.videoWidth) return el;
    return !this.speelt || t - s.start > 0.4 ? el._still : null;
  }

  teken(t) {
    const { cx, cv } = this;
    const W = cv.width, H = cv.height;
    if (!this.plan) { cx.fillStyle = '#000'; cx.fillRect(0, 0, W, H); return; }
    if (this.huidig == null) this.huidig = this.zoekIndex(t);
    const lagen = this.actief(t).map((j) => [j, this.bronVan(j, t)]).filter(([, bron]) => bron);
    // nog niets klaar: het vorige beeld laten staan in plaats van zwart
    if (!lagen.length && this.getekend && t < this.duur) { this.traag++; return; }
    this.getekend = lagen.length > 0;
    cx.fillStyle = '#000';
    cx.fillRect(0, 0, W, H);

    // puls op sterke beats
    let puls = 0;
    for (const p of this.plan.pulsen) {
      if (p > t) break;
      if (t - p < 0.18) puls = 0.022 * (1 - (t - p) / 0.18) ** 2;
    }

    for (const [i, [j, bron]] of lagen.entries()) {
      const s = this.plan.segs[j];
      const p = klem((t - s.start) / (s.eind - s.start));
      let z = s.kb.z0 + (s.kb.z1 - s.kb.z0) * p;
      let dx = s.kb.dx * (p - 0.5), dy = s.kb.dy * (p - 0.5) + (s.kb.y || 0);
      let alpha = 1, blur = 0;
      if (s.voor > 0 && t < s.start + s.voor) {
        const q = klem((t - (s.start - s.voor)) / (2 * s.voor));
        if (s.in.type === 'vervaag') alpha = q;
        if (s.in.type === 'veeg') { dx += (1 - ease(q)) * 1.05; blur = Math.sin(Math.PI * q) * 14; }
        if (s.in.type === 'zoom') { z *= 1 + 0.28 * (1 - ease(q)); alpha = klem(q * 2); blur = (1 - q) * 6; }
      }
      if (s.na > 0 && t > s.eind - s.na) {
        const q = klem((t - (s.eind - s.na)) / (2 * s.na));
        if (s.uit.type === 'veeg') { dx -= ease(q) * 1.05; blur = Math.sin(Math.PI * q) * 14; }
        if (s.uit.type === 'zoom') { z *= 1 + 0.35 * ease(q); blur = q * 6; }
      }
      if (i === 0 && s.in.type === 'vervaag') alpha = 1; // vorige laag ontbreekt: niet vanuit zwart
      this.tekenBeeld(bron, z * (1 + puls), dx, dy, alpha, blur, (s.kb.schuif || 0) * (p - 0.5), s.clip.soort === 'foto');
    }

    // flits en dip rond het knippunt
    for (let j = Math.max(1, this.huidig - 1); j <= this.huidig + 1 && j < this.plan.segs.length; j++) {
      const s = this.plan.segs[j];
      if ((s.in.type === 'flits' || s.in.type === 'dip') && Math.abs(t - s.start) < s.in.d / 2) {
        const a = 1 - Math.abs(t - s.start) / (s.in.d / 2);
        cx.fillStyle = s.in.type === 'flits' ? `rgba(255,250,240,${(a ** 1.5).toFixed(3)})` : `rgba(0,0,0,${a.toFixed(3)})`;
        cx.fillRect(0, 0, W, H);
      }
    }

    // inloop en uitloop
    let zwart = 0;
    if (t < 0.8) zwart = 1 - t / 0.8;
    const uit = Math.min(2, this.plan.uitfade);
    if (t > this.duur - uit) zwart = Math.max(zwart, (t - (this.duur - uit)) / uit);
    if (zwart > 0) { cx.fillStyle = `rgba(0,0,0,${klem(zwart).toFixed(3)})`; cx.fillRect(0, 0, W, H); }

    // titel
    const titel = this.opties.titel?.trim();
    if (titel && t > 0.5 && t < 5) {
      const a = klem(Math.min((t - 0.5) / 0.7, (5 - t) / 0.8));
      const fs = Math.min(W, H) * 0.1;
      const beeld = this.titelBeeld(titel, W, H, fs);
      cx.save();
      cx.globalAlpha = a;
      cx.drawImage(beeld, 0, Math.round(H / 2 - beeld.height / 2 + (1 - a) * fs * 0.25));
      cx.restore();
    }
  }

  // de titel met schaduw een keer tekenen en daarna hergebruiken
  titelBeeld(titel, W, H, fs) {
    const letter = this.letter || 'gewoon', sleutel = [titel, letter, W, H].join('|');
    if (this._titel?.sleutel === sleutel) return this._titel.cv;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = Math.round(fs * 7);
    const cx = cv.getContext('2d'), max = W * 0.86;
    cx.font = letterFont(letter, fs);
    const regels = verdeel(cx, titel, max);
    const breedst = Math.max(...regels.map((x) => cx.measureText(x).width));
    if (breedst > max) { fs *= max / breedst; cx.font = letterFont(letter, fs); }
    const hoogte = parseFloat(cx.font.match(/([\d.]+)px/)[1]) * 1.2;
    cx.textAlign = 'center';
    cx.textBaseline = 'middle';
    cx.shadowColor = 'rgba(0,0,0,.55)';
    cx.shadowBlur = fs * 0.4;
    cx.fillStyle = letterKleur(letter);
    regels.forEach((x, i) => cx.fillText(x, W / 2, cv.height / 2 + (i - (regels.length - 1) / 2) * hoogte));
    this._titel = { sleutel, cv };
    return cv;
  }

  // opnemen in echte tijd; geeft een Blob terug
  async neemOp(voortgang = () => {}) {
    const types = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
    const type = types.find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t));
    if (!type) throw new Error('Deze browser kan niet opnemen');
    this.stop();
    this.zetMaat(true);
    const beeld = this.cv.captureStream(30);
    const dest = this.ac.createMediaStreamDestination();
    this.gain.connect(dest);
    const stroom = new MediaStream([...beeld.getVideoTracks(), ...dest.stream.getAudioTracks()]);
    const rec = new MediaRecorder(stroom, { mimeType: type, videoBitsPerSecond: this.cv.height >= 1080 || this.cv.width >= 1080 ? 14e6 : 7e6, audioBitsPerSecond: 192000 });
    const stukken = [];
    rec.ondataavailable = (e) => { if (e.data.size) stukken.push(e.data); };
    const klaar = new Promise((ok) => { rec.onstop = ok; });
    const oudTijd = this.bijTijd, oudEinde = this.bijEinde;
    this.afbreken = false;
    try {
      await new Promise((ok) => {
        this.bijTijd = (t) => { oudTijd(t); voortgang(t / this.duur); if (this.afbreken) { this.stop(); ok(); } };
        this.bijEinde = () => { oudEinde(); ok(); };
        this.pos = 0;
        this.speel(0, { voorStart: async () => { rec.start(1000); } });
      });
      await new Promise((ok) => setTimeout(ok, 250));
      rec.stop();
      await klaar;
    } finally {
      this.bijTijd = oudTijd; this.bijEinde = oudEinde;
      this.gain.disconnect(dest);
      beeld.getTracks().forEach((t) => t.stop());
    }
    this.tempo = (this.beelden - this.traag) / Math.max(1, this.duur);
    this.zetMaat(false);
    await this.spring(0);
    if (this.afbreken) return null;
    return new Blob(stukken, { type: type.split(';')[0] });
  }
}
