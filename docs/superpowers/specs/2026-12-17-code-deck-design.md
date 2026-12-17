# Talia żetonów kodów: projekt (2026-12-17)

Ustalone z graczem w rozmowie 2026-12-15–17. **[moje]** oznacza decyzję, którą podjąłem sam; gracz może ją zmienić.

## Po co
Gracz chce, żeby buildy w runie robiły **unikatowe setupy**. Każdy build ma wyglądać inaczej, a ktoś, kto zobaczy cudzy run, ma pomyśleć „jak on to zrobił”.

Inspiracją jest przerabianie kart w Balatro, ale bez kopiowania formy. Nie ma tu kart jednorazowych z paczek, używanych na ręce. U nas:
- przerabia się **żetony kodów** w talii runu;
- ulepszenia widać **na polach matrycy**;
- klonowanie i niszczenie idzie przez **specjalne sloty bufora**.

To rdzeń runu w obu trybach: Contract i Rootkit. Daily, trening i sprint zostają bez zmian.

## Cele, nie-cele, anty-cele
**Cele:**
- trwałe przeróbki konkretnych żetonów, widoczne na każdej planszy, na którą żeton trafi;
- decyzje gracza: który żeton ulepszyć, sklonować, zniszczyć; tak powstają różne proporcje talii.

**Poza wersją 1** (później):
- moduły w racku, które same przerabiają talię (np. Compressor w osobnym trybie);
- bloczki Rootkit czytające ulepszenia („if the code is compressed”);
- pole Echo, czyli kopia znacznika sąsiada (wcześniej nazwane „Klon”);
- Klucz (pola widoczne pod Blackout i Encryption);
- Przekaźnik;
- bileciki jako nagroda z bonusu;
- tańszy reroll;
- Painter malujący żetony zamiast pozycji.

**Anty-cele:**
- forma podobna do Balatro, czyli karty jednorazowe z paczek użyte na ręce;
- efekt, który zabiera możliwości i łamie gwarancję przejścia;
- zmiana balansu Contract przy nieulepszonej talii;
- więcej niż 1–2 subtelne efekty na jednym polu.

## Ograniczenia
- **Gwarancja przejścia.** Ulepszenia tylko dodają możliwości. Port zmienia ruch, więc rozstawia go generator.
- **Kolory.** Zajęte: miętowy (ruch, UI), różowy (wildcard, burn, źle), cyjan (konsumable i dodatkowe sloty, więc także bileciki), fiolet (Repeater). Złoty tylko dla kasy.
- **Style.** Każdy nowy wygląd działa w stylu glass i classic.
- **Zapis runu.** Talia i bileciki są w `RunState`, więc trzeba podbić `RUN_V`. Eksport i import muszą je zachować.
- **Symulator** musi znać talię, inaczej przestanie odzwierciedlać grę.

## Talia
- **Żeton** = kod + lista ulepszeń (+ pula Uśpionego).
- **Talia na start** **[moje]**: z każdego kodu firmy ⌈największa plansza / 5⌉ + 2 żetonów. Kestrel ma 49 pól, więc 60 (po 12). Meridian ma 64 pola, więc 75 (po 15).
- **Losowanie:** każda matryca bierze bez zwracania tyle żetonów, ile ma pól.
  - Snapshot powtarza ten sam układ.
  - Burner SIM losuje od nowa, więc ma szansę dobrać ulepszone żetony.
- **Talia mniejsza niż plansza:** brakujące pola są puste, tak jak pola poza kształtem (`mask`). To decyzja gracza: chudsza talia oznacza, że ulepszenia trafiają się częściej, ale na dużych planszach są dziury.
- **Dolna granica** **[moje]**: 80% największej planszy firmy (Kestrel 40, Meridian 52). Poniżej niej niszczenie jest zablokowane, żeby generator zawsze miał miejsce na trasę.
- **Podgląd talii** (gracz): nowa zakładka „deck” w katalogu. Pokazuje żetony pogrupowane po kodach, ulepszone żetony z ich ulepszeniami i trzymane bileciki.

