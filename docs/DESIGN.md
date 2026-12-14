# BYPASS: zasady projektowe i bank pomysłów

## 1. Zasady nadrzędne
1. **Rdzeń mechaniki się nie zmienia:** macierz, naprzemienność wiersz / kolumna, bufor, targety.
2. **Nie robimy kopii 1:1** Cyberpunk 2077 ani Balatro. Bierzemy tylko ogólną koncepcję roguelike (run → etapy → sklep → synergie), wykonanie jest własne.
3. **Ulepszenie to nowa reguła, którą gracz bierze pod uwagę przy planowaniu.** Musi być przewidywalna, widoczna przed ruchem i dać się wyjaśnić jednym zdaniem. Nie mieszamy zasad bez celu.
4. **Kluczowe uczucia:**
   - *planowanie → wykonanie*: „rozwiązałem coś trudnego”;
   - *clutch pod presją*: tylko w wydzielonych momentach (Hot breach);
   - domyślnie spokojne planowanie.
5. **Snowball:** dobre decyzje dają silniejszy build, ze słabych da się wyjść.
6. **Łatwe do zaliczenia, trudne do maksa** („optymalizacja zamiast spełnienia”). Służą temu cele bonusowe, rekordy, rzadkość i daemony per pokój.
7. **Efekty widoczne na matrycy są najlepsze**, np. `**` i `×2`. Chcemy ich jak najwięcej.
8. **Archetyp buildu nie może wisieć na jednym rzadkim daemonie.** Każdy archetyp powinny wspierać 2–3 daemony różnej rzadkości.
9. **Meta-progresja daje mądrzejszego gracza, nie silniejszą postać.** Odblokowania tak, stałe bonusy mocy nie.
10. **Macierz to decyzja, nie tylko zagadka.** Jeśli każdy build idzie tą samą ścieżką, build tylko dolicza liczby. Plansza powinna mieć 2–3 sensowne trasy o różnych profilach, a gracz wybiera tę, która pasuje do jego buildu i stanu runu. Trasa na wszystkie targety zostaje gwarantowana.
11. **Wysiłek ≈ nagroda.** Archetypy (splicer, ghost, runner, cron) mają mieć podobne szanse przy różnym stylu gry. Leniwa ścieżka (krótkie targety, pusty bufor, szybki disconnect) nie może bić pełnego planowania.

## 2. Kolory (mają znaczenie w grze)

| kolor | znaczenie |
|---|---|
| miętowy | ruchy, UI, bonus objective (odwrócony tag + maszerująca ramka) |
| różowy | wildcard `**`, „źle”, ICE, burn, boost |
| cyjan | consumable (ładunek ×2), dodatkowe sloty bufora, rare |
| fiolet `--violet` | Repeater ×2, nic więcej |
| złoty | **tylko kasa** (legendary to perłowy holo); gracz kojarzy go z $ |
| limonka | rodzina cron (np. Rotate) |
| niebieski (`--data`) | wartości data |
| koral | rodzina Botnet |
| biel | rodzina Root |

Nowy efekt na matrycy dostaje **nowy, wolny kolor** albo wyraźny tag.

**Ikony itemów:** wersja v2.0 ma małe akcenty: zielone części (piny, paski USB), różowe diody i różowy celownik; nigdy całe ramki. Klasa `.gear.v2` jest nadawana każdemu id kończącemu się na `2`. Wersja v3.0 dostanie w przyszłości własny, inny akcent.

## 3. Nazewnictwo i fabuła
- Gracz to **pentester / red team**, a firmy same zlecają mu kontrakt. Możliwy twist: podejrzany zleceniodawca.
- **Daemon** oznacza pasywne ulepszenie (proces w tle w Uniksie). **Breach** jako słowo jest OK.
- **Unikamy:**
  - frazy „Breach Protocol”;
  - słów z Balatro: ante, blind, joker*, chips/mult, planet, tarot, voucher;
  - mechanik 1:1 z Balatro: $ za niewykorzystane ręce, odsetki, „skip blind”, Blueprint.

  *Daemon Joker już jest. Do przemyślenia przy ostatecznym nazewnictwie.
- **Software i hardware:** daemony (darmowe) zmieniają, jak liczą się punkty. Itemy (płatne, w racku) zmieniają matrycę, ruch albo ekonomię. Itemy nie mają rodzin.

## 4. Bank pomysłów (niezdecydowane, na później)

