# Rootkit, wersja 1: tryb, serwer i edytor service (2026-12-14)

Status: czeka na akceptację gracza. Punkt wyjścia: sesja projektowa z 2026-12-14 i klikalna makieta edytora.

## Po co

Coś zupełnie nowego „do zabawy”: układasz z bloczków program, który działa w tle podczas matryc i daje uczucie, że naprawdę hakujesz grę. Samo klikanie, przesuwanie i łączenie ma być przyjemnością.

Wersja 1 ma odpowiedzieć na jedno pytanie: **czy układanie programu i patrzenie, jak odpala się na prawdziwej matrycy, jest fajne?** Dlatego edytor jest od razu, a bloczki ruszające planszę dopiero w następnej turze.

## Cele

- Osobny tryb runu obok zwykłego (Contract), z własnymi rekordami.
- Server blade w racku, trzy wersje, każda odblokowuje więcej CPU.
- Edytor jak w makiecie: stosy, kable, walidacja przy podpinaniu, zdania „Compiled rules”.
- Efekty widać na żywo: w konsoli, na licznikach, w wyniku i na rachunku.
- Zwykły tryb działa dokładnie tak jak dziś.

## Poza zakresem (następne tury)

- Bloczki: „undo 2 picks”, alias, mark, +1 slot, weaken ICE. Ruszają planszę albo bufor.
- +$1 (rekomendacja z sesji: usunąć).
- Zdobywanie bloczków w runie, Endless, animacja instalatora, szklana grafika serwera, sim trybu.

## Czego nie chcemy

- Programu, którego działania gracz nie umie przewidzieć przed ruchem.
- Osłabienia gwarancji, że matrycę da się rozwiązać. Service w tej wersji tylko dodaje punkty albo pozwala grać dłużej.

## Podejścia

| | co | za i przeciw |
|---|---|---|
| **A. Od razu z edytorem** (wybrane przez gracza) | tryb, serwer, edytor z makiety, bloczki od punktów | sprawdza to, co w pomyśle najważniejsze; więcej pracy na start |
| B. Najpierw gotowce | te same bloczki, ale wybierasz jeden z 4–5 gotowych programów | szybciej, ale bez układania |
| C. Całość naraz | także alias, sloty, ICE, undo | długo bez niczego do zagrania, kilka zmian w zasadach planszy jednocześnie |

## Jak to wygląda dla gracza

### Wejście w tryb
`3:run` bez zapisanego runu pokazuje wybór: **Contract** i **Rootkit**. Z zapisanym runem najpierw jest dzisiejsze okno wznowienia.

Rootkit otwiera się po zhakowaniu 5 firm: Kestrel, Meridian, Ashgrove, Argus, Loopline (stała lista, Polaris jej nie zmieni). Do tego czasu kafelek pokazuje postęp:

```
rootkit.pkg — installing…
[■■■□□] 60%  3/5 payloads
✓ kestrel ✓ meridian ✓ ashgrove · argus · loopline
```

Dopóki Rootkit jest zablokowany, wybór pokazuje się dopiero po pierwszej zhakowanej firmie. Nowy gracz idzie prosto do Contract, jak dziś.

Dalej karuzela firm. Rootkit używa tylko wejścia #1 każdej firmy. Wygrana w Rootkit niczego nie odblokowuje w Contract, a rekordy są osobne.

### Serwer w racku
Run zaczyna się z **Server blade v1** i 4 wolnymi slotami, tak jak Contract. Serwer stoi w slotach, które na starcie i tak są zablokowane, więc jego koszt czuć dopiero w późnej grze.

| wersja | CPU | rozmiar | wolne sloty na start | najwięcej slotów na itemy | cena (na oko) |
|---|---|---|---|---|---|
| v1 | 40% | 2U | 4 | 7 | start |
| v2 | 60% | 2U | – | 7 | $5 |
| v3 | 100% | 3U | – | 6 | $7 |

v2 i v3 trafiają na półkę sklepu jak inne ulepszenia. v3 potrzebuje jednego wolnego slotu więcej. Serwera nie da się sprzedać. W Contract nigdy się nie pojawia.

