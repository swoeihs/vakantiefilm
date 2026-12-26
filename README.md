# Vakantiefilm

Losse web-app op https://swoeihs.github.io/vakantiefilm/ die van eigen muziek en videofragmenten een film op het ritme maakt (30 seconden tot 4 minuten).

- Alles gebeurt in de browser: muziek en video's worden niet geüpload (Content-Security-Policy staat geen verbindingen naar buiten toe). Alleen de code staat in deze repo.
- Muziek: tempo, beats, eerste tel van de maat, energie en secties (`js/beats.js`).
- Fragmenten: per moment scherpte, beweging, kleur, belichting en geluid; de app kiest zelf de mooiste stukjes (`js/clips.js`).
- Draaiboek: knippen op de beat (kortere shots bij drukke muziek), overgangen (overvloeien, veeg, zoom, flits, via zwart), lichte zoom- en pulseffecten (`js/plan.js`).
- Foto's: komen in hooguit twee kaders achter elkaar in beeld (heel en dichtbij, met een harde knip op de beat), met langzame zoom en schuif; HEIC werkt alleen in browsers die dat formaat kennen.
- Titel: thema met eigen lettertype en kleur (strand, tropisch, winter, natuur, roadtrip, stad, feest, klassiek); automatisch op de kleuren van de miniaturen en het tempo, of zelf gekozen (`js/lettertype.js`). De lettertypen staan in `fonts/`, dus er wordt niets bij Google opgehaald.
- Deelmenu (Android, app geïnstalleerd): gedeelde beelden worden door `sw.js` opgevangen en via een lokaal postvak (`js/postvak.js`) aan de montage toegevoegd.
- Google Foto's: een gedownloade zip kan direct in de app; de volgorde gebruikt de opnamedatum uit de video (`js/invoer.js`). Geen directe koppeling, want Google staat videodownloads vanuit een webpagina niet toe zonder tussenserver.
- Verder werken: muziek, video's, keuzes en montage blijven als kopie in de browser op het apparaat staan (IndexedDB, `js/opslag.js`) tot je "Nieuwe montage" kiest.
- Opslaan: de film wordt in echte tijd opgenomen als mp4 (of webm) (`js/render.js`).

Bij een update: verhoog de cachenaam in `sw.js`.