**Nowe kształty plansz** (porty, L, krzyż, 8×4 i Dual są już w grze, patrz GAME_STATE):
- **Porty, dalszy ciąg**: każda połowa z innymi kodami i innym ICE; ICE, które chowa numer pary.
- **Macierze sprzężone** ⭐: wybory na zmianę w A i B; linia wybrana w A wyznacza linię w B i odwrotnie. Wygląda groźnie, a jest prosta dla kogoś, kto zna zasady. Kandydat na bossa.
- **Kształty**: zostały pierścień i plansza z dziurami.
- **Hex**: 3 osie zamiast 2, ruch rotuje po osiach. Ta sama mechanika, inne myślenie.
- **Łańcuch macierzy w pokoju**: bufor przechodzi dalej, target można zacząć w jednej i skończyć w drugiej. Na później.
- 3D: patrz „Firmy” niżej; ryzyko czytelności na telefonie.

**Warianty macierzy:**
- Wrap (torus);
- Gravity (kody opadają);
- Mirror (wybór wypala lustrzane pole);
- Linked pairs;
- Rotate co N ruchów;
- Shift aktywnego wiersza;
- Dual start (wiersz 0 albo kolumna 0);
- Locked lanes.

**Hot breach:**
- 5×5 / 6×6 na czas, daemony nie liczą punktów, ukończony cel dolewa czasu.
- Nagrody progowe: przy wszystkich celach wybór 1 z 3 rzadkich nagród. Nagrody przyspieszają build, ale nie są warunkiem wygranej.

**Wyróżniki z siatki:**
- implanty w slotach bufora ⭐;
- wywiad przed bossem ⭐;
- mapa budynku zamiast liniowej ścieżki;
- Trace (wykrycie rośnie z ruchami i wywołuje Hot breach);
- pominięcie pokoju za nagrodę (uwaga na „skip blind”).

**Pula kodów, czyli deckbuilding na siatce:**
- dodaj, usuń albo przekonwertuj kod;
- ulepszone kody: złoty, szklany, gorący;
- rodzina Signature (Sniffer, Resonance, Monoculture).

**Daemon pod konkretny kod** (gracz na tak 2026-11-19, do rozpisania): na starcie runu losuje się kod, np. C9; jego komórki świecą cały run, a każdy wgrany daje +data. Potrzebna nazwa: „Exploit” zajął item z komórką `$`.

**Inne daemony:**
- Kernel (+boost za daemony z tej samej rodziny);
- **Crontab** (Cron): co 3. matryca ×3; kandydat na mnożnik dla Night shift.

**Inne ICE:**
- zapisane na później dla Loopline albo Polaris (gracz chce wszystkie): **Flicker** (kod przełącza się między dwiema wartościami), **Decay** (komórki z odliczaniem gasną), **Lock & key** (komórka-zamek otwiera się po kluczu albo po pierwszym targecie), **Mirror** (na portach: pick blokuje lustrzaną komórkę), **Cold storage** (jeden target liczy się tylko, gdy wgrasz go ostatni);
- **poziomy ICE**: wyższy poziom wzmacnia znane ICE, np. Conveyor lvl 2 to dwie taśmy;
- Key rotation (target zmienia kod po N ruchach);
- IDS (ruchy poza ścieżką podnoszą alarm);
- Scramble (trudno zagwarantować rozwiązywalność).

**Firmy:**
- 3D: matrix[n][n][2–3], warstwa jako trzecia oś, nie ta sama oś dwa razy z rzędu. Trudność musi dać coś innego niż „więcej osi = łatwiej”.
- Kilka macierzy obok siebie naraz.

**Grafika:**
- „dongle” na jednorazowe przedmioty;
- terminalowa oprawa sklepu (`market --list`, `install ... ok`).

**Run:**
- wyzwanie dla znajomego (ten sam seed);
- długość runu ok. 15–25 min.

**Wejścia:**
- limit racka jako ograniczenie (np. najwyżej 5–6 slotów zamiast 9), pomysł gracza 2026-11-22;
- nazwy na zapas: Legacy VPN (większy limit nadwyżki $, ale Encryption w każdym pokoju), Scanner relay, Stolen badge, Insider, Infusion pump, SIM swap, Trunk overload.

**Łamanie zasad („dzikie synergie”, rozmowa 2026-11-25/26, nic nie wybrane):**
- Loopback może wziąć `**` jeszcze raz (dawniej za łatwe, przy dzisiejszej puli gracz widzi w tym build);
- Glob v2: `**` w targecie nie zużywa łączenia z Linkera, więc jeden pick domyka kilka targetów;
- **Leech** (common): +data za każdą komórkę `##` na planszy;
- **Cannibal** (rare): przejmuje na stałe część wartości sprzedanego albo wymienionego daemona;
- tajne payloady (np. twin, mono, palindrome): układy normalnie nieosiągalne, dostępne tylko przez itemy i daemony.