Na module widać zużycie CPU i liczniki, np. `R1 3 · R2 7`.

### Edytor
Otwiera się raz na starcie runu, przed pierwszym pokojem, a potem w sklepie po kliknięciu serwera. W trakcie matrycy kliknięcie pokazuje tylko „Compiled rules” i liczniki, bez edycji.

Działa jak makieta: paleta po lewej, kanwa na środku (przesuwanie, zoom 40–160%, reset view), po prawej opis bloczka, skompilowane zdania i liczniki. Symulator z makiety wypada, bo zastępuje go prawdziwa matryca.

- **Przeciąganie i klikanie.** Bloczek można przeciągnąć albo kliknąć w palecie: dołącza wtedy pod zaznaczony stos, a gdy nie wolno, ląduje luzem. Kabel można pociągnąć albo kliknąć wyjście, potem wejście. Delete usuwa zaznaczony bloczek. To samo działa z klawiatury i na telefonie.
- **Przykłady:** lista `examples` z programami bank, clean i relay, aktywna przy pustej kanwie.
- **Zapis** idzie na bieżąco, razem z runem. Odświeżenie strony wraca do edytora.
- **Za dużo CPU:** edytor pozwala wyjść, ale pokazuje na czerwono, że service nie wystartuje.

### W trakcie matrycy
Każde zdarzenie, które coś zmieniło, daje jedną bursztynową linię w konsoli:

```
pick 0x10·+1 → 1D · upload 4B 1D
svc› R1 += 2 → 5 · +5 data
svc› matrix won't end: keep picking
```

Niespełnione warunki nic nie piszą. Limit odpaleń i przekroczone CPU dają jedną szarą linię z wyjaśnieniem.

Wynik na żywo pokazuje, co dostaniesz, **gdyby matryca skończyła się teraz**, razem z hakiem „when a matrix ends”. Przycisk Disconnect dolicza też hak „when you press Disconnect”. Na rachunku jest osobna linia `service +10 data, +0.15 boost`.

## Zasady service

### Kiedy odpalają się haki

| hak | moment |
|---|---|
| a matrix starts | po rozdaniu, przed pierwszym pickiem; po Burner SIM od nowa |
| you pick a cell | po każdym picku; postawienie `**` to nie pick |
| a target uploads | raz za każdy target wgrany tym pickiem |
| every target is in | po ostatnim targecie |
| you press Disconnect | po kliknięciu, przed końcem matrycy |
| a matrix ends | tuż przed wynikiem, przy każdym zakończeniu |

Przy jednym picku kolejność jest zawsze taka: pick → upload → every target → end. Programy na tym samym haku idą z góry na dół, a przy równej wysokości od lewej.

### Bloczki w tej wersji

Koszt to % pełnego serwera. Kopie tego samego bloczka drożeją: druga kosztuje 1,5 ceny, trzecia 2 ceny i tak dalej.

| bloczek | CPU | uwagi |
|---|---|---|
| 6 haków | 2% | pod „pick” pierwszy musi być warunek |
| if the code was [kod firmy] | 2% | `**` pasuje do każdego kodu; na Dual liczy się wybrana połówka |
| if you moved [1 / 2 / 3+ cells] | 2% | pierwszy pick nie jest ruchem; po porcie liczy się od jego partnera |
| if you uploaded [at most 1 / 2+ / no target] | 2% | |
| if buffer has [1–4]+ empty slots | 2% | |
| only every [2 / 3 / 5] times | 4% | liczy w obrębie pokoju |
| if the wired counter is ≥ [3 / 5 / 8] | 2% | wejście kabla |
| +5 data | 8% | 1 na service |
| +0.1 boost | 10% | 1 na service |
| double the next block | 10% | 1 na service; tylko data, boost i liczniki; nie sumuje się |
| matrix won't end: keep picking | 16% | 1 na service, raz na matrycę, tylko pod „every target is in” |
| add [1 / empty slots / uploaded targets / move length] to this counter | 4% | wyjście kabla |
| take all from the wired counter into a safe | 6% | wejście i wyjście; trzyma do końca pokoju |
| +0.05 boost per point in the wired counter | 8% | wejście |
| +2 data per point in the wired counter | 6% | wejście |

