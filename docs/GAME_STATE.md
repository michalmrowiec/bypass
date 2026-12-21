# BYPASS / Rootrun: co już jest w grze (stan 2026-12-14)

> Jedno źródło prawdy o stanie gry. Liczby pochodzą z `src/roguelike.ts`. Gdy coś się zmieni, popraw tutaj.

## 1. Tryby
- `0:daily` (ta sama plansza dla wszystkich w danym dniu, 3 próby zapisane w `bypass:tries`, więc odświeżenie strony ich nie oddaje), `1:training` (5×5 / 6×6 / 7×7) i `2:sprint` (3 / 5 macierzy na czas). Stare tryby, nie ruszamy.
- `3:run` to tryb roguelike opisany niżej (**Contract**). Wejście zawsze zaczyna się od wyboru trybu: obok jest **Rootkit** (sekcja 12), zablokowany do zhakowania 5 firm i pokazany jako pasek postępu `rootkit.pkg`.

## 2. Rdzeń
- Macierz kodów, wybór naprzemiennie wiersz / kolumna, start w górnym wierszu.
- Bufor ma długość zaplanowanej trasy plus zapas (`slack`) z itemów. Rośnie z targetami, nie z rozmiarem macierzy.
- Target to ciągła sekwencja w buforze. Dane za target wg długości: 2 kody → 10, 3 → 25, 4 → 45, 5 → 70, 6 → 100.
- **Wynik macierzy = (dane + płaskie bonusy) × (1 + boosty) × mnożniki.** Na żywo widać podgląd i rachunek.
- Macierz zalicza się od 1 wgranego targetu. Kończy się, gdy żaden target nie jest osiągalny, albo przez **Disconnect** (od 1 targetu).
- Generator gwarantuje, że wszystkie targety są osiągalne. Solver zna itemy (Bridge, Loopback, Repeater, Rewind, Corruption).

