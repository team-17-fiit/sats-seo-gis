# Demo scenár prototypu – CP2 (T5-03, S5-2)

Ukážka webu SATS-SEO-GIS na kontrolnom bode 2. Dĺžka **6–7 minút** + otázky. Ukazuje sa na nasadenom webe
**https://team-17-fiit.github.io/sats-seo-gis/** (nie lokálne), aby bolo vidno, že všetko beží na GitHub Pages
bez vlastného servera.

## Pred ukážkou (5 min pred začiatkom)

- [ ] Prehliadač Chrome, **nové okno bez rozšírení**, okno na celú obrazovku, zoom stránky 100 %.
- [ ] Otvoriť úvodnú stránku a raz kliknúť na mapu (podkladová mapa a dlaždice sa načítajú, service worker sa
      zaregistruje). Potom otvoriť stránku trasy **Hlavná os** a stránku miesta **Devín** a na oboch kliknúť
      na mapu – kvôli offline ukážke v kroku 6 musia byť raz načítané.
- [ ] Otvoriť DevTools (F12) → záložka **Network**, nechať zbalené na boku (krok 6).
- [ ] Mať pripravené záložky v tomto poradí: úvod, Hlavná os, Devín, plánovač.
- [ ] Záloha: snímky obrazovky / krátke video každého kroku v `docs/planning/demo-cp2/` (ak by vypadla sieť).

## Scenár

| # | Čas | Kto | Čo sa klikne | Čo povedať |
|---|-----|-----|--------------|------------|
| 1 | 0:00–0:45 | Pukáč | Úvodná stránka, posunúť na mapu, kliknúť **Zobraziť interaktívnu mapu** | Problém a cieľ: tematické trasy Slovenskom s príbehmi miest, vyhľadateľné cez Google (statické stránky, SEO), mapa bez cudzích služieb. Na mape sú trasy a ~30 000 miest z OpenStreetMap. |
| 2 | 0:45–1:30 | Pukáč | Pod mapou odškrtnúť **Vrcholy** a **Príroda** (T5-18), ukázať, že adresa sa zmenila (`?skryt=…`) | Návštevník si vypne, čo ho nezaujíma; voľba sa pamätá a dá sa poslať odkazom. |
| 3 | 1:30–2:45 | Vrábel | Trasa **Hlavná os** → mapa → prepínač **Pešo / Na bicykli / Autom po diaľnici / Autom po okreskách** (T5-14) | Trasa sa prepočíta podľa spôsobu presunu z cestnej siete OSM (T5-12, T5-13, T5-20): pešo 822 km · 183 h, autom po diaľnici 985 km · 15 h. Čiara na mape sa zmení. |
| 4 | 2:45–4:00 | Radó | Zastávka **Devín** → časť **Príbeh miesta** → zdroje pod kartou → posunúť na **V okolí** | Príbehová karta zo slovenskej Wikipédie (CC BY-SA, každý článok je uvedený). Miesta v okolí sa počítajú pri builde z našich dát, takže sú v HTML pre Google aj offline (T5-19). |
| 5 | 4:00–5:30 | Kristín | **Plánovač** → Trasa **Hlavná os** → **Pridať zastávky trasy** → otvoriť mapu → kliknúť do mapy → **Zaradiť: za 2.** → **Pridať zastávku** (T5-23) → **⇅ Otočiť smer** (T5-24) → **Zdieľať** (T5-25) | Vlastný výlet: pin z mapy sa zaradí kam chcem, trasa sa prepočíta po cestách priamo v prehliadači (T5-21, T5-22). Celý itinerár je v odkaze – dá sa poslať kamarátovi. |
| 6 | 5:30–6:15 | Šport | DevTools → Network → **Offline** → obnoviť stránku Devína (F5) → kliknúť na mapu | Bez internetu sa ukáže stránka aj mapa, ktorú už návštevník videl (T5-08, T5-09) – napr. na horách bez signálu. Vypnúť Offline. |
| 7 | 6:15–6:45 | Šport | Prepnúť jazyk **EN** na stránke Devína | Celý web je v SK aj EN, prístupnosť WCAG 2.2 AA a výkon kontrolujú testy pri každej zmene (quality-gate, Lighthouse). |
| 8 | 6:45–7:00 | Plško | – | Zhrnutie: čo je hotové v 1. semestri, čo nasleduje (služby pri trase, ďalšie jazyky, dokumentácia). Otázky. |

## Záložný plán

- **Nejde sieť / web:** prejsť scenár podľa snímok v `docs/planning/demo-cp2/` (alebo lokálne `npm run preview`
  s posledným buildom).
- **Mapa sa nenačíta (WebGL):** web sám prepne na statický náhľad mapy – povedať, že je to zámerná záloha pre
  slabé zariadenia, a pokračovať.
- **Trasa v plánovači sa počíta dlho** (graf ciest sa sťahuje prvýkrát, ~4 MB): kým sa počíta, ukázať odkaz
  Zdieľať; pri nácviku (T5-04) otvoriť plánovač raz vopred.
- **Otázka mimo scenára:** odkázať na dokumentáciu (kap. architektúra, ADR) a zapísať do zápisnice.

## Po ukážke

- Zapísať otázky a pripomienky hodnotiteľa do zápisnice (`docs/minutes/`).
- Chyby nájdené počas ukážky založiť v Plane ako úlohy k ďalšiemu sprintu.
