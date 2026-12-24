# Life dashboard

Persönliches Dashboard für Training, Tagesroutine, Plan und Ziele. Läuft als **Web-App (PWA)**:
auf dem iPhone über „Zum Home-Bildschirm“, auf Windows als installierte App aus Edge/Chrome.
Offline nutzbar, mit optionalem Cloud-Sync (Supabase) und automatischem Garmin-Import (GitHub Actions).

```
index.html, css/, js/, icons/, manifest.webmanifest, sw.js   → die App (GitHub Pages)
supabase/schema.sql                                          → Datenbank für Sync + Garmin
garmin/sync_intervals.py, .github/workflows/garmin.yml       → holt Uhrwerte über intervals.icu (mehrmals täglich)
```

> **Wichtig:** Das Repo ist öffentlich (GitHub Pages ist gratis nur für öffentliche Repos).
> Kontostände und andere private Werte stehen deshalb **nicht** im Code, sondern nur in deinem
> Backup bzw. in Supabase hinter deinem Login. Trainings- und Lernplan sind im Code sichtbar.
> Die alte Datei `silas-dashboard.html` ist per `.gitignore` ausgeschlossen – lade sie nicht hoch.

---

## 0. Backup aus der alten Version holen

Öffne die bisherige Version (dort, wo du sie heute benutzt) → **More → Setup → Show backup text**
→ **Copy backup text** und speichere den Text z. B. in einer Notiz. Damit ziehst du gleich alles um.

## 1. Auf GitHub stellen

