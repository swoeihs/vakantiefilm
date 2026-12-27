// Clipanalyse, volledig lokaal: per moment scherpte, beweging, kleur, belichting en geluid.
const W = 64;

function wacht(el, ev, ms = 15000) {
  return new Promise((ok, nee) => {
    const t = setTimeout(() => { klaar(); nee(new Error('timeout ' + ev)); }, ms);
    const goed = () => { klaar(); ok(); };
    const fout = () => { klaar(); nee(new Error('Deze browser kan deze video niet openen')); };
    function klaar() { clearTimeout(t); el.removeEventListener(ev, goed); el.removeEventListener('error', fout); }
    el.addEventListener(ev, goed, { once: true });
    el.addEventListener('error', fout, { once: true });
  });
}

export async function zoekNaar(el, t) {
  if (Math.abs(el.currentTime - t) < 0.002 && !el.seeking) return;
  const p = wacht(el, 'seeked', 5000);
  el.currentTime = t;
  await p;
}

async function geluidVan(file) {
  if (file.size > (navigator.deviceMemory <= 4 ? 60e6 : 150e6)) return null; // het hele bestand moet in het geheugen
  try {
    const oc = new OfflineAudioContext(1, 1, 8000);
    const buf = await oc.decodeAudioData(await file.arrayBuffer());
    return { data: buf.getChannelData(0), sr: buf.sampleRate };
  } catch {
    return null; // geen geluidsspoor of formaat niet te lezen
  }
}

// beeldmetingen op een klein canvas
function meet(cx, H) {
  const Y = new Float32Array(W * H);
  const d = cx.getImageData(0, 0, W, H).data;
  let sy = 0, sy2 = 0, srg = 0, srg2 = 0, syb = 0, syb2 = 0;
  for (let i = 0, p = 0; i < W * H; i++, p += 4) {
    const r = d[p], g = d[p + 1], b = d[p + 2];
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    Y[i] = y; sy += y; sy2 += y * y;
    const rg = r - g, yb = 0.5 * (r + g) - b;
    srg += rg; srg2 += rg * rg; syb += yb; syb2 += yb * yb;
  }
  const n0 = W * H;
  const licht = sy / n0;
  const contrast = Math.sqrt(Math.max(0, sy2 / n0 - licht * licht));
  const mrg = srg / n0, myb = syb / n0;
  const kleur = Math.sqrt(Math.max(0, srg2 / n0 - mrg * mrg) + Math.max(0, syb2 / n0 - myb * myb)) + 0.3 * Math.hypot(mrg, myb);
  let grad = 0;
  for (let y = 0; y < H - 1; y++) for (let x = 0; x < W - 1; x++) {
    const i = y * W + x;
    grad += Math.abs(Y[i + 1] - Y[i]) + Math.abs(Y[i + W] - Y[i]);
  }
  const scherp = grad / ((W - 1) * (H - 1));
  return { Y, licht, contrast, kleur, scherp };
}

function maakThumb(bron, w, h) {
  const th = document.createElement('canvas');
  th.width = 224; th.height = 126;
  const sc = Math.max(th.width / w, th.height / h);
  th.getContext('2d').drawImage(bron, (th.width - w * sc) / 2, (th.height - h * sc) / 2, w * sc, h * sc);
  return th.toDataURL('image/jpeg', 0.75);
}

// Foto op werkformaat (rechtop volgens EXIF), klein genoeg voor telefoons.
export async function laadFoto(file, max = 2560) {
  const vol = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const k = max / Math.max(vol.width, vol.height);
  if (k >= 1) return vol;
  const { width, height } = vol;
  try {
    const b = await createImageBitmap(vol, { resizeWidth: Math.round(width * k), resizeHeight: Math.round(height * k), resizeQuality: 'medium' });
    b.vol = [width, height];
    return b;
  } finally { vol.close(); }
}

// Kleine kopie voor het voorbeeld: die opent veel sneller dan de foto zelf.
const KLEIN = 1280;
async function naarBlob(bron, w, h, max) {
  const k = Math.min(1, max / Math.max(w, h));
  const cv = document.createElement('canvas');
  cv.width = Math.round(w * k); cv.height = Math.round(h * k);
  cv.getContext('2d').drawImage(bron, 0, 0, cv.width, cv.height);
  return new Promise((ok) => cv.toBlob(ok, 'image/jpeg', 0.86));
}
export async function laadKlein(clip) {
  if (clip.klein) return createImageBitmap(clip.klein);
  const b = await laadFoto(clip.file, KLEIN);
  clip.klein = await naarBlob(b, b.width, b.height, KLEIN);
  return b;
}

