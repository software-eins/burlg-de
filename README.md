# burlg-de

**Deterministische Berechnung nach den gesetzlichen Grundregeln des deutschen Urlaubsrechts (`BUrlG`, `JArbSchG § 19`, `SGB IX § 208`, `BEEG § 17`, `MuSchG § 24`, Teilzeit-Wechsel, Verfall & Urlaubsabgeltung) — als Zero-Dependency TypeScript-Bibliothek (100 % Browser- & Node-kompatibel), CLI, Local-MCP-Server und Agent-Skill.**

Herausgegeben von **[zeitstrom](https://www.zeitstrom.com) (Software 1 GmbH)** als offene technische Referenz für deutsches Urlaubsrecht (`DE`, Rechtsstand: `2026-12-09`) — ergänzend zu [`software-eins/arbzg-de`](https://github.com/software-eins/arbzg-de).

> [!TIP]
> **Live im Browser testen (100 % client-side im Browser, ohne Daten-Upload):**
> - **Urlaubs- & Urlaubsanspruch-Rechner (`BUrlG`, Teilzeit-Wechsel, Verfall & Abgeltung):** [www.zeitstrom.com/rechner/urlaubsrechner/](https://www.zeitstrom.com/rechner/urlaubsrechner/)
> - **Open-Source-Übersicht von zeitstrom:** [www.zeitstrom.com/open-source/](https://www.zeitstrom.com/open-source/)

> [!IMPORTANT]
> **Hinweis zur Berechnung:**  
> *Technische Berechnung nach den gesetzlichen Grundregeln des Urlaubsrechts (BUrlG, JArbSchG, SGB IX, BEEG, MuSchG) auf Basis der übergebenen Daten. Keine Rechtsberatung und keine Prüfung des Einzelfalls. Tarifverträge, Betriebsvereinbarungen, Vertragsklauseln und nicht übergebene Umstände sind nicht berücksichtigt (siehe `notChecked`). Herausgeber: Software 1 GmbH (zeitstrom).*  
> Dieser Hinweis sowie der Rechtsstand (`legalBasisAsOf`) sind verbindlich in jeder fachlichen JSON-Ausgabe (Library, CLI inkl. Hilfe/Version/`stderr`-Fehler sowie alle 4 MCP-Tools inkl. Fehler-Payloads) enthalten.

---

## Installation & Agent-Skill

```bash
# Als npm-Paket / CLI / Local-MCP
npm install burlg-de
npx burlg-de --help

# Als Agent-Skill für Claude Code, Cursor, Antigravity & Codex (skills.sh)
npx skills add software-eins/burlg-de
```

---

## Funktionsumfang

1. **Gesetzlicher Mindesturlaub, Teilzeit & Sonderansprüche (`B01`, `B09`, `B10`)** — exakte `BigInt`-Bruchrechnung ohne Gleitkomma-Rundungsfehler:
   - **§ 3 Abs. 1, 2 BUrlG**: 24 Werktage (6-Tage-Woche) → 20 Arbeitstage (5-Tage-Woche), proportional zu den regelmäßigen Arbeitstagen pro Woche (tägliche Stunden spielen keine Rolle; `BAG 15.03.2011 – 9 AZR 799/09`, `BAG 10.02.2015 – 9 AZR 53/14 (F)`, `BAG 14.03.2017 – 9 AZR 7/16`, `BAG 19.03.2019 – 9 AZR 406/17`).
   - **§ 19 Abs. 2 JArbSchG (Jugendliche)**: Alter zu Beginn des Kalenderjahres (`01.01.` inkl. BGB-Schaltjahr-Regel `29.02.`): unter 16 = 30 Werktage, unter 17 = 27 Werktage, unter 18 = 25 Werktage (+3 Werktage unter Tage). Altersgrenzen, Vollzeitschulpflicht und Beschäftigungsausnahmen nach §§ 2, 5, 7 JArbSchG werden nicht geprüft.
   - **§ 208 SGB IX (Schwerbehinderung, GdB ≥ 50)**: 5 zusätzliche Arbeitstage bei 5-Tage-Woche (proportional zu den Wochenarbeitstagen; besteht die Schwerbehinderung nicht während des gesamten Kalenderjahres, erfolgt nach § 208 Abs. 2 SGB IX eine Zwölftelung je vollem Kalendermonat im Beschäftigungsverhältnis mit Aufrundung ab 0,5; `BAG 24.10.2006 – 9 AZR 669/05`, `BAG 23.03.2010 – 9 AZR 128/09`). Kein Zusatzurlaub bei bloßer Gleichstellung (GdB 30–40, § 151 Abs. 3 SGB IX).
   - **Gesetzliche Untergrenze (§ 13 Abs. 1 S. 3 BUrlG / § 19 Abs. 2 JArbSchG)**: Vertragliche Vorgaben unterhalb der gesetzlichen Grundregel erzeugen einen kritischen Hinweis (`noStatutoryLimitHit: false`, Exit `2`) und werden für die Berechnung auf den gesetzlichen Grundwert angehoben.
2. **Wartezeit, Teilurlaub & Rundung (`B02–B07`)**:
   - **§ 4 BUrlG (`BAG 17.11.2015 – 9 AZR 179/15`, `BAG 20.10.2015 – 9 AZR 224/14`)**: Voller Urlaubsanspruch entsteht erstmals am Tag *nach* Ablauf der 6-monatigen Wartezeit (Eintritt `01.07.` → im Eintrittsjahr `6/12` Teilurlaub; Monatsenden nach `§§ 187 Abs. 2, 188 Abs. 2, 3 BGB` inkl. `31.01.` und `29.02.`). Kurze Unterbrechungen (1–7 Tage) ohne Angabe zu `continuesPreviousRelationship` erzeugen einen Warnhinweis mit beiden Rechenwerten (getrennt vs. einheitliches Arbeitsverhältnis).
   - **§ 5 Abs. 1, 2 BUrlG (`BAG 23.01.2018 – 9 AZR 200/17`)**: Zwölftelung je vollem Beschäftigungsmonat (jeder abgeschlossene Monat wird ausschließlich nach der in diesem Monat gültigen Arbeitszeit bewertet, inkl. jahresübergreifendem Kurzarbeitsverhältnis vor Wartezeitablauf); Bruchteile `≥ 0,5` werden bei Teilurlaub auf volle Tage aufgerundet, Bruchteile `< 0,5` bleiben unverändert bestehen (kein Abrunden).
   - **Ausscheiden in der 2. Jahreshälfte (`BAG 18.02.2014 – 9 AZR 765/12`, `BAG 09.08.2016 – 9 AZR 51/16`, `BAG 08.05.2018 – 9 AZR 578/17`)**: Voller gesetzlicher Mindesturlaub nach erfüllter Wartezeit; optionale Pro-rata-temporis-Klausel (`proRataContractualSurplus: true`, Standardmodus `"total-with-statutory-floor"` nach Typ MDK-T / TV-L oder reine Vertragsauslegung `"surplus-only"`) kürzt höchstens bis auf den gesetzlichen Vollurlaub (ohne gesetzliche §-5-Abs.-2-Aufrundung).
   - **§ 6 Abs. 1 BUrlG (`BAG 16.12.2014 – 9 AZR 295/13`)**: Angerechnet wird ausschließlich tatsächlich bereits gewährter oder abgegoltener Urlaub (`priorEmployerGrantedDays`). Bei mehreren Arbeitsverhältnissen im selben Jahr erfolgt keine pauschale automatische Kappung ohne ausdrückliches `capMultiRelationshipDoubleClaims: true`.
3. **Unterjähriger Wechsel der Arbeitstage (`B08` — Vollzeit ↔ Teilzeit)**:
   - **Abschnittsweise Berechnung (`BAG 14.03.2017 – 9 AZR 7/16`, `BAG 10.02.2015 – 9 AZR 53/14 (F)`, `EuGH C-486/08 Tirol`, `C-415/12 Brandes`, `C-219/14 Greenfield`)**: Aufteilung über `scheduleSegments` (z. B. Jan–Jun 5 Tage, Jul–Dez 3 Tage → `15 + 9 = 24` Tage). Hinweis: Die Bruchrechnung selbst ist exakt (`BigInt`), bei **untermonatigem** Wechsel (z. B. am 15. eines Monats) verwendet `burlg-de` jedoch eine **monatsgewichtete Näherung** (nicht die individuelle Jahresarbeitstage-Formel — siehe `notChecked`).
4. **Elternzeit-Kürzung (`B11` — `§ 17 Abs. 1, 4 BEEG`)**:
   - Monatsgenaue Kürzung um 1/12 ausschließlich für **volle Kalendermonate** (mit den jeweiligen Wochenarbeitstagen und ggf. in diesem Monat bestehender Schwerbehinderung, `BAG 17.05.2011 – 9 AZR 197/10`) und **nur** bei wirksamer (ausdrücklicher oder stillschweigender, `BAG 19.03.2019 – 9 AZR 495/17`) Arbeitgeber-Erklärung vor Vertragsende (`BAG 19.05.2015 – 9 AZR 725/13`, `BAG 19.03.2019 – 9 AZR 362/18`, `BAG 16.04.2024 – 9 AZR 165/23`). Bei Teilzeitarbeit während der Elternzeit wäre eine Kürzung nach `§ 17 Abs. 1 S. 2 BEEG` ausgeschlossen (`noStatutoryLimitHit: false`, Exit `2`).
5. **Übertragung, Verfall, Mitwirkungsobliegenheit & 15-Monats-Regel (`B12`)**:
   - **§ 7 Abs. 3 BUrlG + `EuGH Max-Planck` / `BAG 19.02.2019 – 9 AZR 423/16` / `9 AZR 541/15` / `BAG 20.12.2022 – 9 AZR 266/20`**: Ohne angegebene rechtzeitige Hinweis- und Aufforderungspflicht des Arbeitgebers verfallen weder der gesetzliche Urlaub noch beginnt die dreijährige Verjährung; nachträgliche Erfüllung lässt sich über `noticeDate` abbilden. Teilurlaub nach § 5 Abs. 1 lit. a BUrlG kann über `partialLeaveSection5aCarryoverRequested` auf das gesamte Folgejahr übertragen werden (§ 7 Abs. 3 S. 4 BUrlG).
   - **Langzeitkrankheit (`EuGH C-350/06 Schultz-Hoff`, `EuGH C-214/10 KHS`, `EuGH C-518/20`, `BAG 24.03.2009 – 9 AZR 983/07`, `BAG 09.08.2011 – 9 AZR 425/10`, `BAG 07.08.2012 – 9 AZR 353/10`, `BAG 30.11.2021 – 9 AZR 143/21`, `BAG 20.12.2022 – 9 AZR 245/19`, `BAG 31.01.2023 – 9 AZR 107/20`)**: Unterscheidet zwischen durchgehender Arbeitsunfähigkeit ab Jahresbeginn, früher Erkrankung mit Teilverfall (`BAG 9 AZR 107/20`, optional genauer über `workdaysWorkedBeforeIllness` & `employerReactionWorkdays`), Genesung (`BAG 9 AZR 425/10`) und Überschneidung mit verlängerten Schutzfristen.
   - **Mutterschutz & Elternzeit (`§ 17 Abs. 2 BEEG`, `§ 24 S. 2 MuSchG`)**: Übertragung bis zum Ende des auf die Rückkehr folgenden Kalenderjahres.
6. **Urlaubsabgeltung (`B13` — `§ 7 Abs. 4, § 11 Abs. 1 BUrlG`)**:
   - Berechnung auf Basis des maßgeblichen 13-Wochen-Referenzverdienstes nach den Verhältnissen im Zeitpunkt der rechtlichen Beendigung (ohne Einmalzahlungen und ohne unverschuldete Verdienstkürzungen nach `§ 11 Abs. 1 S. 3 BUrlG`, `BAG 16.04.2024 – 9 AZR 165/23`, `BAG 03.06.2025 – 9 AZR 137/24 Rn. 14`; optional mit `paidReferenceWorkdays` ausschließlich zusammen mit `grossEarningsLast13WeeksEur`) oder ungekürztem Monatsbrutto zum Beendigungszeitpunkt (`× 3 / (13 × Arbeitstage/Woche)`). Ein Referenzverdienst von `0 €` bei Resturlaubstagen `> 0` wird zum Schutz vor unbereinigten Ausfallzeiten abgewiesen.

---

## Schnellstart

### TypeScript / JavaScript (Node & Browser — 0 `node:*`-Imports im Core)

```ts
import {
  calculateVacationEntitlement,
  evaluateCarryoverAndExpiry,
  calculateLeavePayout,
} from "burlg-de";

// 1. Unterjähriger Teilzeit-Wechsel (Jan–Jun 5 Tage, Jul–Dez 3 Tage bei 30 Tagen / 5-Tage-Woche)
const res = calculateVacationEntitlement({
  year: 2026,
  contractualAnnualDays: 30,
  contractualReferenceWorkdays: 5,
  scheduleSegments: [
    { from: "2026-01-01", to: "2026-06-30", workdaysPerWeek: 5 },
    { from: "2026-07-01", to: "2026-12-31", workdaysPerWeek: 3 },
  ],
});
console.log(res.entitlement.totalDays); // 24
console.log(res.legalNotice);

// 2. Übertragung & Mitwirkungsobliegenheit berechnen
const carry = evaluateCarryoverAndExpiry({
  leaveYear: 2026,
  remainingDays: 8,
  asOfDate: "2027-04-01",
  employerFulfilledNoticeDuty: false,
});
console.log(carry.expired); // false (protected-no-expiry)

// 3. Urlaubsabgeltung bei Ausscheiden (§ 7 Abs. 4, § 11 Abs. 1 BUrlG)
const payout = calculateLeavePayout({
  remainingDays: 10,
  workdaysPerWeek: 5,
  monthlyGrossSalaryEur: 4000,
});
console.log(payout.grossPayoutFormattedDe); // "1.846,15 €"
```

### CLI & Local-MCP

```bash
# Urlaubsanspruch direkt per Flags oder JSON (--stdin) berechnen
npx burlg-de calculate --year 2026 --workdays 3 --contractual-days 30 --start 2026-07-01 --pretty
printf '{"year":2026,"workdaysPerWeek":5,"contractualAnnualDays":30}' | npx burlg-de calculate --stdin --pretty

# Übertragung & Verfallstermin berechnen
npx burlg-de carryover --leave-year 2026 --remaining-days 8 --as-of 2027-04-01 --notice-fulfilled false --pretty

# Urlaubsabgeltung berechnen
npx burlg-de payout --remaining-days 10 --workdays 5 --monthly-gross 4000 --pretty

# Regelkatalog inkl. BAG-/EuGH-Aktenzeichen & notChecked abrufen
npx burlg-de rules --pretty

# Lokalen Zero-Dependency MCP-Server über stdio starten (Claude, Cursor, Antigravity, n8n)
npx -y burlg-de@0.1.1 mcp
```

---

## Was ausdrücklich NICHT automatisch berücksichtigt wird (`notChecked`)

- Abweichende tarifvertragliche Urlaubsregelungen (z. B. TVöD, TV-L, IG Metall, BRTV-Bau / SOKA-BAU, § 13 Abs. 1 BUrlG)
- Betriebsvereinbarungen oder einzelvertragliche Sonderklauseln (inkl. abweichender Verfalls-/Ausschlussfristen für vertraglichen Mehrurlaub, `BAG 9 AZR 423/16`, `9 AZR 575/10`, oder vertraglicher Ausschluss des 15-Monats-Verfalls, `BAG 15.07.2025 – 9 AZR 198/24`)
- Individuelle Beurteilung eines engen sachlichen Zusammenhangs bei kurzzeitigen Unterbrechungen zwischen zwei Arbeitsverhältnissen (`BAG 20.10.2015 – 9 AZR 224/14` — steuerbar über `continuesPreviousRelationship`)
- Sonderregeln für Kurzarbeit Null (`EuGH C-229/11 Heimann`, `BAG 9 AZR 225/21`), unbezahlten Sonderurlaub (`BAG 9 AZR 315/17`), Altersteilzeit-Blockmodell oder Prozessvergleiche (`BAG 03.06.2025 – 9 AZR 104/24`)
- Mehrere parallele Arbeitsverträge mit demselben Arbeitgeber (`EuGH 08.10.2026 – C-706/23`) sowie Heimarbeiter (§ 12 BUrlG), Beamte, Richter, Soldaten oder freie Mitarbeiter
- Altersgrenzen, Vollzeitschulpflicht und Beschäftigungsausnahmen nach §§ 2, 5, 7 JArbSchG
- Monatsgewichtete Näherung bei **untermonatigem** Wechsel der Arbeitstage gegenüber einer exakten Jahresarbeitstage-Formel (`BAG 14.03.2017 – 9 AZR 7/16`) sowie Umrechnung von Vorarbeitgeber-/Vorjahres-Resturlaub bei abweichenden Wochenarbeitstagen (`EuGH C-219/14 Greenfield`)
- Kalendermonate statt Zeitmonate bei § 208 Abs. 2 SGB IX sowie fehlende Arbeitgeber-Kenntnis beim Verfall (`BAG 30.11.2021 – 9 AZR 143/21`)
- Wirksamkeit einer stillschweigenden §-17-BEEG-Kürzungserklärung (`BAG 19.03.2019 – 9 AZR 495/17`), Nachweis des Zugangs vor Vertragsende (`BAG 9 AZR 725/13`, `9 AZR 165/23`) sowie zeitliche Zuordnung genommener Urlaubstage für § 17 Abs. 4 BEEG
- Einzelfallprüfung zu § 11 Abs. 1 BUrlG: vertraglich geschuldete, regelmäßige Überstundenvergütung (`EuGH 13.12.2018 – C-385/17 Hein`), Einmalzahlungen, dauerhafte Verdiensterhöhungen (§ 11 Abs. 1 S. 2), unverschuldete Verdienstkürzungen (§ 11 Abs. 1 S. 3, `BAG 9 AZR 165/23`, `BAG 9 AZR 137/24`), variable Vergütung, Vollzeit-Bestandsschutz (`BAG 9 AZR 486/17`), Eigenkündigung (`EuGH C-218/22`), Steuer/SV & Verjährung (`BAG 9 AZR 456/20`)
- Einzelfallprüfung dringender Übertragungsgründe (§ 7 Abs. 3 S. 2 BUrlG), konkreter Nachweis/Unmöglichkeit der Arbeitgeber-Mitwirkungsobliegenheit (`BAG 9 AZR 541/15`, `9 AZR 423/16`, `9 AZR 143/21`) sowie konkrete Arbeitstage/Reaktionsfrist bei früher Erkrankung (`BAG 31.01.2023 – 9 AZR 107/20`)

---

## Systemvoraussetzungen, Präzision & Entwicklung

- **Laufzeit (`dist/` / npm-Paket):** Node.js `>= 20`, Browser & Edge (reines ESM, `0` Runtime-Dependencies, `"sideEffects": false`, `0` `node:*`-Imports im Core, gültige `.js`-Importe in `dist/*.d.ts`).
- **Eingabegenauigkeit:** `workdaysPerWeek` (`0,01..7`, max. 6 Nachkommastellen), Urlaubstage (`0..366`, max. 6 Nachkommastellen – einheitlich auch in `calculateAnnualHolidayEntitlement`), Geldbeträge (`0..100.000.000 €`, max. 4 Nachkommastellen – centgenaue Übereinstimmung im sicheren IEEE-754-Bereich, durch Tests abgesichert). `calculateAnnualHolidayEntitlement` unterstützt optional `countFrom` (Rollout-Stichtag) und rechnet intern exakt rational (`BigInt`) ohne 5-Dezimal-Zwischenrundung.
- **Entwicklung / `npm test`:** Node.js `>= 22.18` (native TypeScript-Ausführung ohne zusätzliche Test-Dependencies).

## zeitstrom MCP-Ökosystem & produktive Urlaubs- und Zeiterfassung

`burlg-de` rechnet lokal, deterministisch und ohne Cloud-Abhängigkeit. Für produktive Mitarbeiter-Zeiterfassung, automatisierte Urlaubs- & Abwesenheitskonten, NFC-/Wallet-Terminals, Monatsberichte und Lohnexporte betreibt **[zeitstrom](https://www.zeitstrom.com)** (Software 1 GmbH, Hosting der Cloud-Plattform in der EU bei einem nach ISO/IEC 27001 zertifizierten Anbieter) außerdem den derzeit kostenlosen Basic-Tarif (bis 5 aktive Mitarbeiter), die [Open-Source-Übersicht & Browser-Rechner](https://www.zeitstrom.com/open-source/) sowie die offiziell in der [MCP Registry](https://www.zeitstrom.com/mcp/) gelisteten Endpunkte:

| MCP-Server (Official MCP Registry) | Transport / Endpunkt | Zweck |
|---|---|---|
| **`com.zeitstrom/burlg-de`** | `stdio` (`npx -y burlg-de@0.1.1 mcp`) | Lokale BUrlG-/JArbSchG-/SGB-IX-/BEEG-/MuSchG-Urlaubs-, Verfalls- & Abgeltungs-Tools (4 Tools) |
| **`com.zeitstrom/arbzg-de`** | `stdio` (`npx -y arbzg-de@0.1.1 mcp`) | Lokale ArbZG-/JArbSchG-/MuSchG-, Feiertags- & Lohnimport-Tools (4 Tools) |
| **`com.zeitstrom/mcp`** | `https://mcp.zeitstrom.com/mcp` (OAuth 2.1) | Produktive zeitstrom-Zeiterfassung (21 Live-Tools für alle Tarife inkl. Basic) |
| **`com.zeitstrom/mcp-public`** | `https://mcp.zeitstrom.com/public` (Zero-Auth) | Kostenloses zeitstrom-Basic-Konto direkt anlegen (bis 5 aktive Mitarbeiter) |
| **`com.zeitstrom/advisor`** | `https://www.zeitstrom.com/api/mcp` (Zero-Auth) | Read-Only TCO-, Terminal-, ROI- & Angebots-Tools |

Siehe auch: [zeitstrom Urlaubsrechner im Browser](https://www.zeitstrom.com/rechner/urlaubsrechner/), [zeitstrom Open Source](https://www.zeitstrom.com/open-source/) und [`software-eins/arbzg-de`](https://github.com/software-eins/arbzg-de).

## Lizenz

[MIT](./LICENSE) — Software 1 GmbH (zeitstrom).

**Haftungshinweis für Deutschland:** Maßgeblich ist die MIT-Lizenz. Soweit deutsches Recht zwingend gilt, haftet die Software 1 GmbH für Vorsatz und grobe Fahrlässigkeit, bei arglistigem Verschweigen eines Mangels, für Schäden aus der Verletzung von Leben, Körper oder Gesundheit sowie nach dem Produkthaftungsgesetz. Die Ergebnisse sind technische Berechnungen auf Basis der übergebenen Daten; sie ersetzen keine Rechts- oder Steuerberatung.
