# Övningsklocka

En fristående, mobilanpassad webbapp som läser en CSV-fil eller en bild av en tabell och visar övningar med nedräkning. Filer och bilder behandlas lokalt i webbläsaren och skickas inte någonstans.

Ljudsignalen är avstängd från början. Slå på den med knappen under övningsrutan för pip vid de sista tre sekunderna och en ljusare signal när nästa övning börjar.

## CSV-format

Första raden ska innehålla kolumnerna `text`, `tid` och `färg` (rubriken `farg` fungerar också). Tid anges i hela sekunder. Färger kan anges med svenska namn, till exempel `vit`, `svart`, `röd`, `grön`, `blå`, `gul`, `orange`, `lila`, `rosa`, `brun`, `grå`, `turkos`, `ljusblå`, `mörkblå`, `ljusgrön` och `mörkgrön`. CSS-färgnamn fungerar också.

Färgkoder kan anges i flera CSS-format:

- Hex: `#F00` eller `#FF0000` (röd). Längre hex-format med alfakanal stöds också, till exempel `#FF000080`.
- RGB: `rgb(255, 0, 0)` eller `rgba(255, 0, 0, 0.5)`.
- HSL: `hsl(0, 100%, 50%)` eller `hsla(0, 100%, 50%, 0.5)`.

Om CSV-filen använder komma som kolumnavgränsare behöver RGB- och HSL-värden med kommatecken omges av citattecken:

```csv
text,tid,färg
Värm upp,30,orange
Andas lugnt,60,"rgb(46, 125, 50)"
Röd övning,30,"hsl(0, 100%, 50%)"
```

CSV-filer med komma, semikolon eller tabb som kolumnavgränsare stöds.
Se `ovningar-exempel.csv` för en färdig exempelfil.
CSV-exporten använder semikolon, rubrikerna `Text;Tid;Färg` och UTF-8 med BOM.

## Läsa in en bild

På telefonen kan du välja **Ta en bild av tabellen** för att öppna kameran eller välja en befintlig bild. Efter att bilden öppnats kan du dra över kalkylbladet för att markera bara tabellen och utesluta knappar, text och annat runtomkring. Ta med rubrikraden `text`, `tid`, `färg` och alla övningsrader. Appen justerar kontrast vid behov, filtrerar tydligt bildbrus och korrigerar mindre rotationer före svensk/engelsk textigenkänning. Flera textrader inom samma övning slås ihop med hjälp av tidens och färgens position. Om en tid inte känns igen behålls raden med tom tid för manuell ifyllnad. Osäkra rader markeras för manuell kontroll och raderas inte. Textigenkänningen körs lokalt på enheten. Första gången hämtas OCR-biblioteket och språkmodellen från internet; själva bilden lämnar aldrig enheten. Granska och rätta de avlästa värdena innan du sparar dem som CSV eller startar klockan.

Du kan också kopiera celler direkt från Excel och klistra in dem under **Klistra in skannad text eller Excel-tabell**. Ta med rubrikraden `Text`, `Tid` och `Färg`; Excel kopierar kolumnerna som tab-separerad text. Mobilens inbyggda textskanning kan också kopieras och klistras in där. Granska alltid resultatet.

## Tester

Öppna `tests/ocr-tests.html` i en webbläsare. Testerna kontrollerar OCR-kolumner och radgruppering, osäkra rader samt CSV-format och återinläsning.

## Starta på datorn

Från mappen `ovningsklocka`, kör:

```powershell
python -m http.server 8000
```

Öppna sedan `http://localhost:8000` i en webbläsare. Välj en CSV-fil för att starta direkt, eller välj en bild för att granska och spara den som CSV först.

## Använda på telefon

Publicera mappens innehåll på en webbserver med HTTPS och öppna adressen på telefonen. Välj **Lägg till på hemskärmen** eller **Installera app** i webbläsarens meny för att lägga appen på hemskärmen. Efter första besöket kan appens gränssnitt även öppnas offline. Övningsfilen väljs på nytt när du startar en ny session.