export async function analyseerFoto(clip) {
  let b;
  try { b = await laadKlein(clip); } catch { throw new Error('Deze browser kan deze foto niet openen'); }
  try {
    [clip.w, clip.h] = b.vol || [b.width, b.height]; clip.duur = 3; clip.stap = 1;
    const H = Math.max(16, Math.round(W * b.height / b.width));
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const cx = cv.getContext('2d', { willReadFrequently: true });
    cx.imageSmoothingQuality = 'high';
    cx.drawImage(b, 0, 0, W, H);
    const { Y, ...maat } = meet(cx, H);
    clip.samples = [{ t: 1.5, ...maat, beweging: 0 }];
    clip.thumb = maakThumb(b, b.width, b.height);
    clip.ok = true;
  } finally { b.close(); }
}

// Probeert een video te openen; lukt dat niet, dan nog een keer als gewone mp4 (helpt bij .mov en onbekende typen).
async function openVideo(clip) {
  let laatste;
  for (let poging = 0; poging < 2; poging++) {
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto';
    const url = poging ? URL.createObjectURL(new Blob([clip.file], { type: 'video/mp4' })) : clip.url;
    v.src = url;
    try {
      await wacht(v, 'loadeddata', 30000);
      if (v.duration === Infinity) { // lengte ontbreekt in het bestand: eenmaal naar het einde
        const p = wacht(v, 'durationchange', 8000);
        v.currentTime = 1e7;
        await p;
      }
      if (!isFinite(v.duration) || v.duration <= 0) throw new Error('Onbekende lengte');
      if (!v.videoWidth) throw new Error('Deze browser kan deze video niet openen');
      if (poging) { URL.revokeObjectURL(clip.url); clip.url = url; }
      return v;
    } catch (e) {
      laatste = e;
      sluitVideo(v);
      if (poging) URL.revokeObjectURL(url);
    }
  }
  throw laatste;
}
// geeft de videodecoder meteen vrij; telefoons hebben er maar een paar
export function sluitVideo(v) { v.pause(); v.removeAttribute('src'); v.load(); }

export async function analyseerClip(clip, voortgang = () => {}) {
  const v = await openVideo(clip);
  try {
    clip.duur = v.duration; clip.w = v.videoWidth; clip.h = v.videoHeight;

    const H = Math.max(16, Math.round(W * clip.h / clip.w));
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const cx = cv.getContext('2d', { willReadFrequently: true });
    const stap = Math.max(0.4, clip.duur / 80);
    const samples = [];
    let vorige = null, mis = 0;
    const totaal = Math.max(1, Math.floor((clip.duur - 0.05) / stap));
    let n = 0;
    for (let t = Math.min(0.1, clip.duur / 2); t < clip.duur - 0.05; t += stap) {
      try { await zoekNaar(v, t); } catch (e) { // een haperend moment overslaan
        if (++mis > 3 || !samples.length) throw e;
        samples.push({ ...samples[samples.length - 1], t });
        continue;
      }
      cx.drawImage(v, 0, 0, W, H);
      const { Y, ...maat } = meet(cx, H);
      const n0 = W * H;
      let beweging = 0;
      if (vorige) { for (let i = 0; i < n0; i++) beweging += Math.abs(Y[i] - vorige[i]); beweging /= n0; }
      vorige = vorige || new Float32Array(n0);
      vorige.set(Y);
      samples.push({ t, ...maat, beweging });
      if ((++n & 3) === 0) voortgang(0.85 * n / totaal);
    }
    if (samples.every((s) => s.licht < 4 && s.contrast < 2)) throw new Error('Alleen zwart beeld');
    if (samples.length > 1) samples[0].beweging = samples[1].beweging;
    clip.stap = stap;

    voortgang(0.88);
    const geluid = await geluidVan(clip.file);
    if (geluid) {
      for (const s of samples) {
        const a = Math.max(0, Math.floor((s.t - stap / 2) * geluid.sr)), b = Math.min(geluid.data.length, Math.floor((s.t + stap / 2) * geluid.sr));
        let e = 0;
        for (let i = a; i < b; i++) e += geluid.data[i] * geluid.data[i];
        s.geluid = b > a ? Math.sqrt(e / (b - a)) : 0;
      }
    }
    clip.samples = samples;

    // miniatuur op een helder, scherp moment rond het eerste derde
    let beste = samples[0], bs = -1;
    for (const s of samples) {
      const midden = 1 - Math.abs(s.t / clip.duur - 0.35);
      const sc = s.scherp * (s.licht > 40 && s.licht < 215 ? 1 : 0.3) * midden;
      if (sc > bs) { bs = sc; beste = s; }
    }
    await zoekNaar(v, beste.t).catch(() => {});
    clip.thumb = maakThumb(v, clip.w, clip.h);
    clip.klein = await naarBlob(v, clip.w, clip.h, 960);
    voortgang(1);
    clip.ok = true;
  } finally { sluitVideo(v); }
}