> Zmiana po pierwszej grze (2026-12-14): „only every N times” usunięty, zakaz akcji bez warunku pod „pick” zniesiony, bloczki dzielą się na serwery v1 / v2 / v3, a wypłata zużywa punkty licznika. Warunek „counter ≥ X” zastąpiony przez „last matrix of the room”. Aktualny stan: GAME_STATE §12.

Pozostałe zasady z sesji, z jedną poprawką:
- bloczek z efektem odpala się najwyżej 5 razy na matrycę; liczniki i sejfy bez limitu (decyzja gracza, 2026-12-14). **Warunki nie mają limitu** (w makiecie miały, przez co program pod „pick” gasł po 5. picku, nawet gdy warunek nie zaszedł);
- jedno wejście = jeden kabel, pętle są blokowane;
- numery R1, R2… są zawsze bez luk: po usunięciu licznika dalsze się przesuwają (zmiana gracza, 2026-12-14);
- service nic nie płaci bez wgranego targetu, tak jak daemony.

### „Matrix won't end: keep picking”
Po wgraniu wszystkich targetów matryca zostaje otwarta. Kończy ją pełny bufor, brak ruchu albo Disconnect. Taki Disconnect liczy się jako **zwykłe zakończenie**: Uptime nie traci serii, a Silent nie płaci. Hak „when you press Disconnect” i tak się odpala.

### Cofanie i powtórki
- **Rewind** nie cofa tego, co service już zrobił.
- **Burner SIM** przed pierwszym ruchem przywraca sejfy do stanu sprzed matrycy.
- **Odświeżenie strony** odtwarza matrycę z zapisanych ruchów i daje te same liczniki.
- **Skrypt** (`[ script ]`) uwzględnia service, bo podgląd planu gra na kopii planszy.

## Budowa (decyzje wykonawcy)

- **`src/service.ts`**: czysta logika bez DOM. Tabela bloczków, koszt, walidacja stosu, pętle kabli, zdania i silnik `fire(zdarzenie)`. Punkt wyjścia to model z makiety (`stacks`, `links`).
- **`src/serviceEditor.ts`** i **`src/service.css`**: edytor przeniesiony z makiety, otwierany w oknie gry.
- **Stan matrycy** (liczniki, odpalenia, zebrane data i boost, „keep picking”) leży w stanie planszy, żeby podgląd skryptu i odtwarzanie zapisu działały same. Sejfy i licznik „every” przechodzą do stanu runu dopiero po policzeniu matrycy, a zerują się z nowym pokojem.
- **Haki pick, upload i every target** odpala kod reguł planszy (`applyPick`), a nie interfejs.
- **Serwer** to trzy zwykłe wpisy w `ITEMS`, oznaczone jako tylko dla Rootkit. Rack startuje z 6 slotami, bo 2 zajmuje serwer; cena kolejnego slotu liczy się jak w Contract.
- **Zapis:** pola są dodatkowe i opcjonalne, więc rozpoczęte runy Contract przetrwają aktualizację. Service wczytany z zapisu jest sprawdzany: nieznane bloczki i zerwane kable wypadają.
- **Kolory bloczków** jak w makiecie. Napisy w grze po angielsku.

## Jak sprawdzimy, że działa

- Testy silnika: kolejność haków, limity, double, liczniki i sejfy, CPU ponad limit, pętle, trzy przykładowe programy krok po kroku.
- Testy gry: „keep picking” kończy się na trzy sposoby; odtworzony zapis daje ten sam wynik; w Contract serwera nie ma w sklepie, a wyniki się nie zmieniają.
- W przeglądarce: pełna droga od kafelka przez edytor i matrycę do rachunku i sklepu, w stylu glass i classic, na komputerze i na telefonie.
- Potem grasz Ty. Jeśli układanie bawi, następna tura to bloczki ruszające planszę.

## Kolejność prac

1. Silnik i testy.
2. Tryb, serwer w racku, wynik, rachunek i konsola (na przykładowym programie).
3. Edytor.
4. Sprawdzenie całości i poprawki wyglądu.
