# Zapis w chmurze: projekt (2026-12-19)

**[moje]** oznacza decyzję, którą podjąłem sam; gracz może ją zmienić. Reszta jest ustalona w rozmowie 2026-12-19.

## Po co
Postęp i rozpoczęty run mają przechodzić między urządzeniami i stronami z grą. Dziś każda strona i każde urządzenie ma osobny zapis, a przenieść go można tylko plikiem.

## Cele, nie-cele, anty-cele
**Cele:**
- każdy gracz może włączyć wspólny zapis dla swoich urządzeń;
- rozpoznanie po długim kodzie, bez konta i bez e-maila;
- gra działa offline i bez kodu dokładnie tak jak dziś; eksport i import pliku zostają.

**Poza wersją 1:** rankingi, odzyskiwanie kodu, logowanie, historia wersji, kod QR, łączenie dwóch postępów w jeden, data buildu w aplikacji.

**Anty-cele:** nieudana synchronizacja kasuje lokalny zapis; okienka chmury przerywają granie; gracz musi rozumieć, czym jest synchronizacja.

## Podejścia
| | Zaleta | Wada |
|---|---|---|
| **Cloudflare Worker + D1 (wybrane)** | darmowe, w dokumentacji nie ma usypiania, żadnego klucza w grze | własny mały kod serwera, trzeba wybrać neutralną nazwę konta |
| Supabase | darmowe, mniej własnego kodu, wbudowane logowanie na przyszłość | darmowy projekt może zostać uśpiony po 7 dniach małego ruchu |
| Bez serwera | nic do utrzymania | ręczne przenoszenie za każdym razem |

Gracz zostawił wybór mnie. Logowania nie używamy, więc główna zaleta Supabase odpada, a brak doglądania zostaje.

## Co widzi gracz
Pod grą, obok „export save · import save”, dochodzi link „cloud save”. Otwiera osobne okno, niezależne od okien gry **[moje]**.

```
 CLOUD SAVE                              CLOUD SAVE
 Play on any device with one code.       K7QM-2XVD-9TRA-4HNE-P3WB   [ Copy ]
 [ Turn on ]                             Synced 12:03
 or enter a code from another device     Anyone with this code can open your save.
 [ ____-____-____-____-____ ] [ Connect ] Keep it: a lost code cannot be recovered.
 What we store …                         [ Disconnect ]  [ Delete from cloud ]
```

- **Turn on:** gra losuje kod i wysyła obecny zapis.
- **Connect:** pobiera zapis spod kodu. Nieznany kod daje komunikat i niczego nie tworzy. Gdy urządzenie ma już inny postęp, działa tak jak przy konflikcie.
- **Disconnect:** to urządzenie zapomina kod; zapis lokalny i ten w chmurze zostają.
- **Delete from cloud:** drugie kliknięcie potwierdza. Zapisy lokalne zostają na wszystkich urządzeniach, a pozostałe same się odłączają.
- Link pokazuje stan: zwykły, „cloud save · offline”, „cloud save · choose” przy konflikcie.

## Synchronizacja
Do chmury idzie dokładnie to, co dziś trafia do pliku eksportu: wszystkie klucze `bypass:*`. Kod i stan synchronizacji leżą pod kluczem `bypass-cloud`, poza tym przedrostkiem, więc **kod nigdy nie trafia do pliku eksportu**.

Każdy zapis w chmurze ma numer kolejny. Urządzenie pamięta numer i treść z ostatniej udanej synchronizacji, więc wie, która strona się zmieniła:

| To urządzenie | Chmura | Co robi gra |
|---|---|---|
| bez zmian | bez zmian | nic |
| zmienione | bez zmian | wysyła |
| bez zmian | zmieniona | wczytuje i odświeża stronę |
| zmienione | zmieniona | pyta |
| zmienione | zmieniona, ale treść ta sama | nic, tylko zapamiętuje numer |

**Kiedy [moje]:** przy starcie i przy powrocie na kartę (sprawdza chmurę), co 30 s, jeśli coś się zmieniło, oraz przy chowaniu karty (wysyła). Nie trzeba dotykać miejsc, w których gra zapisuje.

Serwer przyjmuje zapis tylko wtedy, gdy urządzenie zna najnowszy numer. Dwa urządzenia naraz nie mogą więc nadpisać się po cichu.