## Ulepszenia w wersji 1 (widać je na polach)
- **Skompresowany:** pick wpisuje kod do bufora, ale bufor rośnie o 1 slot, więc żeton nie zabiera miejsca.
- **Dual:** pole ma drugi, inny kod, jak dzisiejsze pola Dual w Loopline.
- **Port:** żeton jest jednym końcem pary portów w tej samej matrycy, a drugi koniec stawia generator. Zasady jak przy parze portów w Call Center. W pokojach, które mają już porty, żeton dokłada kolejną parę, ale par jest najwyżej 3 **[moje]**. Gdy żetonów z portem wypadnie więcej, nadmiarowe są zwykłymi polami.
- **Uśpiony:** każdy pick, w dowolnej matrycy runu, dokłada +2 data do jego puli **[liczba moja, do sima]**. Wybór go w wgranym targecie wypłaca pulę i ją zeruje. Pula jest widoczna na polu.
- Jeden żeton może mieć kilka ulepszeń naraz, np. skompresowany i Dual.

## Bileciki
- **Zakup:** w sklepie, na półce zamiast modułu. Ceny:
  - klon i niszczenie: $2;
  - ulepszenie: $3.
- **Zapas:** trzymasz najwyżej 3 **[moje; gracz wahał się między 2 a 3]**.
- **Zużycie:** tylko przed pierwszym pickiem matrycy. Potem bileciki są zablokowane do następnej matrycy. Kolor: cyjan (konsumable).
- **Bilecik ulepszający:** wybierasz pole na bieżącej planszy, a jego żeton dostaje ulepszenie na resztę runu.
  - Skompresowany, Dual i Uśpiony działają od razu.
  - Port działa od następnej planszy **[moje]**, bo zmienia ruch i musi go rozstawić generator.
- **Bilecik bufora** (klon, niszczarka): losowy slot bufora staje się specjalny. Nie trafia na sloty zablokowane przez Throttle.
  - Warunek działania **[moje]**: matryca z uploadem. Żeton, który wyląduje w tym slocie, zostaje wtedy sklonowany (kopia z ulepszeniami) albo usunięty z talii.
  - Niszczarka nie działa poniżej dolnej granicy talii.

## Jak zbudować
Generator bierze kody z **wylosowanych żetonów**, a nie z puli 5 kodów:
- najpierw rozstawia żetony z portem;
- potem sadzi trasę i targety z kodów, które są w wylosowanej ręce;
- na koniec rozdaje pozostałe żetony na pola o tym samym kodzie.

Nieulepszona talia daje statystycznie prawie te same plansze co dziś.

Odrzucone sposoby:
- **ulepszenia nakładane po wygenerowaniu planszy:** port mógłby przeciąć zaplanowaną trasę;
- **talia jako same proporcje kodów:** nie zapamięta puli Uśpionego ani konkretnego żetonu do sklonowania.

## Co zostaje bez zmian w wersji 1
Pola z itemów i ICE działają jak dziś:
- Data node, Exploit, wildcard `**`, malowanie Paintera;
- pola Dual dane przez pokój;
- Dead cells.

## Do sprawdzenia
1. **Sim:** nieulepszona talia kontra dziś, w Contract (K / M / A / Ar / Loopline). Wynik ma być w granicach szumu.
2. **Sim z bilecikami:** profil bota, który kupuje i używa bilecików. Sprawdzić zwłaszcza Uśpionego.
3. **Generator przy dziurach:** granica 80% zestawiona z kształtami, portami i pokojami „solo”.

## Zostawione budującemu
- wygląd ulepszonych pól (makieta z prawdziwego CSS przed kodem);
- ikony i nazwy bilecików;
- jak często bilecik trafia na półkę;
- układ zakładki „deck”.
