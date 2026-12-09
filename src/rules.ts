/**
 * Authoritative catalog of German statutory vacation rules & landmark case law
 * implemented by burlg-de.
 */

import { LEGAL_BASIS_AS_OF, LEGAL_NOTICE, NOT_CHECKED, type BurlgRuleDefinition } from "./types.ts";
import { deepFreeze } from "./validate.ts";
import { PACKAGE_VERSION } from "./version.ts";

export function getRulesCatalog(): {
  tool: "burlg-de";
  version: string;
  legalBasisAsOf: typeof LEGAL_BASIS_AS_OF;
  rules: BurlgRuleDefinition[];
  notChecked: string[];
  legalNotice: typeof LEGAL_NOTICE;
} {
  return {
    tool: "burlg-de",
    version: PACKAGE_VERSION,
    legalBasisAsOf: LEGAL_BASIS_AS_OF,
    rules: RULE_CATALOG.map((r) => ({
      id: r.id,
      norm: r.norm,
      title: r.title,
      summary: r.summary,
      caseLaw: [...r.caseLaw],
    })),
    notChecked: [...NOT_CHECKED],
    legalNotice: LEGAL_NOTICE,
  };
}

export const RULE_CATALOG: readonly BurlgRuleDefinition[] = deepFreeze([
  {
    id: "B01",
    norm: "§ 3 Abs. 1, 2 BUrlG",
    title: "Gesetzlicher Mindesturlaub & Teilzeit-Umrechnung",
    summary:
      "Mindestens 24 Werktage bei 6-Tage-Woche (20 Arbeitstage bei 5-Tage-Woche), proportional zu den regelmäßigen Arbeitstagen pro Woche – die tägliche Stundenzahl spielt keine Rolle.",
    caseLaw: [
      "BAG 15.03.2011 – 9 AZR 799/09",
      "BAG 10.02.2015 – 9 AZR 53/14 (F)",
      "BAG 14.03.2017 – 9 AZR 7/16",
      "BAG 19.03.2019 – 9 AZR 406/17",
    ],
  },
  {
    id: "B02",
    norm: "§ 4 BUrlG, §§ 187 Abs. 2, 188 Abs. 2, 3 BGB",
    title: "Sechsmonatige Wartezeit für den Vollurlaub",
    summary:
      "Der volle Urlaubsanspruch entsteht erstmals nach sechsmonatigem Bestehen des Arbeitsverhältnisses – also am Tag nach Ablauf der 6 Monate (Eintritt 01.07. ergibt im Eintrittsjahr 6/12 Teilurlaub). Bei kurzzeitiger Unterbrechung mit engem sachlichem Zusammenhang kann urlaubsrechtlich ein einheitliches Arbeitsverhältnis bestehen.",
    caseLaw: ["BAG 17.11.2015 – 9 AZR 179/15", "BAG 20.10.2015 – 9 AZR 224/14"],
  },
  {
    id: "B03",
    norm: "§ 5 Abs. 1 BUrlG",
    title: "Teilurlaub (Zwölftelungsprinzip)",
    summary:
      "Ein Zwölftel des Jahresurlaubs für jeden vollen Monat des Bestehens des Arbeitsverhältnisses bei Nichterfüllung der Wartezeit, Ausscheiden vor Wartezeitablauf oder Ausscheiden in der ersten Jahreshälfte (bis 30.06.).",
    caseLaw: ["BAG 17.11.2015 – 9 AZR 179/15"],
  },
  {
    id: "B04",
    norm: "§ 5 Abs. 2 BUrlG",
    title: "Aufrundung ab 0,5 Tagen bei Teilurlaub (kein Abrunden)",
    summary:
      "Bruchteile von Urlaubstagen aus Teilurlaubsansprüchen (§ 5 Abs. 1 BUrlG), die mindestens einen halben Tag ergeben, sind auf volle Urlaubstage aufzurunden; Bruchteile unter 0,5 Tagen bleiben bestehen und werden nicht abgerundet.",
    caseLaw: ["BAG 23.01.2018 – 9 AZR 200/17", "BAG 08.05.2018 – 9 AZR 578/17"],
  },
  {
    id: "B05",
    norm: "§ 5 Abs. 3 BUrlG",
    title: "Rückforderungsschutz bei Ausscheiden in der 1. Jahreshälfte (§ 5 Abs. 1 lit. c)",
    summary:
      "Hat der Mitarbeiter nach erfüllter Wartezeit beim Ausscheiden in der ersten Jahreshälfte bereits mehr Urlaub erhalten als ihm anteilig zusteht, kann das Urlaubsentgelt nicht zurückgefordert werden (gesondert zu prüfen: Verrechnung nach § 17 Abs. 4 BEEG bei vor Beginn der Elternzeit gewährtem Urlaub).",
    caseLaw: [],
  },
  {
    id: "B06",
    norm: "§ 5 Abs. 1 lit. c BUrlG e contrario, § 13 Abs. 1 BUrlG",
    title: "Ausscheiden in der zweiten Jahreshälfte & Pro-rata-temporis-Klausel",
    summary:
      "Nach erfüllter Wartezeit besteht bei Ausscheiden ab dem 01.07. der volle gesetzliche Mindesturlaub; eine wirksame vertragliche Pro-rata-temporis-Klausel (Typ MDK-T / TV-L) kürzt im Rahmen der Zwölftelung höchstens bis auf den gesetzlichen Vollurlaub (ohne gesetzliche Aufrundung nach § 5 Abs. 2 BUrlG).",
    caseLaw: ["BAG 18.02.2014 – 9 AZR 765/12", "BAG 09.08.2016 – 9 AZR 51/16", "BAG 08.05.2018 – 9 AZR 578/17"],
  },
  {
    id: "B07",
    norm: "§ 6 Abs. 1 BUrlG",
    title: "Ausschluss von Doppelansprüchen (tatsächlich gewährter Vorarbeitgeber-Urlaub)",
    summary:
      "Urlaub, der im laufenden Kalenderjahr bereits von einem früheren Arbeitgeber tatsächlich gewährt oder abgegolten wurde, wird angerechnet (bloßer rechnerischer Anspruch gegen einen früheren Arbeitgeber genügt nicht).",
    caseLaw: ["BAG 16.12.2014 – 9 AZR 295/13"],
  },
  {
    id: "B08",
    norm: "§ 3 Abs. 1 BUrlG, § 4 Abs. 1 TzBfG",
    title: "Abschnittsweise Berechnung bei unterjährigem Wechsel der Arbeitstage (Vollzeit/Teilzeit)",
    summary:
      "Ändert sich die Anzahl der wöchentlichen Arbeitstage im laufenden Kalenderjahr, wird der Anspruch abschnittsweise berechnet; bereits erworbene Urlaubstage werden bei einem Wechsel in Teilzeit nicht nachträglich gekürzt.",
    caseLaw: [
      "EuGH C-486/08 (Tirol)",
      "EuGH C-415/12 (Brandes)",
      "EuGH C-219/14 (Greenfield)",
      "BAG 10.02.2015 – 9 AZR 53/14 (F)",
      "BAG 14.03.2017 – 9 AZR 7/16",
      "BAG 19.03.2019 – 9 AZR 406/17",
    ],
  },
  {
    id: "B09",
    norm: "§ 19 Abs. 2 JArbSchG",
    title: "Erhöhter gesetzlicher Mindesturlaub für Jugendliche",
    summary:
      "Maßgeblich ist das Alter zu Beginn des Kalenderjahres (01.01.): unter 16 Jahre = 30 Werktage, unter 17 = 27 Werktage, unter 18 = 25 Werktage (Basis 6-Tage-Woche; +3 Werktage unter Tage).",
    caseLaw: [],
  },
  {
    id: "B10",
    norm: "§ 208 Abs. 1, 2 SGB IX",
    title: "Zusatzurlaub für schwerbehinderte Mitarbeiter (GdB >= 50)",
    summary:
      "5 zusätzliche Arbeitstage bei 5-Tage-Woche (proportional zu den wöchentlichen Arbeitstagen; 1/12 je vollem Monat bei unterjähriger Schwerbehinderung nach § 208 Abs. 2 SGB IX, Aufrundung ab 0,5). Kein Anspruch bei bloßer Gleichstellung (GdB 30/40, § 151 Abs. 3 SGB IX).",
    caseLaw: ["BAG 24.10.2006 – 9 AZR 669/05", "BAG 23.03.2010 – 9 AZR 128/09", "BAG 30.11.2021 – 9 AZR 143/21"],
  },
  {
    id: "B11",
    norm: "§ 17 Abs. 1, 4 BEEG",
    title: "Elternzeit-Kürzung (nur volle Kalendermonate & wirksame Erklärung vor Vertragsende)",
    summary:
      "Der Arbeitgeber kann den Jahresurlaub (inkl. Zusatzurlaub nach § 208 SGB IX in den betreffenden Monaten) für jeden vollen Kalendermonat der Elternzeit um 1/12 kürzen – jedoch nur durch wirksame (ausdrückliche oder stillschweigende) Erklärung vor Beendigung des Arbeitsverhältnisses und nicht bei Teilzeitarbeit während der Elternzeit.",
    caseLaw: [
      "BAG 17.05.2011 – 9 AZR 197/10",
      "BAG 19.05.2015 – 9 AZR 725/13",
      "BAG 19.03.2019 – 9 AZR 362/18",
      "BAG 19.03.2019 – 9 AZR 495/17",
      "BAG 16.04.2024 – 9 AZR 165/23",
    ],
  },
  {
    id: "B12",
    norm: "§ 7 Abs. 3 BUrlG, § 17 Abs. 2 BEEG, § 24 S. 2 MuSchG",
    title: "Übertragung, Verfall, Mitwirkungsobliegenheit & 15-Monats-Regel bei Langzeitkrankheit",
    summary:
      "Ohne individuelle, rechtzeitige Hinweis- und Aufforderungspflicht des Arbeitgebers verfallen weder der gesetzliche Urlaub noch beginnt die dreijährige Verjährung. Teilurlaub nach § 5 Abs. 1 lit. a BUrlG ist auf Verlangen auf das gesamte Folgejahr zu übertragen (§ 7 Abs. 3 S. 4 BUrlG). Bei Langzeitkrankheit greift der 15-Monats-Verfall (31.03. des übernächsten Jahres) ohne Mitwirkungspflicht bei durchgehender Arbeitsunfähigkeit über das gesamte Urlaubsjahr – bei früher Erkrankung nach Arbeitsbeginn verfallen diejenigen Tage, die selbst bei rechtzeitigem Hinweis vor Krankheitsbeginn nicht mehr hätten genommen werden können (Teilverfall, BAG 9 AZR 107/20).",
    caseLaw: [
      "EuGH C-350/06 (Schultz-Hoff)",
      "EuGH C-684/16 (Max-Planck)",
      "EuGH C-120/21 (LB)",
      "EuGH C-214/10 (KHS)",
      "EuGH C-518/20",
      "BAG 24.03.2009 – 9 AZR 983/07",
      "BAG 09.08.2011 – 9 AZR 425/10",
      "BAG 07.08.2012 – 9 AZR 353/10",
      "BAG 19.02.2019 – 9 AZR 423/16",
      "BAG 19.02.2019 – 9 AZR 541/15",
      "BAG 30.11.2021 – 9 AZR 143/21",
      "BAG 20.12.2022 – 9 AZR 266/20",
      "BAG 20.12.2022 – 9 AZR 245/19",
      "BAG 31.01.2023 – 9 AZR 107/20",
    ],
  },
  {
    id: "B13",
    norm: "§ 7 Abs. 4, § 11 Abs. 1 BUrlG",
    title: "Urlaubsabgeltung bei Beendigung & 13-Wochen-Referenzprinzip",
    summary:
      "Kann Urlaub wegen Beendigung des Arbeitsverhältnisses nicht mehr gewährt werden, wird er auf Basis des bereinigten durchschnittlichen Arbeitsverdienstes der letzten 13 Wochen (ohne Einmalzahlungen und ohne unverschuldete Verdienstkürzungen nach § 11 Abs. 1 S. 3 BUrlG) abgegolten.",
    caseLaw: [
      "EuGH 13.12.2018 – C-385/17 (Hein)",
      "EuGH 18.01.2024 – C-218/22",
      "vgl. BAG 15.12.2009 – 9 AZR 887/08",
      "BAG 20.03.2018 – 9 AZR 486/17",
      "BAG 22.10.2019 – 9 AZR 98/19",
      "BAG 31.01.2023 – 9 AZR 456/20",
      "BAG 16.04.2024 – 9 AZR 165/23",
      "BAG 03.06.2025 – 9 AZR 137/24",
    ],
  },
]);
