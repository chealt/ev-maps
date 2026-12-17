import { describe, expect, test } from "bun:test";
import { csvRows } from "../csv.js";
import { countIrveStatuses } from "../live-status.js";
import { partOf } from "../partitions.js";
import { RETRY_DELAY_MS, downloadCsv, tariffPrice, tariffSchedule, toChargers } from "./irve.js";

const header =
  "id_station_itinerance,nom_station,adresse_station,coordonneesXY,consolidated_latitude,consolidated_longitude,nom_enseigne,nom_operateur,condition_acces,gratuit,tarification,id_pdc_itinerance,puissance_nominale,prise_type_ef,prise_type_2,prise_type_combo_ccs,prise_type_chademo,prise_type_autre,cable_t2_attache";
const rowsOf = (text) =>
  csvRows(
    new ReadableStream({
      start(controller) {
        controller.enqueue(text);
        controller.close();
      },
    })
  );

const csv = [
  header,
  // A fast station: two DC points, one with Type 2 too.
  'FRS1,Aire de Nemours,"A6, 77140 Nemours","[2.70, 48.27]",48.27,2.70,IONITY,Ionity GmbH,Accès libre,false,0.59 €/kWh,FRP1,350,false,false,true,false,false,false',
  'FRS1,Aire de Nemours,"A6, 77140 Nemours","[2.70, 48.27]",48.27,2.70,IONITY,Ionity GmbH,Accès libre,false,0.59 €/kWh,FRP2,350,false,true,true,false,false,false',
  // A free, reserved AC station, power in watts, located only by coordonneesXY.
  'FRS2,Mairie,"1 rue X, Paris","[2.35, 48.85]",,,,Ville de Paris,Accès réservé,true,,FRP3,22000,true,true,false,false,false,true',
].join("\n");

describe("downloadCsv", () => {
  const readAll = async (rows) => {
    const all = [];
    for await (const row of rows) {
      all.push(row);
    }
    return all;
  };

  test("asks again when the proxy is briefly unavailable", async () => {
    const answers = [new Response("", { status: 503 }), new Response("a,b\n1,2")];
    const asked = [];
    const slept = [];
    const rows = await downloadCsv("https://example.fr/data", {
      fetchImpl: async (url) => {
        asked.push(url);
        return answers.shift();
      },
      sleep: async (ms) => {
        slept.push(ms);
      },
    });

    expect(await readAll(rows)).toEqual([{ a: "1", b: "2" }]);
    expect(asked).toEqual(["https://example.fr/data", "https://example.fr/data"]);
    expect(slept).toEqual([RETRY_DELAY_MS]);
  });

  test("reports the status when the proxy stays unavailable", async () => {
    await expect(
      downloadCsv("https://example.fr/data", {
        fetchImpl: async () => new Response("", { status: 503 }),
        sleep: async () => {},
      })
    ).rejects.toThrow("IRVE https://example.fr/data: 503");
  });
});

describe("toChargers", () => {
  test("groups charging points into one charger per station", async () => {
    const { chargers, pointStations } = await toChargers(rowsOf(csv));

    expect(chargers.map((charger) => charger.sourceId)).toEqual(["FRS1", "FRS2"]);
    expect(pointStations).toEqual({ FRP1: "FRS1", FRP2: "FRS1", FRP3: "FRS2" });
  });

  test("describes the station", async () => {
    const [ionity, mairie] = (await toChargers(rowsOf(csv))).chargers;

    expect(ionity).toMatchObject({
      source: "irve",
      country: "FR",
      name: "Aire de Nemours",
      address: "A6, 77140 Nemours",
      lat: 48.27,
      lng: 2.7,
      operator: "IONITY",
      usageType: "Accès libre",
      usageCost: "0.59 €/kWh",
      numberOfPoints: 2,
      maxPowerKw: 350,
    });
    expect(mairie).toMatchObject({
      lat: 48.85,
      lng: 2.35,
      operator: "Ville de Paris",
      usageType: "Accès réservé",
      usageCost: "Free",
      maxPowerKw: 22,
    });
  });

  test("gives a point's power to its DC connectors, not to AC ones next to them", async () => {
    const [ionity, mairie] = (await toChargers(rowsOf(csv))).chargers;

    expect(ionity.connectors).toEqual([
      { type: "ccs2", powerKw: 350, quantity: 2 },
      { type: "type2-socket", powerKw: null, quantity: 1 },
    ]);
    expect(mairie.connectors).toEqual([
      { type: "type2-tethered", powerKw: 22, quantity: 1 },
      { type: "schuko", powerKw: 22, quantity: 1 },
    ]);
  });

  test("takes only the stations of the given pass", async () => {
    const pass = partOf("FRS1") % 4;
    const { chargers } = await toChargers(rowsOf(csv), { pass });

    expect(chargers.some((charger) => charger.sourceId === "FRS1")).toBe(true);
    expect(chargers.every((charger) => partOf(charger.sourceId) % 4 === pass)).toBe(true);
  });
});

