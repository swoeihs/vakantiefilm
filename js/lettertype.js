// Lettertype van de titel. 'auto' kiest op de kleuren van de miniaturen en het tempo; alles op dit apparaat.
const LETTERS = {
  strand: { naam: 'Strand', css: "400 {}px 'Titel Strand'", maat: 1.2, kleur: '#ffffff' },
  tropisch: { naam: 'Tropisch', css: "400 {}px 'Titel Tropisch'", maat: 1.2, kleur: '#ffd84d' },
  winter: { naam: 'Winter', css: "700 {}px 'Titel Winter'", maat: 1.4, kleur: '#e4f5ff' },
  natuur: { naam: 'Natuur', css: "700 {}px 'Titel Natuur'", maat: 1.75, kleur: '#fff6df' },
  roadtrip: { naam: 'Roadtrip', css: "400 {}px 'Titel Roadtrip'", maat: 1.4, kleur: '#ffc27a' },
  stad: { naam: 'Stad', css: "400 {}px 'Titel Stad'", maat: 1.45, kleur: '#ffffff' },
  feest: { naam: 'Feest', css: "400 {}px 'Titel Feest'", maat: 1.2, kleur: '#ff9ed2' },
  klassiek: { naam: 'Klassiek', css: "700 {}px 'Titel Klassiek'", maat: 1.1, kleur: '#f6e7c8' },
  gewoon: { naam: 'Gewoon', css: '700 {}px system-ui', maat: 1, kleur: '#ffffff' },
};
const RESERVE = ', system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

export const letterNaam = (k) => LETTERS[k].naam;
export const letterKleur = (k) => (LETTERS[k] || LETTERS.gewoon).kleur;
export function letterFont(k, px) {
  const l = LETTERS[k] || LETTERS.gewoon;
  return l.css.replace('{}', Math.round(px * l.maat)) + RESERVE;
}
export const laadLetter = (k) => document.fonts.load(letterFont(k, 40), 'Aé').catch(() => {});

// aandeel blauw, groen, warm, wit, grijs en fel in een miniatuur
async function tint(clip) {
  if (clip.tint) return clip.tint;
  const im = new Image();
  im.src = clip.thumb;
  await im.decode();
  const cv = document.createElement('canvas');
  cv.width = 32; cv.height = 18;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  cx.drawImage(im, 0, 0, 32, 18);
  const d = cx.getImageData(0, 0, 32, 18).data;
  const uit = { blauw: 0, groen: 0, warm: 0, wit: 0, grijs: 0, fel: 0 }, n = d.length / 4;
  for (let p = 0; p < d.length; p += 4) {
    const r = d[p], g = d[p + 1], b = d[p + 2];
    const hoog = Math.max(r, g, b), c = hoog - Math.min(r, g, b), s = hoog ? c / hoog : 0;
    if (s < 0.18 || hoog < 40) { uit[hoog > 195 ? 'wit' : 'grijs'] += 1 / n; continue; }
    if (s > 0.65 && hoog > 150) uit.fel += 1 / n;
    const h = 60 * (hoog === r ? ((g - b) / c + 6) % 6 : hoog === g ? (b - r) / c + 2 : (r - g) / c + 4);
    if (h >= 170 && h < 255) uit.blauw += 1 / n;
    else if (h >= 65 && h < 170) uit.groen += 1 / n;
    else if (h >= 15 && h < 65) uit.warm += 1 / n;
  }
  return (clip.tint = uit);
}

export async function kiesLetter(clips, bpm) {
  const som = { blauw: 0, groen: 0, warm: 0, wit: 0, grijs: 0, fel: 0 };
  let n = 0;
  for (const c of clips) {
    if (!c.ok || !c.gebruik || !c.thumb) continue;
    try { const t = await tint(c); for (const k in som) som[k] += t[k]; n++; } catch { /* miniatuur overslaan */ }
  }
  for (const k in som) som[k] /= Math.max(1, n);
  const punten = {
    strand: som.blauw * 1.2 + som.warm * 0.2,
    tropisch: Math.min(som.blauw, som.groen) * 2.6 + som.fel * 0.25,
    winter: som.wit * 1.2,
    natuur: som.groen * 1.4,
    roadtrip: som.warm * 0.9,
    stad: som.grijs * 0.7 + (bpm >= 118 ? 0.08 : 0),
    feest: 0.1 + som.fel * 0.4 + (bpm >= 126 ? 0.25 : 0),
    klassiek: bpm < 92 ? 0.65 : 0.1,
  };
  const letter = Object.keys(punten).reduce((a, b) => (punten[b] > punten[a] ? b : a));
  const reden = {
    strand: 'veel blauw', tropisch: 'blauw en groen samen', winter: 'veel wit', natuur: 'veel groen', roadtrip: 'warme aardetinten',
    stad: 'veel grijstinten', feest: 'felle kleuren of een vlot nummer', klassiek: 'rustig nummer',
  }[letter];
  return { letter, reden };
}