1. Auf github.com ein neues **öffentliches** Repository anlegen, z. B. `life-dashboard`.
2. Dateien hochladen: **Add file → Upload files** und den ganzen Ordnerinhalt hineinziehen
   (inkl. `.github`, `.nojekyll`, `.gitignore`; **ohne** `silas-dashboard.html`).
   Bequemer für spätere Updates: [GitHub Desktop](https://desktop.github.com/) installieren.
3. **Settings → Pages → Build and deployment → Source: Deploy from a branch**, Branch `main`, Ordner `/ (root)` → Save.
4. Nach 1–2 Minuten läuft die App unter `https://<dein-github-name>.github.io/life-dashboard/`.

## 2. Supabase (Sync zwischen iPhone und PC)

1. Auf supabase.com kostenlos registrieren → **New project** (Region z. B. *Central EU (Zurich)*), Datenbank-Passwort sicher ablegen.
2. **SQL Editor → New query** → Inhalt von `supabase/schema.sql` einfügen → **Run**.
3. **Authentication → Sign In / Providers → Email**: aktiviert lassen, aber **„Confirm email“ ausschalten** → Save.
   (Die App meldet sich mit E-Mail + Passwort an, einmal pro Gerät. Ohne diese Einstellung müsste man
   zuerst einen Mail-Link bestätigen, und der eingebaute Mailversand von Supabase ist stark begrenzt.)
4. **Authentication → URL Configuration → Site URL**: deine GitHub-Pages-Adresse eintragen.
5. *Nachdem* du in der App dein Konto erstellt hast (Schritt 3): **Authentication → Sign In / Providers →
   „Allow new users to sign up“ ausschalten**. Dann kann niemand sonst ein Konto in deinem Projekt anlegen.
6. **Project Settings → API Keys**: die `Project URL` (unter *Data API*) und den Key `anon` / `public`
   (Reiter *Legacy API Keys*, beginnt mit `eyJ…`) kopieren und in `js/config.js` eintragen.
   Der anon-Key darf öffentlich sein, die Datenbank-Regeln (Row Level Security) schützen deine Daten.
7. In `sw.js` die Zeile `const VERSION = …` hochzählen (z. B. `-2` statt `-1`) und beide Dateien neu hochladen.

> Gratis-Projekte pausieren nach 7 Tagen ohne Aktivität. Der Garmin-Import (Schritt 4) greift täglich zu und hält das Projekt wach.

## 3. Installieren und Daten umziehen

**iPhone:** Safari → deine Adresse öffnen → Teilen-Symbol → **Zum Home-Bildschirm**. Ab jetzt immer über das Icon öffnen.

**Windows:** Edge (oder Chrome) → Adresse öffnen → in der Adressleiste das Symbol **App installieren** (oder Menü ⋯ → Apps → *Diese Website als App installieren*). Die App erscheint im Startmenü, lässt sich an die Taskleiste heften und das Fenster frei vergrössern – ab 900 px Breite zeigt sie Seitenleiste und Spalten.

**Daten umziehen (einmalig, auf dem ersten Gerät):**
1. In der neuen App **More → Setup → Restore** den Backup-Text aus Schritt 0 einfügen → *Restore from text*.
2. Danach oben in **Sync between devices** E-Mail und ein neues Passwort (mind. 8 Zeichen) eingeben →
   **Create account**. Die Daten dieses Geräts werden zur Cloud-Kopie.
3. Auf dem zweiten Gerät dieselbe E-Mail und dasselbe Passwort → **Sign in** – die Daten kommen aus der Cloud.

Passwort vergessen? Supabase → **SQL Editor** →
`update auth.users set encrypted_password = crypt('NEUES-PASSWORT', gen_salt('bf')) where email = 'DEINE-MAIL';` → Run.

Ab dann synchronisiert die App automatisch (ein paar Sekunden nach jeder Änderung und beim Öffnen).
Offline geht alles weiter und wird später nachgeholt. Haben beide Geräte offline etwas geändert,
gewinnt die neuere Änderung; die andere Version liegt als *Spare copy* unter More → Setup und lässt sich zurückholen.

## 4. Garmin-Import

**Heute über intervals.icu** (`garmin/sync_intervals.py`): Garmin und Zwift sind dort offiziell verbunden, das
Script liest die Werte über die API von intervals.icu. Secrets: `INTERVALS_ATHLETE_ID` und `INTERVALS_API_KEY`
(intervals.icu → Settings → Developer Settings) plus die drei Supabase-Secrets aus 4b. Sind beide
intervals-Secrets gesetzt, gewinnt dieser Weg; der alte Garmin-Login unten ist nur noch Reserve (seit Mitte
Dezember 2026 meist 401).

Jeder Lauf liest zuerst die gespeicherten Tage und führt zusammen: neuer Wert vor altem, alter Wert vor leer,
Einheiten pro ID. Kann der alte Stand nicht gelesen werden, wird nichts hochgeladen. Einheiten ohne Dauer
(Hüllen) werden nur gezählt; ab 2 in 7 Tagen zeigt Today «Watch details are missing since …».

**Zeitpunkt:** GitHub startet geplante Läufe oft Stunden zu spät oder lässt sie aus. Geplant sind Läufe ab
03:13 (Winter) bzw. 04:13 (Sommer) alle 30 Minuten, tagsüber weiter alle 30 Minuten und nachts einer über 30
Tage. Today zeigt, wann der Import zuletzt geschrieben hat, und warnt, wenn die Uhrdaten älter als gestern
sind oder 24 h kein Import kam. Pünktlich wird es erst mit einem Auslöser von aussen (Supabase `pg_cron`).

Übernommen werden: Gewicht, Schlaf, Ruhepuls (Wochenmittel als Benchmark), VO₂max, Cardio-Einheiten
(Lauf, Rad/Zwift, Schwimmen, Fussball, lange Wanderungen). Auf der Today-Seite erscheinen zusätzlich
HRV und Schritte. **Werte, die du selbst eintippst, werden nie überschrieben.**

Lokal testen ohne Upload: `INTERVALS_ATHLETE_ID` und `INTERVALS_API_KEY` setzen, dann
`python garmin/sync_intervals.py --dry-run` (gibt nur Feldnamen, Anzahlen und das JSON aus).

**Reserve: alter Garmin-Login.** Garmin bietet Privatpersonen keine offizielle Schnittstelle. Das Script
`garmin/sync.py` nutzt die inoffizielle Bibliothek [`garminconnect`](https://pypi.org/project/garminconnect/).

### 4a. Garmin-Token erzeugen (nur für die Reserve)

1. Python installieren (einmalig): in PowerShell `winget install Python.Python.3.12`, Terminal neu öffnen.
2. Im Projektordner:
   ```bash
   pip install -r garmin/requirements.txt
   ```
   ```bash
   python garmin/get_token.py
   ```
3. E-Mail, Passwort und ggf. 2FA-Code selbst eintippen. Ist die GitHub-CLI (`gh`) angemeldet, speichert
   das Script den Token direkt als Secret `GARMIN_TOKENS`. Sonst (oder mit `--print`) gibt es ihn als lange
   Zeile aus, die du in 4b einträgst. Wie ein Passwort behandeln.

*Alternative ohne Python:* statt `GARMIN_TOKENS` die Secrets `GARMIN_EMAIL` und `GARMIN_PASSWORD` setzen
(geht nur ohne 2-Faktor-Anmeldung; dann liegt dein Passwort verschlüsselt in GitHub).

### 4b. Secrets in GitHub eintragen

Repository → **Settings → Secrets and variables → Actions → New repository secret**:

| Name | Wert |
|---|---|
| `INTERVALS_ATHLETE_ID` | intervals.icu → Settings → Developer Settings, z. B. `i123456` |
| `INTERVALS_API_KEY` | gleiche Seite (**geheim**) |
| `GARMIN_TOKENS` | nur Reserve: Token aus 4a |
| `SUPABASE_URL` | Project URL aus Schritt 2 |
| `SUPABASE_SERVICE_KEY` | Project Settings → API Keys → `service_role` (Legacy) oder ein `sb_secret_…` Key (**geheim**, nie in die App!) |
| `SUPABASE_USER_ID` | Authentication → Users → deine User-ID (gibt es nach der ersten Anmeldung in der App) |

### 4c. Starten

**Actions → Garmin import → Run workflow** (beim ersten Mal z. B. `30` Tage eintragen).
Danach läuft er automatisch (Zeiten oben). In der App: **Settings → Garmin → Load Garmin data**,
«Check now» auf Today oder einfach die App neu öffnen; die Meldung sagt, ob das Laden geklappt hat.

Reserve lokal testen ohne Upload: Umgebungsvariable `GARMIN_TOKENS` setzen und `python garmin/sync.py --dry-run`.

## 5. Waage (Zepp Life) über Apple Health

Zepp Life hat keine offene Schnittstelle, schreibt aber jedes Gewicht in Apple Health. Ein iPhone-Kurzbefehl
schickt das neueste Gewicht an Supabase (Funktion `add_weight`), die App übernimmt es wie die Garmin-Werte.
Von Hand eingetippte Gewichte gewinnen immer, die Waage gewinnt gegen Garmin.

1. **Supabase → SQL Editor → New query** → Inhalt von `supabase/scale.sql` → **Run**.
2. **Zepp Life** → *Profil* → *Apple Health* (bzw. *Konten hinzufügen → Apple Health*) → einschalten und Gewicht erlauben.
3. In der App **More → Setup → Scale (Zepp Life) → Create Shortcut key**.
4. iPhone → App **Kurzbefehle** → **Automation** → **+** → **App** → *Zepp Life*, **Ist geschlossen**, **Sofort ausführen** → Weiter → **Neue leere Automation**:
   1. Aktion **„Health-Messwerte suchen“** (*Find Health Samples*): Typ **Gewicht**, Sortieren nach **Startdatum**,
      Reihenfolge **Neueste zuerst**, **Begrenzen** an, **1** Messwert.
   2. Aktion **„Inhalte von URL abrufen“** (*Get Contents of URL*): URL = in der App **Copy** bei *1. URL* und einfügen.
      Aufklappen: Methode **POST**, Anfragetext **JSON**, drei Felder hinzufügen:
      - `p_token` (Text) = in der App **Copy** bei *2. Key*, einfügen
      - `p_kg` (Text) = Variable **Health-Messwerte** antippen → **Wert**
      - `p_when` (Text) = Variable **Health-Messwerte** antippen → **Startdatum**, Datumsformat **ISO 8601**
5. Testen: Kurzbefehl einmal mit ▶ ausführen. Antwort `Saved 72.4 kg for 2026-…` heisst: es klappt.

Ab dann: auf die Waage, Zepp Life kurz öffnen (synchronisiert die Messung), schliessen – das Gewicht steht
nach dem nächsten Öffnen in der App. Neuer Key unter More → Setup macht den alten ungültig.

## 6. Claude-Projekt „silas“ (Pläne im Chat bearbeiten)

Die App und dein Claude-Projekt tauschen Daten per Kopieren aus:

1. Einmalig: App → **More → Claude → Copy project instructions** und in claude.ai → Projects → silas →
   **Instructions** einfügen.
2. **Copy for Claude** (More → Claude) kopiert deinen Stand (Plan, Übungen mit IDs, letzte Wochen, Tests,
   Ziele, To-dos) – im Chat einfügen.
3. Ändert Claude etwas, endet die Antwort mit einem ` ```lifedash `-Block. Antwort kopieren → **More → Claude →
   Import** → *Check* zeigt die Vorschau → *Apply changes*.

Geänderte Pläne liegen in deinen Daten (`state.custom`, synchronisiert), nicht im öffentlichen Code.
*Back to the built-in plan* setzt Einheiten, Übungen, Rhythmus, Fuel und Lernplan zurück.

## 8. Push (Erinnerungen, auch bei geschlossener App)

Drei Erinnerungen, in **Settings → Reminders** ein-/ausschaltbar, Zeiten änderbar (Zeitzone Europe/Zurich):

- **Morgen: nur wenn heute etwas zu ändern ist** (Standard AN, «Silence means go»): An einem normalen Morgen kommt nichts. Eine Nachricht kommt, wenn das Tagesurteil «Sliding for days» ist («Shorten Upper A today» mit dem Was und Warum) oder «Back off» / «Poor night» («Go easy instead of …», mit dem Wert, der die Nacht rot gemacht hat), und nur vor dem Start der Einheit (`days[].at`). Fehlen die Uhrdaten oder die HRV der letzten Nacht noch, wenn die letzte Stunde des Fensters beginnt, kommt «No watch data from last night» bzw. «No HRV from last night»: Stille heisst nie «Import kaputt». Nach eigenem «Ill» im Check-in kommt nichts. Fenster frühestens 05:00, spätestens 11:00. Das Urteil rechnet dieselbe Funktion wie die App (`js/ampel.js` `verdict`, identische Kopie in `supabase/functions/push-reminders/ampel.js`; `node tests/push.test.mjs` schlägt Alarm, wenn sie auseinanderlaufen).
- **Lights out** (Standard AN) statt der festen Abendvorschau: am Vorabend einer frühen Einheit (Start bis 10:00) eine Stunde vor Lichterlöschen, z. B. «Lights out 20:55 · Upper body A at 06:00». Gerechnet aus der ersten Einheit von morgen, der Zeit, die du vorher aufstehst, und dem Schlafbedarf (einstellbar unter **Today → Sleep**, `settings.sleep`; Morgeneinheiten ohne Uhrzeit nehmen werktags den «usual start»). Ohne frühen Start keine Nachricht.
- **Sonntag 18:00** (Standard AUS): «Plan your week».
- **Send test notification** schickt sofort eine Testnachricht an alle Geräte.

Weg der Daten: Knopf in der App (nötig wegen iOS) → Abo in `push_subs` → die App legt Einstellungen und die nächsten 5 Tage Plan in `push_prefs` ab → `pg_cron` ruft alle 5 Minuten die Edge Function `push-reminders` → sie entscheidet (Logik in `logic.js`), merkt sich in `push_sent`, was heute schon raus ist, und sendet per Web Push (VAPID). Ein Tipp auf die Nachricht öffnet die App auf Today.

**Einrichten:** ein Skript, `LifeDashboard-setup\5-push-einrichten.ps1` (Rechtsklick → Mit PowerShell ausführen). Es erzeugt die Schlüssel, trägt den öffentlichen in `js/config.js` ein, setzt die Secrets, veröffentlicht die Function und bereitet das SQL vor (du fügst es im SQL Editor ein). Den Access Token tippst du selbst ein. Danach `js/config.js` und `sw.js` veröffentlichen und pro Gerät in der App einschalten (iPhone: über das Home-Bildschirm-Icon, iOS ab 16.4).

Gut zu wissen: Startwerte (7 Nächte, mindestens 4, 0,5 Streuungen; 20 min Einschlafen, Push 60 min vorher) stehen an einer Stelle in `js/ampel.js` (`START`). Bis die neue Function veröffentlicht ist, sendet der Server weiter die alte Ampel und um 20:00 «Tomorrow: …»; die App funktioniert mit beiden. Jedes angemeldete Gerät lädt die Einstellungen hoch: Solange ein Gerät noch die alte App-Version hat, kann es Schlafwerte und Startzeiten mit den Standardwerten überschreiben, bis es aktualisiert ist. Der Plan für «Tomorrow» reicht fünf Tage voraus und wird bei jedem Öffnen erneuert; ohne Öffnen der App gibt es nach fünf Tagen nur noch die Ampel ohne Einheit. Unter Windows kommen Nachrichten nur, solange der Browser im Hintergrund laufen darf. Logs: Supabase → Edge Functions → push-reminders → Logs; Takt: Integrations → Cron.

## 9. Workouts auf Uhr und Zwift (über intervals.icu), standardmässig AUS

Intervalle aus dem Plan landen als geplante Workouts in intervals.icu, das sie an Garmin und Zwift weitergibt. Zwei Schalter, beide aus:

1. **App:** Settings → *Workouts to watch and Zwift* → «Rides» und/oder «Runs» (`settings.wko`, synchronisiert).
2. **Server:** Repository-Variable `PUSH_WORKOUTS` = `1` (GitHub → Settings → Secrets and variables → Actions → **Variables**). Ohne sie macht `garmin/push_workouts.py` nur einen Trockenlauf und schreibt nur Anzahlen ins Log.

Gesendet wird nur, was Claude im Plan-Block als `wk` liefert (Schritte mit Dauer und Ziel in % FTP, Watt, % LTHR oder % Schwellentempo). Ohne `wk` oder mit fehlendem Ziel sendet die App nichts und nennt den Grund an der Einheit; ein Ziel wird nie aus dem Beschreibungstext geraten. Rad geht als `VirtualRide` (keine Pulsziele, Zwift kann sie nicht), Lauf als `Run`, Kraft gar nicht. Easy, Short, On the road und Auslassen löschen das Workout, Verschieben legt es am neuen Tag an. Das Skript ändert nur Termine, die es selbst angelegt hat, nie vergangene Tage, heute nur vor der Startzeit.

Weg der Daten: App → Tabelle `planned_workouts.days` (nächste 7 Tage) → Garmin-Workflow alle 30 Minuten nach dem Import → `push_workouts.py` → intervals.icu → Garmin Connect / Zwift. Ergebnis pro Workout in `planned_workouts.sent`; die App zeigt «Sent to intervals.icu», «Waiting» oder «Not sent: …», nie «on your watch».

**Einrichten:** `supabase/workouts.sql` einmal im SQL Editor ausführen. In intervals.icu: Settings → Garmin → «Upload planned workouts» ankreuzen (ohne «Not»-Filter); Zwift verbinden; FTP in intervals.icu und Zwift gleich; für Läufe das Schwellentempo in den Lauf-Einstellungen setzen (sonst «No target» auf der Uhr).

## 10. Ausdauer: Fitness-Kurve, Pulsdeckel, Laufband, Wetter

Alles aus vorhandenen Daten, keine Einrichtung. Die Startwerte stehen an einer Stelle in `js/endure.js` (`START`).

- **Am I getting fitter?** (Progress): Tempo der lockeren Läufe bei gleichem Puls, draussen und Laufband getrennt. Zählt nur Läufe ab 25 min mit mindestens 70 % in Zone 1–2, draussen höchstens 15 Hm pro km. Kurve ab 6 Läufen, Linie = Median der letzten 4, Band = übliche Streuung, Vergleich mit 8 Wochen vorher.
- **Pulsdeckel:** Vor einer lockeren Einheit «Keep it under 148 bpm» (Obergrenze Zone 2 aus den intervals.icu-Zonen, also dort richtig einstellen), danach «Easy kept» ab 80 % der Zeit darunter.
- **Laufband-Modus:** «Start on treadmill» nur bei Intervall-Läufen, deren Text klar lesbar ist. Tempi einmal eingeben, die App merkt sich jeden Lauf (`state.belt`) und schlägt das nächste Tempo vor. Wake Lock in installierten PWAs ab iOS 18.4. Ob der Ton bei Stummschalter oder Musik hörbar ist, auf dem Gerät prüfen.
- **Wetter:** Am Vorabend (ab 18:00) und am Tag höchstens eine Karte, wenn es zur Startzeit kalt (≤ 0 °C), gewittrig oder nass (≥ 70 %) ist oder eine Ausfahrt im Dunkeln liegt. Ein Tipp nimmt dieselbe Einheit aufs Laufband bzw. auf Zwift, mit Undo. Kraft- und Testtage nie, nichts wird verschoben. Bei einer Prognose älter als 6 h keine Aussage. Der Wetterort ist fest in `js/brief.js`, unterwegs stimmt die Karte nicht.

## 11. Eignungstest Sportwissenschaft Bern, standardmässig AUS

Einschalten unter Settings → Aptitude test. Dann zeigt Today eine Karte mit dem Countdown bis zur Anmeldefrist bzw. bis zum Test. Die Testseite enthält die Daten, den Haken «I am registered» und eigene Zeiten pro Disziplin (2000 m, 100 m Schwimmen, Wiener Koordinationsparcours, Berner Ballparcours), jeweils mit Datum und Verlauf.

- **Im Code (`js/exam.js`)** stehen nur öffentliche Fakten: Frist 15.2.2027, Haupttermin 7./8.5.2027, Nachtest 12.6.2027 und die Testbeschreibungen. Quelle sind die ISPW-Seite und die Ausführungsbestimmungen (Stand 1.4.2026), gelesen am 24.12.2026. Vor dem Test dort nochmals prüfen.
- **Privat (`state.exam`)** liegen Schalter, Haken und Resultate. Der Sync führt die Resultate pro Eintrag zusammen. Bei `on`/`reg` gewinnt die neuere Änderung.
- **2000 m:** Ohne eigenes Resultat zeigt die App die schnellsten 2000 m aus der Pace-Kurve der Uhr, gekennzeichnet mit «from watch». Ein eingetragener Bahntest geht immer vor.
- **Keine Punkte:** Die Bestimmungen geben 0–10 Punkte linear vor. Die 0- und 10-Punkte-Zeiten werden aber nach jedem Test neu gesetzt und sind nicht veröffentlicht. Die Rangliste ist z-transformiert pro Jahrgang. Deshalb gibt es keine Punkte und keine Schätzung, nur den Link zur Quelle.

## Updates einspielen

1. Dateien ändern.
2. In `sw.js` die `VERSION` hochzählen – sonst zeigen installierte Apps weiter die alte Version.
3. Hochladen. Beim nächsten Öffnen erscheint in der App **New version ready → Reload now**.

Lokal entwickeln: einen beliebigen statischen Server im Ordner starten und `http://localhost:…` öffnen.
Der Offline-Cache ist auf localhost aus (mit `?sw=1` an der Adresse einschaltbar).

## Später: echte iOS-App?

Eine Store- oder TestFlight-Version braucht einen Apple-Developer-Account (99 USD/Jahr) und einen
Mac bzw. Cloud-Build. Gratis geht nur Xcode auf einem Mac mit Ablauf nach 7 Tagen. Die PWA deckt
„nur für mich“ vollständig ab. Falls später nötig, lässt sich dieselbe App mit Capacitor verpacken
(dann wäre auch Apple Health als zweite Garmin-Quelle möglich).
