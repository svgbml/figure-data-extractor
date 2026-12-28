# Grafiekuitlezer

Haalt de getallen terug uit een grafiek in een artikel, voor als de ruwe data er niet bij zit. Open een PDF of een schermafbeelding, klik op een reeks en sla de waarden op als tabel.

*English: gets the numbers back out of a graph in a paper. Use the English button at the top right.*

<!-- screenshots:start -->
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/overview-dark.png"><img src="docs/screenshots/overview.png" alt="Het voorbeeld in Grafiekuitlezer" width="1200"></picture>
<!-- screenshots:end -->

## Gebruiken

1. Download `Figure-Data-Extractor.html` bij [Releases](../../releases/latest).
2. Dubbelklik op het bestand. Het opent in je browser.
3. Sleep een PDF of afbeelding in het venster, of plak een schermafbeelding met Ctrl+V.
4. Bij een artikel: ga naar de pagina en sleep een kader om de grafiek.
5. Vergelijk de gele linialen met de getallen langs de assen. In een PDF vindt het programma de assen vaak zelf; anders geef je op elke as twee punten aan.
6. Kies *Punten*, *Lijn* of *Staven* en klik op wat je wilt uitlezen.

Installeren is niet nodig. Op het startscherm staat een verzonnen voorbeeld.

## Wat het kan

- **Precies uit een PDF lezen.** Is de grafiek als lijnen in de PDF opgeslagen, dan leest het programma die coördinaten. Er wordt dan niets in pixels gemeten.
- **Meten in een afbeelding.** Bij een PNG, JPG of scan zoekt het punten, lijnen en staven op kleur en vorm.
- **Een leesfout bij elke waarde.** Die volgt uit de grootte van een pixel en uit hoe precies de assen vastliggen.
- **Foutbalken** aflezen, en een SEM of 95%-betrouwbaarheidsinterval omrekenen naar SD als je n invult.
- Gewone, logaritmische en datumassen, namen onder staven, liggende staven en scans die scheef staan.
- Opslaan als CSV, kopiëren naar Excel, je werk bewaren om later te controleren, en een tekst voor de verantwoording in je verslag kopiëren.

## Verschil met andere programma's

[WebPlotDigitizer](https://automeris.io/docs/) is uitgebreider: het kan ook kaarten, polaire en ternaire grafieken aan. Gebruik dat als dit programma tekortschiet. Dit programma richt zich op artikelen: het leest de lijnen uit de PDF zelf, geeft per waarde een leesfout en rekent foutbalken om naar SD. Uitlezen met software komt beter overeen met de brondata dan schatten op het oog ([Jelicic Kadic e.a., 2016](https://pubmed.ncbi.nlm.nih.gov/26780258/)).

## Internet en updates

Je bestanden blijven op je eigen computer. Zodra je een bestand opent, blokkeert de browser elke verbinding. Het kijkt hoogstens één keer per dag bij GitHub of er een nieuwe versie is; uitzetten kan bij *Uitleg*. Met *Bijwerken* vervangt het zichzelf in Chrome en Edge. In andere browsers download je zo het nieuwe bestand.

## Waar je op moet letten

- Een fout in de assen werkt door in alle waarden. Vergelijk dus altijd de linialen.
- De leesfout gaat over het aflezen, niet over de meetfout van het onderzoek.
- Een grafiekprogramma kan een lijn vereenvoudigen voor het de PDF opslaat. De hoekpunten zijn dan niet precies de metingen.
- Punten die helemaal onder een ander punt liggen, vindt het in een afbeelding niet. Lopen foutbalken van twee reeksen door elkaar, controleer ze dan.
- Bij driehoekjes verschilt per grafiekprogramma wat het midden is. Die krijgen daarom een grotere leesfout.
- Bij gestapelde staven krijg je de bovenkant van elk stuk.
- Sommige gescande PDF's blijven leeg. Plak dan een schermafbeelding.

### Waarop het is getest

| Test | Uitkomst |
| --- | --- |
| PDF's uit matplotlib, R en ggplot2 met bekende waarden | waarden en foutbalken op minder dan 0,1% van de as; driehoekjes binnen hun leesfout |
| 40 gemaakte afbeeldingen (90 tot 220 dpi) met 637 punten | 635 gevonden, 6 te veel; bij 98% lag de echte plek binnen de leesfout |
| Figuur 1 uit [Patil (2021)](https://doi.org/10.21105/joss.03167), met de gemiddelden in de figuur gedrukt | gelezen 3700,64, 3733,08 en 5075,92; gedrukt 3700,66, 3733,09 en 5076,02 |

Alleen getest in Chromium. Niet getest: Firefox, Safari, echte scans op papier, en PDF's uit GraphPad Prism, Excel of Origin.

## Voor ontwikkelaars

Het is JavaScript in de browser, omdat er dan niets geïnstalleerd hoeft te worden en de browser afbeeldingen zelf kan openen. `shapes.js` leest de lijnen uit een PDF, `pixels.js` meet in een afbeelding, `axes.js` rekent om naar waarden, `app.js` is de interface. `test-files/` bevat verzonnen grafieken en de scripts die ze maken. De bestanden die met `kit` beginnen zijn in elke tool uit [tool-starter](https://github.com/svgbml/tool-starter) hetzelfde.

PDF's worden geopend met [pdf.js](https://github.com/mozilla/pdf.js) van Mozilla (Apache License 2.0, zie `vendor/LICENSE-pdf.js.txt`). `vendor/make.sh` maakt `vendor/pdf.js`.

```
node --test       # tests
node build.js     # maakt dist/Figure-Data-Extractor.html
node look.js      # opent het programma in een browser en maakt schermafbeeldingen (heeft Playwright nodig)
```

Nieuwe versie uitbrengen: verhoog `version` in `tool.js`, beschrijf de wijziging in `release-notes.md` en start bij *Actions* de workflow *Release*. Die maakt de release en zet het programma op de branch `program`, waar de updater kijkt.