**Tryb Rootkit** (v1 zbudowana 2026-12-14, opis w GAME_STATE §12). Zasady na dalsze bloczki:
- **easy to learn, hard to master** (gracz, 2026-12-14): jeden bloczek = jedno zdanie = jedno zadanie (warunek przepuszcza, akcja płaci, modyfikator wzmacnia), a głębia bierze się z łączenia ze stylem gry, itemami i daemonami. Każdy ma oczywiste zastosowanie; w przyszłości 1–3 mogą tylko wyglądać na bezsensowne. Kolejne smaczki dokładamy na serwer v3;
- pomysł: hak „when you use an item” (service nie widzi dziś itemów ani daemonów);
- poza v1, do dołożenia: +$1, undo 2 picks, alias kodu, oznaczanie pól, +1 slot bufora, osłabienie ICE, nowe bloczki zdobywane w runie, wejścia #2 i dalsze, profil bota w symulatorze;
- podział ról: daemony liczą wynik, itemy zmieniają matrycę, service reaguje na zdarzenia i potrafi podmienić zasadę (np. „Disconnect won't end: undo 2 picks”);
- „when a matrix ends” działa tuż przed wynikiem i łapie każde zakończenie; nieużyta podmiana Disconnecta trzyma ślepy zaułek otwarty od 1 wgranego targetu, jak Rewind;
- efekty bloczków tylko dodają możliwości, żeby gwarancja rozwiązywalności została.

### Nowe pomysły (audyt 2026-12-13, propozycje bez decyzji gracza)
Liczby są na oko, do sima.

**Daemony:**
- **Scheduler** (legendary, Cron): ×(1 + 0,05 za każdy stack na wszystkich daemonach z serią). Cron ma dużo płaskich danych i mało mnożników, przez co odpada w 3. iteracji; ten zamienia długie serie w mnożnik. Alternatywa dla Crontab (co 3. matryca ×3).
- **Garbage collector** (rare, Splicer): +8 data za każdy kod w buforze, który nie należy do żadnego wgranego targetu. Odwrotność No trace: zbędne picki i ruchy-łączniki stają się paliwem. Łączy się z Repeaterem, Bufferem i Crawlerem.
- **Checksum** (common, Splicer): +20 data, gdy bufor zaczyna się i kończy tym samym kodem. Proste, widać przed ruchem, zachęca do innej trasy.

**Itemy (pasywne, widoczne na rachunku):**
- **Reverse proxy** (1U): +10 data za wgrany target za każde aktywne ICE w matrycy. Trudny pokój staje się okazją; naturalny partner wejścia Paper trail. Zalążek odłożonej rodziny „korzysta z ICE”.
- **Blank panel** (1U): +4 data za wgrany target za każdy pusty slot racka. Build „mało sprzętu”, który konkuruje z kupowaniem wszystkiego.

**ICE:**
- **Rate limit**: dwa picki z rzędu nie mogą mieć tego samego kodu. Jedno zdanie, zero nowych znaczków. Generator musi sadzić trasę bez powtórek obok siebie; do ustalenia, co z Repeaterem i Loopbackiem.
- **Radar** (pod Polaris): podświetlony wiersz schodzi o 1 po każdym picku; pick w podświetlonym wierszu odejmuje część danych. Wszystko widać z góry, więc to planowanie w czasie, a nie refleks.

**Poza macierzą:**
- **Daily run**: jeden run dziennie z tym samym seedem dla wszystkich i wynikiem do skopiowania. Od 2026-12-13 plansze powstają tak samo w każdej przeglądarce, więc porównanie jest uczciwe.
- **CVE log**: katalog odkrytych kombinacji („CVE-007: jeden pick domknął 2 targety”). Nagradza odkrywanie synergii, nie daje mocy (zasada 9).

## 5. Trudność i balans

**Co robi macierz trudną.** Liczba rozwiązań to nie trudność. Liczy się, ile mylących opcji trzeba odrzucić i jak daleko patrzeć w przód.
- fałszywe tropy: ścieżki, które przez 3–4 ruchy wyglądają dobrze i się nie domykają (najmocniejsza dźwignia);
- głębokość decyzji: wybór w wierszu 0 mści się dopiero przy 5.–6. ruchu;
- luz bufora: 1–2 wolne sloty plus fałszywe tropy bywa trudniejsze niż 0;
- ruchy-łączniki: trzeba celowo wziąć kod spoza targetów, żeby wejść na dobrą linię;
- kolejność sklejania targetów: kilka sklejek wygląda dobrze, geometrycznie działa jedna;
- rozkład kodów: rzadki kod w potrzebnej linii to wąskie gardło, częsty w złej to szum.

**Metryki z solvera** (do wyboru plansz wg profilu): liczba rozwiązań, ślepe zaułki głębokości ≥ 3, ruch, po którym pada pierwsza decyzja zamykająca rozwiązania, czy trzeba ruchu-łącznika, ile kolejności sklejania jest wykonalnych, i najważniejsze: **czy najlepsza trasa różni się między buildami** (różna = decyzja, ta sama = zagadka).

**Generator sadzi, solver sprawdza.** Generator najpierw sadzi 2–3 trasy o różnych profilach (np. komplet targetów i pełny bufor; jeden duży target i wolne sloty; trasa przez Data node albo róg), potem wypełnia resztę. Solver tylko weryfikuje i liczy metryki. 5×5 mieści zwykle 2 trasy, 6×6 i 7×7 trzy. Mała plansza sama wymusza konflikty tras, co jest zaletą.

**Solver pod nowe plansze i itemy.** Stan = pozycja, aktywna oś lub linia, maska użytych komórek, postęp targetów (automat po wszystkich sekwencjach naraz), ładunki itemów, ewentualnie aktywna macierz. Plansza (prostokąt, hex, kształt, porty, sprzężone) daje tylko `nextCells(state)`, a item to dodatkowy generator ruchów z licznikiem. Głębokość ogranicza bufor, więc to się liczy nawet dla 2×25 komórek.

**Wygrywalność runu.** Generator gwarantuje rozwiązywalność macierzy, nie quota. Wariancję runu gracz ma ogarniać wyborem ofert, rerollem, gwarancjami w sklepie (np. zawsze coś, co daje data) i zapasem w quota. Pierwsza firma ma być do przejścia bez itemów. Jeden błąd kosztuje zasoby, nie cały run.

**Dźwignie na dominującą strategię** (krótkie targety + pusty bufor + szybki disconnect): wartość targetu rosnąca szybciej niż długość, koszt disconnectu, boosty ghosta jako płaskie +data zamiast mnożników, ICE i pokoje kontrujące jeden styl. Zrobione 2026-11-09: komórka `**` jest jednorazowa (koniec stosu `** **` z Rewind i Loopback), Cache zeruje się przy wgraniu wszystkich targetów.

## 6. Odrzucone
- **Daemony tworzące Dual cells albo porty** (robocze nazwy Fork i Tunnel, 2026-11-19; dzisiejszy Fork z Botnetu to inny daemon): mechaniki plansz są cechą pokoi. **Phantom**: dublował Overflow.
- **Case files** (wejście z celem bonusowym w każdym pokoju): za mocne.
- **Rootkit** (2026-12-14): service w zwykłych runach, wolny graf bez stosów, wpisywanie własnych liczb, sumowanie double, globalny alias kodu, kopiowanie liczników (tylko przenoszenie), liczniki na cały run.
- **Jeden daemon „czyszczenia” z rosnącą wartością** (3 / 10 / 25 data): jeden krótki target i blok dawałyby tyle co komplet; zamiast niego trio Solder, Defrag, Zero-fill.
- **Ukryta skłonność oferty do posiadanych rodzin** (2026-11-24): synergie często idą między rodzinami.
- **Podpowiedzi po bezczynności** i item z prognozą wyniku (2026-11-11).
- **Wgrywanie niepełnych targetów** (2026-11-26): za dużo ryzyk, odłożone.
- **Magnes** (sąsiednie kody przesuwają się do jednej komórki): niezrozumiały.
- **Timeout jako ICE:** czas zostaje dla Hot breach.
- **Akcent kolorystyczny firmy:** kolory mają znaczenie w grze. Firmy różnią się logo, motywem w tle i kodami.
- **„Nowe dane na komórce, z której wychodzisz”:** bez Loopbacka nic nie zmienia.
- **Kredyty za niewykorzystane macierze:** za blisko Balatro.
- **Tasowanie kodów co 3 ruchy:** psuje planowanie.
- **Inne znaki „deszyfrowania”:** niezauważalne.
- **Notacja `ICE.Nazwa`** (2026-11-10): dłuższe nazwy na telefonie, a kolor i miejsce już mówią, że to ICE.

## 7. Jak dodać nową mechanikę

- **Wpis w tabeli:** `ICE`, `ITEMS` lub `DAEMONS` w `src/roguelike.ts` (nazwa i tekst zasady). Firma: `COMPANIES`.
- **Punktacja** (daemon, item, ICE zmieniające wynik): `scoreMatrix` i `facts` w `src/roguelike.ts`.
- **Matryca** (co widać, co da się kliknąć, co robi kliknięcie): `src/matrix.ts`. Rozdanie w `dealBoard`, wygląd komórki w `cellView`, legalność w `canPick`, skutki w `applyPick`. `ui.ts` tylko to rysuje.
- **Nowy rodzaj ruchu** (skok, ponowne kliknięcie…): również `Tools` w `src/solver.ts`, inaczej gra źle wykryje ślepy zaułek.
- **Testy:** przypadek w `src/matrix.test.ts`. `src/content.test.ts` sam sprawdza, że każdy wpis z tabel daje rozwiązywalne matryce.