describe("tariffPrice", () => {
  test("reads the cheapest per-kWh price in euros", () => {
    expect(tariffPrice("0.59 €/kWh")).toBe(0.59);
    expect(tariffPrice("0,35€ TTC / kWh")).toBe(0.35);
    expect(
      tariffPrice(
        "entre 08:00 et 20:00 : 0.40916667€ par kwh de charge, 3.75€ par heure d'occupation hors charge, entre 20:00 et 08:00 : 0.30916667€ par kwh de charge"
      )
    ).toBe(0.3092);
    expect(tariffPrice("Inconnu")).toBeNull();
    expect(tariffPrice("6€ par heure")).toBeNull();
    expect(tariffPrice(null)).toBeNull();
  });

  test("reads cents, a missing slash, a bare number and JSON", () => {
    expect(tariffPrice("59 cts/kWh")).toBe(0.59);
    expect(tariffPrice("0,35cts/KWh")).toBe(0.35);
    expect(tariffPrice("0,42€KWHHT")).toBe(0.42);
    expect(tariffPrice("0,55€KWH HT")).toBe(0.55);
    expect(tariffPrice("0.40 e/kwh + 0.06 e/min")).toBe(0.4);
    expect(tariffPrice("0,22")).toBe(0.22);
    expect(tariffPrice("0.39 €")).toBe(0.39);
    expect(
      tariffPrice('{"fixedPrice":0,"energyPrice":0.39,"matrixOSF":[{"duration":0,"price":0.2}]}')
    ).toBe(0.39);
  });

  test("ignores what isn't a per-kWh price", () => {
    expect(tariffPrice("Charge normale : 0,025€ / min")).toBeNull();
    expect(tariffPrice("Jusqu'à 50 kWh")).toBeNull();
    expect(tariffPrice("22 kWh")).toBeNull();
    expect(tariffPrice("5 €/kWh")).toBeNull();
    expect(tariffPrice("0")).toBeNull();
    expect(tariffPrice("https://example.fr/tarifs")).toBeNull();
  });

  test("gives each paying station its price", async () => {
    const { prices } = await toChargers(rowsOf(csv));

    expect(prices).toEqual({ "irve:FRS1": 0.59 });
  });
});

describe("tariffSchedule", () => {
  test("reads the per-kWh price of each hour of the day", () => {
    const text =
      "par défaut : 0.5€ par kwh de charge, entre 08:00 et 20:00 : 0.4€ par kwh de charge, 3.75€ par heure d'occupation hors charge, entre 22:30 et 06:00 : 0.2€ par kwh de charge";
    expect(tariffSchedule(text)).toEqual(
      Array.from({ length: 24 }, (_, hour) => {
        if (hour < 6 || hour === 23) {
          return 0.2;
        }
        return hour >= 8 && hour < 20 ? 0.4 : 0.5;
      })
    );
  });

  test("is null without different prices for every hour", () => {
    expect(tariffSchedule("par défaut : 0.4667€ par kwh de charge")).toBeNull();
    expect(tariffSchedule("entre 08:00 et 20:00 : 0.3€ par kwh de charge")).toBeNull();
    expect(
      tariffSchedule(
        "entre 08:00 et 20:00 : 0.3€ par kwh de charge, entre 20:00 et 08:00 : 0.3€ par kwh de charge"
      )
    ).toBeNull();
    expect(tariffSchedule("0.59 €/kWh")).toBeNull();
  });
});

describe("countIrveStatuses", () => {
  test("counts free, occupied and out-of-service points per station", async () => {
    const dynamic = [
      "id_pdc_itinerance,etat_pdc,occupation_pdc,horodatage",
      "FRP1,en_service,libre,2026-11-21 14:00:00+00:00",
      "FRP2,en_service,occupe,2026-11-21 14:00:00+00:00",
      "FRP3,hors_service,inconnu,2026-11-21 14:00:00+00:00",
      "FRP9,en_service,libre,2026-11-21 14:00:00+00:00",
    ].join("\n");

    const statuses = await countIrveStatuses(rowsOf(dynamic), {
      FRP1: "FRS1",
      FRP2: "FRS1",
      FRP3: "FRS2",
      FRP4: "FRS2",
      FRP5: "FRS3",
    });

    // [available, occupied, out of service, total]; FRS3 has no status.
    expect(statuses).toEqual({ "irve:FRS1": [1, 1, 0, 2], "irve:FRS2": [0, 0, 1, 2] });
  });
});
