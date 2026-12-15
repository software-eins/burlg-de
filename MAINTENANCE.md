# Wartungs- & Release-Standard (`burlg-de`)

Dieses Repository folgt dem dauerhaften Open-Source-Wartungsstandard der Software 1 GmbH (zeitstrom): **echte fachliche und technische Pflege, keine künstlichen Schein-Commits**.

## 1. Laufende Automatisierung

1. **Monatlich gebündeltes Dependabot (`.github/dependabot.yml`):**
   - Bündelt Updates für `devDependencies` (`typescript`, `@types/node`) sowie `github-actions` jeweils am ersten Montag im Monat in je maximal einem kompakten PR.
   - `burlg-de` bleibt strikt **Zero-Dependency** zur Laufzeit (`dependencies` leer).
2. **Wöchentlicher Cloud-Healthcheck & Gesetzes-/Link-Watch (`.github/workflows/weekly-health.yml`):**
   - Läuft jeden Montag (`07:00 UTC`) gegen Node 22 & 24 (`npm ci`, `typecheck`, `build`, `test`, `npm pack --dry-run`).
   - Prüft die in `.github/legal-watch-baseline.json` hinterlegten Normtexte auf `gesetze-im-internet.de` (`§§ 3, 4, 5, 6, 7, 11, 13 BUrlG`, `§ 19 JArbSchG`, `§ 208 SGB IX`, `§ 17 BEEG`, `§ 24 MuSchG`) per SHA-256-Hash des reinen Normtextes sowie alle `zeitstrom.com`-Rücklinks auf HTTP 200.
   - Öffnet oder aktualisiert automatisch ein GitHub-Issue (`[Legal & Link Watch] Prüfbedarf erkannt`), sobald sich ein Gesetzestext ändert oder ein Link ausfällt.
3. **Automatischer Nov.-Reminder:**
   - Zwischen dem 1. und 14. November öffnet der wöchentliche Workflow automatisch genau ein Jahres-Wartungs-Issue für das Folgejahr.

## 2. Jährliche Kalender- & Jahresgrenzen-Checkliste (November / Dezember)

Vor jedem Jahreswechsel (für einen regulären Patch-Release `v0.x.y` bei Bedarf):

- [ ] **Kalender- & Jahresgrenzen für das Folgejahr prüfen:**
  - Schaltjahrprüfung (`29.02.`), BGB-Altersstichtag am `01.01.` für Jugendliche (`§ 19 Abs. 2 JArbSchG`).
  - 6-Monats-Wartezeit-Monatsenden (`§§ 187 Abs. 2, 188 Abs. 2, 3 BGB`, insbesondere `31.01.` / `28./29.02.`).
  - 15-Monats-Verfallsfrist (`31.03.` des übernächsten Jahres bei Langzeitkrankheit) und dreijährige Verjährungsfrist.
- [ ] **Gesetzes- & Rechtsprechungs-Check:**
  - Änderungen an `BUrlG`, `JArbSchG § 19`, `SGB IX § 208`, `BEEG § 17`, `MuSchG § 24` zum `01.01.` prüfen.
  - Neue Leitentscheidungen von BAG & EuGH prüfen — **insbesondere vorgemerkte Entscheidung `BAG 9 AZR 124/26` (Anhörung/Verhandlung voraussichtlich 16.03.2027) zur Verjährung & Mitwirkungsobliegenheit**.
  - Falls Änderungen greifen: Engine + Regressionstests anpassen, `LEGAL_BASIS_AS_OF` (`src/types.ts`), `README.md`, `skills/burlg-de/SKILL.md` und `.github/legal-watch-baseline.json` aktualisieren.
- [ ] **Plattform- & Link-Check:**
  - Node-LTS-Matrix in `.github/workflows/ci.yml` und `weekly-health.yml` prüfen.
  - Alle Links auf `www.zeitstrom.com/open-source/`, `www.zeitstrom.com/rechner/urlaubsrechner/` und `www.zeitstrom.com/mcp/` verifizieren.
- [ ] **Sauberer Release-Ablauf (falls Patch nötig):**
  - `version` in `package.json`, `src/types.ts` (`PACKAGE_VERSION`), `server.json` und `skills/burlg-de/SKILL.md` synchron erhöhen.
  - `npm run typecheck && npm run build && npm test` + Tarball-Consumer-Test (`NodeNext` & `Bundler`) lokal grün prüfen.
  - GitHub Release `vX.Y.Z` veröffentlichen → `.github/workflows/release.yml` publiziert automatisch per npm Trusted Publishing (OIDC + Sigstore Provenance).
  - Anschließend `mcp-publisher publish` für `com.zeitstrom/burlg-de@X.Y.Z` ausführen.