function pct(arr, p) {
  const a = arr.slice().sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.floor(p * (a.length - 1)))] ?? 0;
}

// Interesse per moment, genormaliseerd over alle clips samen.
export function scoorClips(clips) {
  const ok = clips.filter((c) => c.ok && c.samples?.length);
  const alle = ok.flatMap((c) => c.samples);
  if (!alle.length) return;
  const grenzen = {};
  for (const k of ['scherp', 'kleur', 'contrast', 'beweging']) {
    const w = (k === 'beweging' ? ok.filter((c) => c.soort !== 'foto').flatMap((c) => c.samples) : alle).map((s) => s[k]);
    grenzen[k] = [pct(w, 0.1), pct(w, 0.9)];
  }
  const n = (k, v) => Math.max(0, Math.min(1, (v - grenzen[k][0]) / Math.max(1e-9, grenzen[k][1] - grenzen[k][0])));
  for (const c of ok) {
    const geluiden = c.samples.map((s) => s.geluid).filter((g) => g != null && g > 0);
    const med = geluiden.length ? pct(geluiden, 0.5) : 0;
    for (const s of c.samples) {
      const scherp = n('scherp', s.scherp), kleur = n('kleur', s.kleur), contrast = n('contrast', s.contrast), m = n('beweging', s.beweging);
      let beweeg = m < 0.5 ? 0.4 + 1.2 * m : 1 - (m - 0.5) * 0.9;
      if (m > 0.8 && scherp < 0.3) beweeg *= 0.6; // schokkerig
      if (c.soort === 'foto') beweeg = 0.6; // neutraal: een foto beweegt niet
      let geluid = 0.5;
      if (med > 0 && s.geluid != null) geluid = Math.max(0, Math.min(1, 0.5 + 0.35 * Math.log2(Math.max(1e-4, s.geluid) / med)));
      let licht = 1 - ((s.licht - 125) / 140) ** 2 * 0.5;
      if (s.licht < 35) licht = 0.3;
      if (s.licht > 228) licht = 0.5;
      let sc = (0.3 * scherp + 0.25 * beweeg + 0.2 * kleur + 0.1 * contrast + 0.15 * geluid) * licht;
      if (s.t < 0.8) sc *= 0.6;
      if (s.t > c.duur - 0.6) sc *= 0.7;
      s.score = sc;
    }
    const sorted = c.samples.map((s) => s.score).sort((a, b) => b - a);
    const top = sorted.slice(0, Math.max(1, Math.ceil(sorted.length * 0.3)));
    c.topScore = top.reduce((a, b) => a + b, 0) / top.length;
  }
}

// gemiddelde score over [a, b] in brontijd
export function scoreTussen(clip, a, b) {
  const s = clip.samples;
  const t0 = s[0].t, st = clip.stap;
  let i = Math.max(0, Math.ceil((a - t0) / st)), j = Math.min(s.length - 1, Math.floor((b - t0) / st));
  if (j < i) { const k = Math.max(0, Math.min(s.length - 1, Math.round(((a + b) / 2 - t0) / st))); return s[k].score; }
  let som = 0;
  for (let k = i; k <= j; k++) som += s[k].score;
  return som / (j - i + 1);
}