## 3. Run
- **Run = jedna firma.** Pokoje mają po kilka macierzy i próg danych (quota). Brak progu kończy run.
- Po każdym pokoju są **2 zamknięte paczki daemonów** (szczegóły w sekcji 6): otwierasz jedną i bierzesz 1 kartę albo nic. Potem **sklep**.
- Ostatni pokój to **SOC** (boss) z ICE z puli firmy.
- **3 iteracje** (`LOOPS`). Po SOC firma się łata („Patch notes”: 1 ICE do losowego pokoju) i rundy lecą od nowa.
  - Progi ×2,5 na iterację (`QUOTA_GROWTH`; wejścia #2 i #3 mają własny wzrost), zaokrąglone do 5.
  - Od 2. iteracji najdłuższy target ma +1 kod.
  - 3. SOC oznacza firmę zhakowaną i odblokowuje następną.
  - Po wygranej przycisk **Endless ›**: run leci dalej (iteracja 4, 5…), progi dalej rosną, łatki dalej przychodzą (jak w 3.), koniec przy pierwszym oblanym pokoju („Endless over”). Wygrana już się liczy; rekord to suma danych. Także w Rootkicie.
- Zapis runu: checkpoint plus log akcji (replay). Jest też eksport i import save'a.
- **Zapis w chmurze** (wskaźnik „cloud: …” na ramce górnego paska i link pod grą, tylko gdy build ma `VITE_CLOUD`): jeden 20-znakowy kod przenosi cały zapis, razem z rozpoczętym runem. Gdy zmieniły się obie strony, gra pyta, którą zostawić. Kod: `src/cloud.ts`, `src/cloudUi.ts`, serwer i instrukcja w `cloud/`. ⚠ Gdy zapis może zawierać coś nowego (przedmiot, daemon, firma, pole `RunState`, `RUN_V`), podnieś `SAVE_V`; test pilnuje tylko list treści.
- Na koniec runu jest podsumowanie (×quota przy każdym pokoju). Rekord to suma danych + czas, widoczny jako „best” na karcie firmy.
- Wybór firmy: karuzela kart 3D. Następna zablokowana firma jest widoczna w pełni, dalsze jako „???”.

## 4. Firmy
Każda firma ma własne kody, logo, etykiety wierszy i kolumn oraz motyw w tle.
- Kody firm: Kestrel `4B 7F C9 1D E5`, Meridian `00 LL 77 H3 5K` (charakter: podwójne), Ashgrove `3s r7 m2 A4 Xk` (charakter: małe litery), Argus `E1 T3 4G 7F B2`, Loopline `M1 C4 R8 X2 U5`, Polaris `N0 F7 J4 V9 K3`. Zasady: różne sylwetki, cyfra może być pierwsza; firma bez charakteru ma najwyżej 1 kod z powtórzonym znakiem; nigdy ta sama litera mała i wielka na jednej planszy.

| firma | pokoje (rozmiar, macierze, próg it1) | ICE bossa | łatki |
|---|---|---|---|
| **Kestrel Logistics** (spedycja) | Reception 5×5·1·20 → Offices 6×6·2·70 → Server Room 7×7·3·190 → SOC 7×7·2·160 | Firewall, Throttle, Blackout | + Corruption |
| **Meridian Health** (szpital) | Lobby 6×6·1·35 → Wards 7×7·2·140 → Records 8×8·2·200 → SOC 8×8·2·270 | + Encryption | + Encryption |
| **Ashgrove & Pike** (kancelaria) | wszystko 5×5: Lobby 1·35 · Mailroom 1·45 · Paralegals 1·55 · Partners 2·155 · **Archive 2·180 (porty)** · SOC 2·240 | + Honeypot, Dead cells | + Honeypot, Dead cells |
| **Argus Telecom** (telekom) | 4–5 krótkich targetów (2–3 kody): Call Center 6×6·2·90 (para portów w jednej matrycy) · **Switching 5×5⇄5×5·2·115 (porty)** · Backbone 6×6·3·300 · SOC 6×6·3·380. **Throttle w każdym pokoju**, Conveyor w Backbone i SOC | poprzednie bez Throttle | + Conveyor |
| **Loopline Metro** (metro) | 2 długie targety (4–5 kodów): Platform 8×4·1·80 · Circle Line 6×6·2·170 (para portów) · Tunnels L·2·220 (para portów) · Interchange 8×4·2·300 (2 pary portów) · SOC 8×4·2·420 (2 komórki Dual) | pula Ashgrove | pula Argusa + Throttle |
| **Polaris Air Control** (kontrola lotów) | 3–4 osobne targety bez wspólnych kodów, krótki obok długiego, długi bufor: Departures 6×6·1·75 · Apron 6×6·2·195 · Radar Room 7×7 bez rogów·3·330 · En Route 7×7·2·400 · SOC 7×7·3·580. **Radar** w trzech ostatnich pokojach | pula Loopline | + Radar |

**Nowe rodzaje plansz wchodzą stopniowo:** najpierw jeden pokój w firmie, w następnej kilka, a dany rodzaj może dominować w jakiejś firmie. Porty i Dual są tylko z talii (bileciki), pokoje różnią się kształtem. Firma testowa **Lab** (tylko dev server): pokój **Dual** i plansze z portami. **Dual cell** (`Size.dual`, `Puzzle.alt`): 1–N losowych komórek ma drugi kod (cienka szara przekątna; połówka pod kursorem miętowa, druga przygaszona); myszką klikasz połówkę, dotykiem i klawiaturą wybierasz z małego menu. Solver sprawdza oba kody; na ## i ** drugi kod znika. Lab ma też: 3 pary portów, **parę portów w jednej matrycy** (`Size.solo`), plansze 4×4 i 7×7 oraz **kształty** (`Size.mask`, `#` = brak komórki: L i krzyż; puste pola są niewidoczne, `Puzzle.mask`; pola `##` z ICE na takich planszach są widoczne normalnie). Pary portów nazywają się losowo z puli prawdziwych portów (`PORT_NAMES` w `ui.ts`, seed z położenia portów).

Każda firma ma ICE poprzedniej i dokłada własne. ICE może też być stałe dla firmy (`always`, w każdym pokoju) albo przypisane do pokoju (`Section.ice`).

### Wejścia (entry vectors)
Przy starcie runu wybierasz wejście firmy (kafelki pod kartą w karuzeli). Każda firma ma 3: domyślne + 2 do odblokowania; łańcuch jak stawki w Balatro: dopiero wygrana na najnowszym otwartym wejściu otwiera następne, wygrana na starszym nic nie odblokowuje (`winUnlocks`) (`entriesOpen`, licznik `bypass:wins`; firma zhakowana przed wejściami liczy się jako 1 wygrana). Rekord osobno dla każdego wejścia (domyślne trzyma stary klucz firmy). Nazwa wejścia jest w nagłówkach runu i w udostępnianym wyniku; +/− w oknie pokoju. Dane w `Company.entries` (`src/roguelike.ts`), odczyt przez `entryOf`.

| firma | 1 (domyślne) | 2 | 3 |
|---|---|---|---|
| Kestrel | Guest Wi‑Fi | Courier tablet: start z Mux v1 (nie do sprzedania); półka 3; quoty ×3,2 na iterację | Dock scanner: `single`/`multi` od Lv2; brak Linkera w sklepie; quoty ×3,5 |
| Meridian | Nurse station | Night shift: tylko rodzina Cron (gdy brak, oferta dopełnia się z poprzedniej); quoty ×3,3 | Phishing: `linked`/`all_linked` od Lv3; brak Disconnect; nic nie do sprzedania; quoty ×3,1 |
| Ashgrove | Client portal | Partner's phone: start z Burner SIM (nie do sprzedania); Dead cells w każdym pokoju; quoty ×3,0 | Paper trail: ICE bossa wybierasz na starcie; każda łatka dokłada drugą regułę; quoty ×2,6 |
| Argus | Shared login | Signal flaw: wszystkie payloady od Lv2; tylko rodzina Runner; quoty ×3,4 | Fibre tap: start z Linker v1 (cała linia nie do sprzedania); brak Wildcard w sklepie; półka 3; quoty ×3,0 |
| Loopline | Turnstile | Loop ticket: start z Loopback v1 (nie do sprzedania); brak Mux w sklepie; quoty ×3,2 | Signal room: tylko rodzina Root; Throttle w każdym pokoju oprócz pierwszego pokoju 1. iteracji; quoty ×3,0 |
| Polaris | Transponder | Ghost flight: tylko rodzina Ghost; quoty ×3,2 | Black box: start z Rewind (nie do sprzedania); Radar w każdym pokoju oprócz pierwszego pokoju 1. iteracji; każda łatka dodaje 2 ICE zamiast 1; brak Wildcard w sklepie; quoty ×2,6 |

Domyślne wejście = gra jak wcześniej, ale puste sloty płacą tylko przez Credit chip w trybie `idle`.

### Plansze z portami
Dwie macierze n×n obok siebie (A po lewej, B po prawej). Linia ruchu zostaje w swojej macierzy; start w wierszu 0 macierzy A. 2 pary portów `⇄1`, `⇄2` (para 1 chłodny hologram, para 2 ciepły). Port ma zwykły kod; po jego picku następny ruch idzie w linii partnera w drugiej macierzy (wziąłeś w wierszu → kolumna partnera, w kolumnie → wiersz partnera). Posadzona trasa przechodzi przez ≥1 port. Pierścień wciąga się w port w Twojej linii i wychodzi z partnera; najechanie podświetla parę.
- Bridge v1 sięga 8 pól wokół ostatniego picku w tej samej macierzy, a po porcie wokół partnera; v2 w obu macierzach. Loopback v1 może wziąć zużyty port, gdy jego partner jest w linii: kod drugi raz do bufora i powrót do macierzy portu (dalej linią przez sam port, bez drugiego skoku). Rewind cofa skok przez port. **Gdzie stoisz:** po porcie u partnera (po powrocie Loopbackiem na samym porcie); od tego miejsca liczą Bridge v1, Mux oraz długość ruchu dla Long jump i Zigzag; Side door: krawędzie A; Corner: rogi obu macierzy; Long jump i Zigzag mierzą ruch po porcie od partnera.
- Łatki nie dają pokojom z portami Firewall, Corruption ani Conveyor (`NO_PORT_ICE`; generator ich tam nie obsługuje).

## 5. ICE
- **Firewall:** zablokowany wiersz albo kolumna `##`, nigdy wiersz 0.
- **Throttle:** bufor −1.
- **Blackout:** targety `??` do pierwszego ruchu.
- **Corruption:** wybór blokuje 4 sąsiadów na N ruchów. Licznik rośnie z łatkami, od 3. łatki blokada jest na stałe.
- **Encryption:** kody `??` poza liniami, w których już wybierałeś (wiersz startowy + wiersz i kolumna każdego wyboru).
- **Honeypot:** pułapka poza trasą, ×0,5 wyniku.
- **Dead cells:** 2–3 martwe pola `##`.
- **Radar:** promień obejmuje jeden wiersz i po każdym wyborze schodzi o wiersz niżej, a potem wraca na górę. Każdy wybór pod promieniem to ×0,8 do wyniku matrycy (`RADAR_MULT`). Nigdy nie startuje w górnym wierszu, a start jest tak dobrany, żeby gotowa trasa trafiała pod niego jak najrzadziej (`radarBeam`). Wiersz promienia jest różowy z jasną dolną krawędzią i ◉ przy etykiecie, następny ma przy etykiecie ↓; w trybie script promień stoi tam, gdzie będzie po zaplanowanych krokach.
- **Conveyor:** jeden wiersz (nigdy górny) to taśma: różowe strzałki biegną wzdłuż górnej i dolnej krawędzi komórek, a etykieta wiersza jest różowa ze znacznikiem `»`. Zużyte komórki taśmy pokazują wyszarzony kod, który akurat pod nimi stoi. Po każdym wyborze jego kody przesuwają się o 1 w prawo, z zawinięciem, także pod zużytymi komórkami; pola `##` stoją. Zaplanowane rozwiązanie uwzględnia przesunięcia. Skrót: przy taśmie wykrywanie „no target left” jest wyłączone.

Wszystkie ICE mogą się sumować. Timeout odrzuciliśmy, bo czas zostaje dla Hot breach.

## 6. Daemony (software, pliki `.dmn`)
- **Sloty:** 4. Piąty daje item Co-processor. Wymiana daemona przy pełnych slotach kosztuje wg rzadkości wyrzucanego: common $2, rare $4, legendary $6.
- **Paczki** (`offerPacks`): 2 zamknięte paczki po 3 daemony (10%: mega, 4 karty), otwiera się jedna. Rodzaj: mix 50%, dwie rodziny 35%, jedna rodzina 15%; obie paczki wyglądają inaczej i nie dzielą kart. Oznaczenie RARE+ (15%) albo LEGENDARY+ (4%) gwarantuje co najmniej jedną taką kartę. Wejście z jedną rodziną daje jedną paczkę. Nagroda „legenda” z bonusu: jedna paczka LEGENDARY ×2.
- **Rzadkość karty:** common 70%, rare 25%, legendary 5%. Ramka i foil zależą od rzadkości.
- Daemon, który wypada z racka (wymiana albo sprzedaż Co-processora), traci swój stack; wzięty drugi raz zaczyna od zera. Painter traci też farbę na planszy.
- **Zasięg:** `◇ matrix`, `▣ room` (przerywana ramka), `∞ run` (stack, podwójna ramka).
- Kolejność daemonów zmienia się przytrzymaniem i przeciągnięciem. Liczy się tylko dla UPS (ratuje pierwszą serię w kolejności slotów).

| rodzina | daemony |
|---|---|
| **Splicer** (nakładanie) | Chain (rare), Compressor, Full stack (legendary), Deflate (legendary), Joker (rare), Saturate ×(1 + 0,2 za slot bufora) (legendary), All-in ×2/×0,5 (rare) |
| **Ghost** (minimalizm) | Overflow (+0,2 boost za pusty slot), Light footprint ×2 (legendary), Silent (+$2 za Disconnect), Cache (rare, stack; zeruje się przy wgraniu wszystkich targetów), No trace ×(1 + 0,25 za wgrany target), gdy każdy kod bufora jest w którymś z nich (rare), Sandbag (rare, room) |
| **Runner** (geometria) | Long jump (+15 data za ruch od końca do końca linii; na planszach o innym kształcie liczą się prawdziwe końce linii), Corner ×1,5, Zigzag (rare), Crawler (+5 data za każdą inną komórkę), Painter (rare; +7 data za każde malowanie, bez limitu poziomów i komórek; pominięta komórka raz zostaje z 20%, drugi raz znika), Circuit ×2, gdy ostatni pick leży w wierszu lub kolumnie pierwszego (legendary), Odometer ×0,05 za komórkę drogi między pickami (legendary), Solder (+4 data za parę wybranych pól obok siebie), Defrag (rare; +0,2 boost za pole z 2+ wybranymi sąsiadami), Zero-fill (legendary; ×(1 + 0,3 za pole z 3+ sąsiadami), bez wymogu kompletu) |
| **Cron** (serie) | Heartbeat (rare), Rotate (+5), Backup (rare), Uptime (+8), Overtime (rare, run: połowa nadwyżki nad próg przechodzi do następnego pokoju), Warm-up (room) |
| **Botnet** (osobne targety, koral) | Spray (+25 data za każdy wgrany target po pierwszym), Fork (×1,5 przy 2+ wgranych, ale nie wszystkich), Parallel (rare; +0,75 boost za wgrany target bez wspólnego kodu, przy 2+), Sweep (rare; ×2 gdy wszystkie wgrane i żadne nie dzielą kodu), Quorum (legendary; ×(1 + 0,5 za wgrany target), gdy 1+ target zostaje) |
| **Root** (uniwersalna, biel) | Baseline (+0,4 boost zawsze), Payroll (+$1 przy 2+ wgranych), Patch (+10 data za wgrany target), Polyglot (rare; ×1,3 + 0,3 za każdą inną rodzinę w slotach), Failsafe (rare; ×1,25, a ×1,6 przy komplecie), Superuser (legendary; ×1,7 zawsze) |

**Solder, Defrag, Zero-fill** (styl „czyść jeden fragment planszy”): sąsiedzi to 4 strony bez skosów, pole `##` z ICE liczy się jako wybrane, brak komórki w kształcie planszy nie. Macierze po dwóch stronach portu nie sąsiadują ze sobą. Na planszy widać pomarańczowe luty między polami i ramkę na polu z 3+ sąsiadami (z Defragiem także słabszą, przerywaną na polu z 2 sąsiadami).

Pełne opisy są w `DAEMONS` w `src/roguelike.ts`.

## 7. Itemy (hardware w racku)
- **Rack:** 4 sloty, dokup do 9 ($2, $5, $7, $9, $11). Sprzedaż za połowę ceny.
- Upgrade v1.0 → v2.0 pojawia się tylko, gdy masz v1.0, i nie zajmuje nowego slotu (chyba że v2 jest większy: Bridge v2 ma 2U).
- **Moduły 2U** (UPS, Compiler, Overclock, Bridge v2) zajmują 2 sloty racka i mają podwójną wysokość; kupno wymaga 2 wolnych slotów.
- Każdy item ma własną ilustrację SVG z animacją na hover (`src/gear.ts`).
- Diody w racku (jak na sprzęcie; miga/pulsuje = możesz działać, świeci stale = informacja):
  - **online** zielona stała: item pasywny;
  - **ready** zielona pulsuje (klik uzbraja); niebieska: tylko teraz, przed 1. ruchem (Wildcard v2, Split, SIM);
  - **armed** pomarańczowa miga: czeka na klik w matrycę;
  - **waiting** pomarańczowa stała: naładowany, ale nie teraz (przed 1. pickiem albo nic w zasięgu, np. Loopback przy samej zużytej `**`);
  - **spent** zgaszona, moduł przygaszony: użyty, do następnej macierzy (SIM do następnego pokoju);
  - **unused** zgaszona, moduł lekko przygaszony: nieużyty, a jego okno minęło (Wildcard v2, Split, SIM po 1. ruchu; reszta po końcu macierzy), wraca w następnej macierzy.

| item | cena | efekt |
|---|---|---|
| Buffer v1/v2 | 4/4 | +1 / +2 slot bufora |
| Short key | 3 | najdłuższy target −1 kod, bufor bez zmian |
| Linker v1/v2 | 4/4 | +1 połączenie targetów; v2 jedno połączenie na 2 kody |
| Wildcard v1/v2 | 4/4 | komórka `**` pasuje do wszystkiego; v1 losowa poza trasą, v2 wybierasz (nie na ×2); jednorazowa, Loopback ani Rewind jej nie powtórzą |
| Data node v1/v2/v3 | 3/3/5 | komórka +15 / +40 data; v3 dwie komórki po +60 |
| Priority v1/v2 | 4/4 | pierwszy wgrany target płaci ×2 / ×4 data |
| Split v1/v2 | 4/3 | przed 1. ruchem tniesz target; v1 w losowym miejscu, v2 tam, gdzie chcesz |
| Side door | 3 | pierwszy wybór z dowolnej krawędzi; na matrycy o innym kształcie (L, krzyż, 8×4) liczy się jej prawdziwy obrys |
| Bridge v1/v2 | 3/4 (v2: 2U) | raz na matrycę skok poza linię; v1 na 8 pól wokół ostatniego wyboru, v2 na dowolną wolną komórkę (pod Encryption widzi tylko 8 pól wokół). Najechanie na gotowy Bridge w racku podświetla zasięg |
| Loopback v1/v2 | 3/3 | ponowny wybór zużytej komórki; v1 w linii, v2 dowolnej |
| Thumb drive v1/v2/v3 | 2/3/4 | +3 / +10 / +25 data za każdy wgrany target |
| Credit chip | 2 | Dwa tryby, przełączane kliknięciem w racku (nie w trakcie macierzy, tryb zamyka się na 1. picku). `pool`: +$1 za pokój rozegrany w całości w trybie pool. `idle`: +$1 za każde 2 puste sloty bufora w macierzy z uploadem (także po Disconnect), max $3 na macierz; złota dioda |
| Ping | 2 | zaznacza start rozwiązania |
| Heatsink | 2 | Corruption krótsza o 1 ruch |
| Burner SIM | 3 | raz na pokój, przed 1. ruchem, nowa macierz (klik w rack) |
| Glob | 4 | jeden kod targetu staje się `**` |
| Repeater | 3 | komórka `×2` (fiolet) wrzuca kod dwa razy |
| Rewind | 4 | raz na matrycę cofasz ostatni pick, kod zostaje |
| Mux | 3 | raz na matrycę następny ruch w tej samej albo krzyżującej się linii |
| Co-processor | 8 | +1 slot daemona |
| Null pad | 3 | +8 data za każdy pusty slot bufora w matrycy z uploadem |
| Zip tie | 4 | target dzielący kod z innym wgranym płaci +50% data |
| UPS (2U) | 4 | jeden ładunek: pierwsza seria daemona (w kolejności slotów), która by się przerwała, zostaje (w tej matrycy płaci swoje stacki, ale nie rośnie; UPS w racku gaśnie od razu); potem bateria jest rozładowana (czerwone ogniwa i dioda), nowa w sklepie za $1; sprzedaż: naładowany $3, rozładowany $2 |
| Hotkey v1/v2 | 3/3 | w sklepie wiążesz payload; dopóki jest w racku, ten payload ma +2 / +3 poziomy |
| Compiler (2U) | 6 | co 3. punktujące zagranie payloadu daje mu +1 poziom na stałe |
| Bitshift | 3 | raz na matrycę, przed 1. ruchem, obracasz kody jednego targetu (`A B C` → `B C A`), ile razy chcesz |
| Overclock v1/v2 (2U) | 7/4 | ×1,5 / ×1,8 na każdej matrycy |
| Exploit v1/v2 | 3/3 | 1 / 2 komórki `$` (złote) w matrycy; pick daje +$1, także bez uploadu |
| Snapshot | 5 | raz na pokój, po matrycy z kompletem: przycisk w podsumowaniu daje tę samą planszę jeszcze raz, z całą twoją trasą (też z krokami itemów) jako skryptem |

**W skrypcie:** Bridge, Loopback, Mux, Wildcard v2 i Rewind użyte podczas pisania skryptu stają się jego krokami, a `./run` sam ich używa. Split i Bitshift działają od razu.

### Talia żetonów kodów (od 2026-12-17)
- Talia jest **w każdym runie**: Contract i Rootkit (od 2026-12-20; wcześniej osobny tryb Deck). Run Contract zapisany przed tą zmianą kończy się po staremu, bez talii.
- Run ma **talię żetonów**: żeton = kod + ulepszenia. Start: po `⌈największa plansza firmy / 5⌉ + 2` każdego kodu (Kestrel 60, Meridian 75).
- Każda matryca **losuje rękę** bez zwracania: tyle żetonów, ile plansza ma pól, i generator układa planszę z tych kodów (trasa i targety też). Gdy talia jest mniejsza od planszy, brakujące pola są **puste** (dziury poza trasą, nigdy cały rząd czy kolumna).
- **Podłoga talii** `⌈0,8 × największa plansza⌉` (Kestrel 40, Meridian 52): niszczarka nie zejdzie niżej i zawsze zostają ≥2 różne kody.
- Ulepszenia żetonu (na stałe, do końca runu):
  - **Compressed**: pick nie zabiera slotu bufora (bufor +1). Na polu cyjanowe strzałki przy kodzie: `>C9<`.
  - **Dual**: drugi kod do wyboru, stały dla żetonu.
  - **Port**: żeton to jeden koniec pary portów w tej samej matrycy; bilecik Port otwiera parę od razu (drugi koniec losowo, tak żeby plansza dalej była do przejścia). Najwyżej 3 pary; nie w pokojach z Firewall, Corruption albo Conveyor.
  - **Sleeper**: zbiera +2 danych za każdy pick w każdej matrycy; na trasie matrycy z wgraniem wypłaca całość (linia „deck” w rachunku) i zaczyna od 0. Pula widoczna w rogu pola („s+N”).
  - **Keepalive**: +0,2 boosta w każdej matrycy, w której kod leży na planszy i nie został wybrany (kopie się sumują, linia „deck”). Na polu podkreślenie w kolorze boosta.
- Ulepszenia **łączą się** na jednym żetonie („pro” kody) i każde ma własne miejsce na polu: strzałki przy kodzie, „s+N” w lewym górnym rogu, skos Duala, ramka portu, podkreślenie. Clone kopiuje komplet.
- **Pokoje nie mają własnych portów ani pól Dual** (te są tylko z żetonów; wyjątek: testowy Lab), a wyróżnia je kształt: Archive = H (32 pola), Call Center = podkowa, Circle Line = pierścień, Tunnels = L, Platform, Interchange i SOC Loopline = długie 8×4. Switching to zwykłe 6×6. Runy zapisane wcześniej kończą na starych pokojach (`OLD_ROOMS`, `RunState.shaped`).
- **Ściana a brak kodu:** wycięty obszar pokoju ma jedną cienką ramkę dookoła (wszystkie tryby, klasa `void`); pole, na które w talii zabrakło kodu, to slot z przerywaną ramką i `--` (klasa `bare`, `Puzzle.holes`).
- **Bileciki** (jeden na sprzedaż w każdym sklepie, we własnym miejscu nad półką, obok Rerolla; wszystkie $1; schowek max 3, nie zajmują racka). Reroll półki losuje też inny bilecik, po zakupie miejsce jest puste do następnego sklepu. Szanse (`TICKET_ODDS`): Compress, Fork, Port po ok. 10%, reszta po ok. 17%. Compress / Fork (Dual) / Port (Port) / Sleeper / Keepalive: wybierasz pole z żetonem; Clone / Shred: klikasz slot bufora, a po matrycy z wgraniem kod z tego slotu dostaje kopię albo wypada z talii. Używane tylko przed pierwszym pickiem; rząd przycisków pod buforem, Esc rozbraja.
- Plansza z talii jest trochę trudniejsza (trasa zużywa z ręki kody potrzebne do targetów: ok. 17% pól z najczęstszym potrzebnym kodem zamiast 20%), więc slot racka kosztuje $1 mniej (Contract i Rootkit).
- Katalog ma zakładkę **deck**: liczba żetonów per kod, ulepszone żetony, podłoga, trzymane bileciki.
- Stare zapisy Rootkita dostają świeżą talię (bieżąca matryca startuje od nowa); zapisy Contract zostają bez talii.
- Rewers karty firmy pokazuje wielkość startowej talii (`deck: 60 codes, 12 of each`).

### Payloady i patch.zip
Każda matryca z uploadem gra jeden payload, najwyższy pasujący z listy. Poziom 1 daje bazę danych, każdy następny dokłada tyle samo danych i mnożnik.

| payload | warunek | data za poziom | mnożnik za poziom |
|---|---|---|---|
| `all_linked.bin` | wszystkie targety, 2+ dzielą kody | 8 | 0,05 |
| `all_targets.bin` | wszystkie targety | 7 | 0,05 |
| `linked.bin` | 2+ targety dzielą kody | 5 | 0,05 |
| `multi.bin` | 2+ targety | 4 | 0,1 |
| `single.bin` | 1 target | 2 | 0,05 |

**patch.zip** w sklepie: $1, najwyżej 1 na wizytę, 3 losowe payloady, bierzesz jeden (+1 poziom, 15%: +2).

## 8. Bonusy (cele bonusowe)
- **1 matryca na iterację** (`BOUNTIES_PER_LOOP`), nigdy w SOC ani na pierwszej matrycy runu. Na starcie pokazuje się plansza celu, która znika po kliknięciu „Got it” albo po pierwszym ruchu.
- **Cele:**
  - **Surgical:** wszystkie targety w liczbie picków nie większej niż zaplanowana trasa.
  - **Corners:** start i koniec w rogu.
  - **Clean:** upload z 3+ pustymi slotami bufora.
  - **Full house:** wszystkie targety przy pełnym buforze.
  - **Bare hands:** upload bez użycia itemu.
  - **Tiptoe:** żaden ruch dłuższy niż 2 pola.
  - **Wild:** 2 targety przez `**`; tylko z Wildcardem.
- **Nagroda:** na podsumowaniu klikasz „Roll reward”, losują się **2 nagrody** i wybierasz jedną. Dalej da się przejść dopiero po odbiorze.
  - +$5;
  - 3 darmowe rerolle (zajmują najtańsze płatne kroki rosnącej ceny);
  - +2 stacki na każdym daemonie ze streakiem (tylko gdy masz taki daemon);
  - paczka LEGENDARY ×2 zamiast następnej oferty (gdy legend już brak: najrzadsze, co zostało);
  - +2 poziomy (25%: +3) najczęściej granego payloadu;
  - 2 bileciki do wyboru ze wszystkich, też dwa takie same (tylko gdy w schowku są 2 wolne miejsca);
  - **ładunek ×2 data**: consumable w cyjanowej ramce, aktywowany ręcznie na dowolnej późniejszej matrycy, 1 na matrycę, ładunki się zbierają.
- Odebrane bonusy są oznaczone w następnej ofercie i sklepie. Pokój, w którym był bonus, ma szary badge w kontrakcie.

## 9. Ekonomia
- **Nadwyżka:** $1 za każde 20 danych ponad próg, maks. $2 na pokój.
- **Inne źródła:** +$2 za pokój; +$2 za matrycę z wgranymi wszystkimi targetami; wcześniejsze wyjście z pokoju $1 za pominiętą matrycę, $3 jeśli w pokoju był full.
- **Sloty racka:** $2, $5, $7, $9, $11, maks. 9.
- **Puste sloty bufora:** płacą tylko z Credit chip w trybie `idle`: $1 za każde 2, max $3 na macierz (także po Disconnect). Daemon Silent daje +$2 za Disconnect niezależnie od Credit chip.
- **Układ sklepu** (jeden ekran, bez scrolla): po lewej Twoje daemony, rack, sloty, wybór payloadu Hotkeya i bateria UPS; po prawej bilecik z Rerollem, półka i patch.zip. Otwarty patch.zip zwija bilecik i półkę do jednej linii. Do 900 px szerokości jedna kolumna: sprzęt chowa się pod linijką „daemons · slots”, a na czas patch.zip półka i bilecik znikają.
- **Koszty:** pierwszy reroll w wizycie darmowy, potem $1, $2, $3… (od nowa w następnym sklepie); półka ma 4 itemy. Itemy odrzucone rerollem mają ×0,25 szansy w tej samej wizycie (za każde pokazanie) i na pierwszej półce następnego sklepu (`SKIPPED_ODDS`); ulepszenie posiadanego itemu ma ×1,5. Kłódka na 1 itemie trzyma go do następnego sklepu. Nowe paczki pomijają daemony z poprzedniej oferty.

## 10. UI (najważniejsze)
- **Dwa style:** `glass` (szkło, paczki i patch.zip w 3D) i `classic` (płaski); przełącznik w nagłówku. Każda nowa grafika musi działać w obu.
- **Sudo** (`src/sudo.ts`): AI gracza komentuje run w dymku, najwyżej 1 wiadomość na pokój i 3 na run (5 przy świetnych zagraniach). Historia i wyłącznik: przycisk w nagłówku.
- **Kontrakt:** pokoje, pola z wynikami macierzy, ICE i łatki, badge bonusu, licznik kredytów i danych pokoju.
- **Bufor:** licznik `n/l` (z Throttle). Sloty z itemów mają delikatną przerywaną ramkę, zabrane przez Throttle są czerwone `##`.
- **Podgląd daemonów pod macierzą:** wartość teraz, przyrost albo utrata.
- **Podświetlanie kodów:** kod spod kursora jest podkreślony w targetach. Najechanie na kod w targecie obrysowuje jego komórki w macierzy.
- **Podsumowania:** osobne po matrycy, po pokoju i po runie. Na każdym jest przycisk **View matrix** (Esc albo klik wraca).
- **ICE w kontrakcie:** ICE stałe firmy jest przy jej nazwie („every room”), ICE pokoju przy pokoju. Karta firmy pokazuje oba.
- **Pozostałe:** katalog z zakładkami daemons / items / bonuses (z listą nagród) / ice, wyszukiwarką i daemonami po rodzinach i rzadkości, tooltipy, briefing z animowanym hakerem, motywowy scrollbar.

## 11. Narzędzia
- **Symulator balansu v2** (lokalnie, poza repo): `npx vitest run .notes/sim.test.ts`, wynik trafia do `.notes/sim-out.txt` (kilka–kilkanaście minut, najwyżej 4 procesy naraz).
  - Boty grają pełne runy, które mogą przegrać. Profile to **wzorcowe buildy ponad rodzinami** (`ALL_PROFILES` w `sim.test.ts`): wagi daemonów (3 rdzeń, 2 dobry, 1 zapchajdziura), itemy w kolejności zakupu i styl trasy. Są ghost (`short`), full (`all`, komplet targetów), runner i combo (`**` + Loopback, `max`) oraz „pierwszy z oferty” jako naiwny gracz. Od mocnych do słabych dodatkowo: stack (wszystkie mnożniki na komplet + Co-processor), sniper (ghost z Priority), cron (streaki), painter (Painter + płaskie dane) i casual (płaskie bonusy, narzędzia v1 grane słabiej).
  - Bot otwiera paczkę, której rodziny mają wyższą średnią wagę we wzorcu, i bierze z niej daemon o najwyższej wadze, a przy pełnych slotach wymienia najsłabszy ($2/$4/$6 wg rzadkości), gdy oferta jest wyraźnie lepsza. Daemony „na kasę” (Silent u ghosta) są warte tylko w 1. iteracji. Credit chip kupuje w 1. iteracji i sprzedaje potem; na trasach `short` ustawia go na `idle`, inaczej `pool`. `SIM_ENTRY` (0/1/2) wybiera wejście w każdej firmie. Itemy z planu kupuje zawsze, zapychacze spoza planu zostawiają 1 slot na brakujące narzędzie; z wolną kasą (zostawia $2 na wymianę daemona) dokupuje slot racka i kupuje dalej; gdy nie stać go na slot, sprzedaje moduł spoza planu, by kupić planowany. Casual ma narzędzia v1, ale krótsze przeszukiwanie (150 węzłów) i 16% błędów. Z pokoju wychodzi wcześniej (po quota, +$1 za pominiętą macierz), chyba że ma Overtime, daemon ze streakiem albo przed nim cel bonusowy.
  - **Błędy gracza** (`SIM_ERR`, domyślnie 0,08): w 8% macierzy bot gra losową inną znalezioną trasę z co najmniej 60% danych najlepszej (przed daemonami), np. bez jednego targetu. Nieużyty Rewind lub Loopback naprawia błąd. Raport podaje win rate bez błędów (`clean`) i z błędami (`err`). Przebieg trwa ok. 2 min.
  - ⚠ Po dodaniu lub zmianie daemona albo itemu trzeba zaktualizować wzorce. Raport wypisuje daemony i itemy, których nie używa żaden wzorzec.
  - Ruchy idą przez reguły gry (`applyPick`, `rewind`, `canPick`), ocena przez `scoreMatrix`. Krótki DFS (400 węzłów na macierz) znajduje dobre trasy, ale nie zawsze najlepsze, jak człowiek.
  - Raport: win rate, gdzie runy umierają, mediana ×quota najciaśniejszego pokoju w każdej iteracji, ile razy trasa użyła każdego narzędzia.
  - Szybkie testy: `SIM_RUNS`, `SIM_CO=0,2`, `SIM_PROFILES=ghost,cron`, `SIM_BUDGET`.
  - Obsługuje całą zawartość gry przez jej własne reguły: wszystkie itemy, daemony, cele bonusowe z nagrodami (ładunek ×2, stacki, legendary, $, rerolle), rerolle sklepu i wszystkie ICE. Bot widzi tylko to, co gracz: pod Blackout pierwszy pick na ślepo (komórka z Pinga, inaczej kolumna z najwięcej różnymi kodami), pod Encryption gra krok po kroku przez widoczne komórki (a bez postępu odkrywa planszę). Ping kupuje z priorytetem, gdy w kontrakcie jest Blackout. `SIM_SEEALL=1` przywraca bota, który widzi wszystko. Pełny przebieg trwa ok. 3–4 min.
- **Testy:** `npm test` (tylko `src/`; symulator z `.notes` trzeba wołać osobno). Przechodzą też przed każdym deployem na GitHub Pages.

## 12. Tryb Rootkit
- Te same firmy, pokoje, ICE, daemony i itemy co w Contract, zawsze na wejściu #1. Na czas testów ekran wyboru trybu ma trzeci kafelek „Rootkit · test”, widoczny tylko póki tryb jest zamknięty (do usunięcia przed wydaniem). Osobne rekordy (`rootkit/<firma>`) i osobne odblokowanie firm (`bypass:breached:rootkit`): na starcie tylko Kestrel, wygrana otwiera następną; wejść nie odblokowuje.
- Progi wyższe niż w Contract: ×1,5 od 1. iteracji i ×10 na iterację (`ROOTKIT_QUOTA`), bo service mocno podbija wyniki.
- Run zaczyna się ze **Server blade v1** w racku. Serwera nie da się sprzedać. Ulepszenie to stały przycisk w każdym sklepie (nie trafia na półkę): v1 / v2 / v3 = 40 / 60 / 100% CPU, 2U / 2U / 3U, v2 za $5, v3 za $7. Zajmuje sloty racka, dlatego rack ma na starcie 2 sloty więcej.
- Na serwerze działa **service**: program „gdy X, to Y” z bloczków. Układa się go przed runem i w każdym sklepie („edit service ›”), w trakcie matrycy można go tylko przeczytać (klik w serwer w racku). Service ponad CPU serwera blokuje „Start the run” i „Continue” w sklepie; z edytora do sklepu można wrócić, np. po ulepszenie serwera.
- **Bloczki** (`BLOCKS` w `src/service.ts`, 1 punkt = 2% CPU, kolejna kopia tego samego bloczka kosztuje o połowę więcej):
  - haki: start matrycy, wybór pola, upload targetu, komplet targetów, `when no target is left in reach` (raz, gdy brakuje targetu i żadnego nie da się już wgrać), Disconnect, koniec matrycy;
  - warunki: kod, długość ruchu, liczba uploadów, puste sloty bufora, `if this is the last matrix of the room` (**v2**);
  - akcje: +5 data, +0,1 boost, +$1 (raz na pokój, także bez uploadu); „double the next block”;
  - liczniki R1, R2… (numery zawsze bez luk): `add … to this counter` (dodaje przy każdym uruchomieniu, od 0 w każdej matrycy), +2 data za punkt podłączonego licznika, +0,05 boost za punkt (**v2**), `keep the wired counter for the whole room`, czyli sejf (**v2**);
  - zasada „matrix won't end: keep picking” (**v3**, pod kompletem albo pod „no target left in reach”): gra się dalej, do pełnego bufora, braku ruchu albo Disconnect (dla daemonów to zwykły koniec, nie Disconnect).
- Bloczki oznaczone v2 i v3 odblokowuje ta wersja serwera; w palecie widać je od początku, z plakietką jak na itemach. v1 to proste bloczki i podstawowy licznik, v2 pełnia możliwości, v3 smaczki.
- Każdy efekt odpala się najwyżej 5 razy na matrycę; liczniki i sejfy bez limitu.
- **Każdy punkt licznika idzie tylko w jedną stronę:** albo zostaje wypłacony, albo przełożony do sejfu. Wszystkie wypłaty pod tym samym zdarzeniem czytają pełny licznik, a potem punkty znikają. Gdy jeden licznik zasila wypłatę i sejf, dostaje je bloczek stojący wyżej. Matryca bez targetu niczego nie wypłaca i nie zużywa.
- Kolejność zdarzeń po wyborze: pole → upload (raz na target) → komplet → koniec. „When a matrix ends” działa tuż przed wynikiem, więc podgląd wyniku już go liczy.
- Rewind nie cofa tego, co service już zrobił.
- Rachunek ma wiersz `service`, konsola linie `svc›`.
- Kod: `src/service.ts` (silnik, bez DOM), `src/serviceEditor.ts` (edytor). Symulator jeszcze nie zna tego trybu.