## Konflikt
Okno otwiera się samo tylko przy starcie strony. W trakcie gry zmienia się tylko link, a lokalny zapis działa dalej **[moje]**.

```
 TWO DIFFERENT SAVES
 This device                      Cloud
 last synced 18.12 12:03          saved 18.12 21:40
 run: Kestrel · iteration 2       run: Argus · iteration 1
      · room 3                         · room 1
 companies breached: 3            companies breached: 4
 [ Keep this one ]                [ Keep this one ]
 download a copy                  download a copy
                    [ Decide later ]
```

Wybór dotyczy całości: odrzucona strona traci też odblokowania i rekordy, dlatego obie można najpierw pobrać jako plik, który przyjmie „import save”. „Decide later” wstrzymuje synchronizację do następnego otwarcia strony.

## Nowsza i starsza wersja gry
Strony są aktualizowane osobno, więc zapis z nowszej wersji może trafić do starszej. Zapis dostaje numer `SAVE_V`, osobny od `RUN_V`.
- Starsza gra **nie wczytuje i nie nadpisuje** zapisu z wyższym numerem. Pokazuje „This page runs an older version of the game” i gra dalej lokalnie. Serwer pilnuje tego samego.
- Nowsza gra wczytuje starszy zapis tak jak dziś.
- Numer trzeba podnieść, gdy zapis może zawierać coś nowego: przedmiot, daemona, firmę, pole w `RunState` albo nowe `RUN_V`. Dla list treści przypomina o tym test, który przestaje przechodzić po zmianie listy bez podniesienia numeru **[moje]**. Nowego pola w `RunState` test nie wykryje.

## Błędy
- Brak sieci, limit, błąd serwera: zapis lokalny bez zmian, następna próba przy kolejnej okazji.
- Dane z chmury przechodzą tę samą kontrolę co plik importu (`parseBackup`).
- Gdy wczytanie nie uda się w połowie, wraca poprzedni zapis. Dziś `restoreBackup` tego nie robi; poprawka obejmie też import pliku.
- Przed wczytaniem gra jeszcze raz sprawdza, czy lokalny zapis nie zmienił się w trakcie pobierania.

## Serwer, bezpieczeństwo, dane
- Jeden plik Workera i jedna tabela D1: skrót kodu, numer kolejny, `SAVE_V`, treść, data. Trzy operacje: pobierz, zapisz, usuń. Wklejasz go w panelu Cloudflare.
- Kod ma 20 znaków (100 losowych bitów), bez mylących się liter. Idzie w treści zapytania, nigdy w adresie. Serwer trzyma tylko skrót SHA-256.
- Limit jednego zapisu to 200 KB; największa znaleziona kopia gracza ma 17 KB, a każda codzienna łamigłówka dokłada wpis.
- Bez ochrony przed masowym tworzeniem zapisów: najgorszy skutek to wyczerpany darmowy limit i chwilowo martwa chmura, gra działa dalej.
- Baza z jurysdykcją UE, ustawianą tylko przy zakładaniu. Jeśli darmowy plan jej nie pozwoli, wracamy z tym do gracza.
- Zapisy niezmieniane od 12 miesięcy są usuwane. W oknie jest krótka informacja: co trzymamy, gdzie, jak długo, jak usunąć, i że dostawca serwera widzi adres IP.
- RODO: nie zbieramy e-maili. Nie potwierdzono, czy umowa powierzenia danych Cloudflare obejmuje darmowy plan; to nie jest porada prawna.

## Adres serwera
- Nie trafia do repo; podaje go konfiguracja buildu (`cloud/README.md`).
- Bez ustawionego adresu link „cloud save” się nie pokazuje, a gra nie wysyła żadnych zapytań.

## Gotowe, gdy
- postęp i run w połowie matrycy przechodzą między dwiema przeglądarkami w obie strony;
- każdy wiersz tabeli synchronizacji, starsza wersja, brak sieci i nieudane wczytanie mają test;
- eksport i import pliku działają jak dziś; testy i build przechodzą;
- sprawdzone w grze osadzonej w ramce, także na telefonie. Na iPadzie ramka może nie pamiętać danych; wtedy kod trzeba wpisać ponownie.

## Zostaje po stronie gracza
Konto Cloudflare, baza i Worker, adres w konfiguracji buildów, zgoda na merge do `main`. Kroki: `cloud/README.md`.
