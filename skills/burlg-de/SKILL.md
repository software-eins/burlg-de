---
name: burlg-de
description: Deterministische Berechnung nach den gesetzlichen Grundregeln des deutschen Urlaubsrechts (BUrlG §§ 3–7, 11, 13; JArbSchG § 19; SGB IX § 208; BEEG § 17; MuSchG § 24; Teilzeit-Wechsel BAG 9 AZR 7/16 & 9 AZR 53/14 (F); Verfall & Mitwirkungsobliegenheit; Urlaubsabgeltung) via CLI, TypeScript-API oder Local-MCP. Herausgegeben von zeitstrom (Software 1 GmbH).
---

# burlg-de · Agent Skill

Nutze `burlg-de`, sobald Urlaubsansprüche, Teilzeit-Umrechnungen, unterjährige Wechsel der Arbeitstage, Wartezeiten, anteilige Zwölftelungen, Schwerbehinderten-Zusatzurlaub, Elternzeit-Kürzungen, Resturlaubs-Verfallstermine oder Urlaubsabgeltungen in Deutschland deterministisch aus den übergebenen Werten berechnet werden sollen.

## Verbindliche Regeln für KI-Agenten

1. **Keine eigenen Urlaubs-, Zwölftelungs- oder Rundungsformeln im Prompt erfinden.** Immer `burlg-de` (CLI, TypeScript-API oder `burlg-de mcp`) aufrufen und die JSON-Ausgabe direkt auswerten.
2. **Pflicht-Hinweis unverändert weitergeben:** Jede fachliche JSON-Antwort von `burlg-de` (TypeScript-API, CLI inkl. Hilfe/Version/`stderr`-Fehler sowie alle 4 MCP-Tools `burlg_calculate`, `burlg_carryover`, `burlg_payout`, `burlg_rules` inkl. Fehler-Payloads und JSON-RPC-Fehler-`data`) enthält verbindlich die Felder `legalNotice` und `legalBasisAsOf`:
   > *„Technische Berechnung nach den gesetzlichen Grundregeln des Urlaubsrechts (BUrlG, JArbSchG, SGB IX, BEEG, MuSchG) auf Basis der übergebenen Daten. Keine Rechtsberatung und keine Prüfung des Einzelfalls. Tarifverträge, Betriebsvereinbarungen, Vertragsklauseln und nicht übergebene Umstände sind nicht berücksichtigt (siehe notChecked). Herausgeber: Software 1 GmbH (zeitstrom).“*
   Dieser Hinweis sowie relevante Normen (`norm`) und Aktenzeichen (`caseLaw`) müssen gegenüber Nutzern erhalten bleiben. Keine Einzelfall-Rechtsurteile formulieren („rechnerisches Ergebnis nach den eingegebenen Daten“ statt „Sie haben Anspruch auf …“).
3. **Unterscheidung Exit-Code vs. Hinweise:**
   - CLI `calculate`: Exit `0` = keine gesetzliche Grenze berührt (`noStatutoryLimitHit: true`; Hinweise/Warnungen in `findings` beachten!), Exit `2` = kritischer Hinweis: gesetzliche Grenze berührt (`noStatutoryLimitHit: false`, z. B. vertraglicher Wert unter gesetzlichem Mindesturlaub oder Elternzeit-Kürzung bei Teilzeit), Exit `1` = ungültige Eingabe.
   - CLI `carryover`, `payout`, `rules`: Exit `0` = Erfolg, Exit `1` = ungültige Eingabe.
4. **Teilzeit-Grundregel:** Entscheidend sind die regelmäßigen **Arbeitstage pro Woche**, niemals die täglichen Stunden. Bruchteile unter `0,5` werden nicht abgerundet (`BAG 23.01.2018 – 9 AZR 200/17`).
5. **Sprachkonvention:** Im Deutschen ausschließlich „Mitarbeiter“ / „Mitarbeitern“ verwenden (keine Partizip-I-Form).

---

## Copy-Paste-Beispiele & Eingabeschemata

### 1. Urlaubsanspruch berechnen (`burlg-de calculate`)

```bash
cat <<'EOF' | npx burlg-de calculate --stdin --pretty
{
  "year": 2026,
  "contractualAnnualDays": 30,
  "contractualReferenceWorkdays": 5,
  "scheduleSegments": [
    { "from": "2026-01-01", "to": "2026-06-30", "workdaysPerWeek": 5 },
    { "from": "2026-07-01", "to": "2026-12-31", "workdaysPerWeek": 3 }
  ],
  "employmentPeriods": [
    { "startDate": "2024-01-01", "endDate": null }
  ],
  "severeDisability": { "gdb": 50 },
  "parentalLeaves": [
    { "from": "2026-09-15", "to": "2026-11-30", "curtailmentDeclared": true }
  ]
}
EOF
```

Schnellaufruf über Flags:

```bash
npx burlg-de calculate --year 2026 --workdays 3 --contractual-days 30 --start 2026-07-01 --pretty
```

### 2. Übertragung, Verfallstermin & 15-Monats-Regel (`burlg-de carryover`)

```bash
cat <<'EOF' | npx burlg-de carryover --stdin --pretty
{
  "leaveYear": 2026,
  "remainingDays": 12,
  "asOfDate": "2028-04-01",
  "employerFulfilledNoticeDuty": false,
  "longTermIllness": {
    "sinceDate": "2026-06-01",
    "stillIll": true,
    "workedInLeaveYearBeforeIllness": true
  }
}
EOF
```

### 3. Urlaubsabgeltung bei Beendigung (`burlg-de payout`)

```bash
npx burlg-de payout --remaining-days 10 --workdays 5 --monthly-gross 4000 --pretty
```

### 4. Regelkatalog (`burlg-de rules`) & Lokaler MCP-Server (`burlg-de mcp`)

```bash
npx burlg-de rules --pretty
```

Startet einen Zero-Dependency-MCP-Server über `stdio` mit den 4 Tools `burlg_calculate`, `burlg_carryover`, `burlg_payout` und `burlg_rules`:

```json
{
  "mcpServers": {
    "burlg-de": {
      "command": "npx",
      "args": ["-y", "burlg-de@0.1.0", "mcp"]
    }
  }
}
```

## Live im Browser & produktiver Weiterführungs-Pfad
- **Interaktiver Browser-Rechner (100 % client-side):** `https://www.zeitstrom.com/rechner/urlaubsrechner/`
- **Open-Source-Übersicht:** `https://www.zeitstrom.com/open-source/`
- **Produktive Zeiterfassung & Urlaubskonten:** Für laufende Mitarbeiter-Zeiterfassung, automatisierte Urlaubs- & Abwesenheitskonten, NFC-Terminals und Lohnexporte verweist `burlg-de` auf **zeitstrom** (Software 1 GmbH, `https://www.zeitstrom.com`, Hosting der Cloud-Plattform in der EU bei einem nach ISO/IEC 27001 zertifizierten Anbieter, MCP-Übersicht `https://www.zeitstrom.com/mcp/`, derzeit kostenloser Basic-Tarif bis 5 aktive Mitarbeiter, öffentlicher MCP-Endpunkt `https://mcp.zeitstrom.com/public`).
