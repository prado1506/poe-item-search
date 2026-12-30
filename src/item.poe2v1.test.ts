import { describe, expect, test } from "bun:test";
import { getSearchQuery } from "./item.js";
import { formatItemText } from "@/utils/itemFormatter";
import type { TradeItem, TradeItemMod } from "@/types/tradeItem";

// Captured from the live PoE2 trade API on 2026-12-30 (game version 1.0.1).
import stats from "../tests/fixtures/stats-1.0.json";
const items = await Bun.file("tests/fixtures/api-items-1.0.json").json() as TradeItem[];

type Filter = { id: string; value?: Record<string, unknown>; disabled?: boolean };
type Group = { type: string; filters: Filter[]; value?: { min: number } };
const statKey = (id: string) => id.split(".").at(-1) as string;
const search = (text: string) => getSearchQuery(text, stats) as { stats: Group[]; filters: Record<string, { filters: Record<string, { min: number }> }> };
const andIds = (text: string) => search(text).stats.filter(({ type }) => type === "and").flatMap(({ filters }) => filters.map(({ id }) => id));

describe("PoE2 1.0 items", () => {
  test.each(items.map(item => [item.name, item] as const))("%s only searches modifiers the item has", (_name, item) => {
    const hashes = new Set([...item.implicitMods ?? [], ...item.explicitMods ?? [], ...item.runeMods ?? []]
      .map((mod: TradeItemMod) => typeof mod === "string" ? "" : statKey(mod.hash ?? "")));
    const query = search(formatItemText(item, { mode: "modern" }));
    for (const group of query.stats) {
      if (group.type === "and") expect(group.filters.map(({ id }) => id).filter(id => !id.startsWith("pseudo.") && !hashes.has(statKey(id)))).toEqual([]);
      if (["count", "weight2"].includes(group.type)) expect(group.filters.some(({ id }) => hashes.has(statKey(id)))).toBe(true);
    }
    const extended = item.extended as Record<string, number>;
    for (const [key, { min }] of Object.entries(query.filters.equipment_filters?.filters ?? {})) {
      if (extended[key] !== undefined) expect(min).toBeLessThanOrEqual(extended[key]);
    }
  });

  test.each([
    ["Body Armours", "+290 to Armour", "explicit.stat_3484657501"],
    ["Rings", "+290 to Armour", "explicit.stat_809229260"],
    ["Quarterstaves", "25% increased Attack Speed", "explicit.stat_210067635"],
    ["Gloves", "25% increased Attack Speed", "explicit.stat_681332047"],
  ])("%s use the right local or global stat for %s", (itemClass, line, id) => {
    expect(andIds(`Item Class: ${itemClass}\nRarity: Rare\n--------\n${line}`)).toEqual([id]);
  });

  test("amulet attributes, skill levels, spell damage and Spirit use the compact groups", async () => {
    const amulet = await Bun.file("tests/fixtures/amulet-attributes.txt").text();
    const weight = { weight: 1 };
    expect(search(amulet).stats).toEqual([
      { type: "and", filters: [
        { id: "explicit.stat_3299347043", value: { min: "24" } },
        { id: "implicit.stat_3917489142", value: { min: "16" } },
        // 21 to all three attributes + 14 to two of them
        { id: "pseudo.pseudo_total_attributes", value: { min: 91 } },
      ] },
      { type: "count", value: { min: 1 }, filters: [
        { id: "explicit.stat_124131830", value: { min: "1" } },
        { id: "explicit.stat_9187492" },
        { id: "explicit.stat_3035140377" },
        { id: "explicit.stat_1202301673" },
      ] },
      { type: "weight2", value: { min: 41 }, filters: [
        { id: "explicit.stat_2974417149", value: { weight: 1, min: 41 }, disabled: false },
        ...["3962278098", "3291658075", "2231156303", "736967255", "2768835289"]
          .map(id => ({ id: `explicit.stat_${id}`, value: weight, disabled: false })),
      ] },
      { type: "weight2", value: { min: "50" }, filters: [
        { id: "explicit.stat_3981240776", value: weight },
        { id: "explicit.stat_2704225257", value: weight },
      ] },
    ] as unknown as Group[]);
  });

  test.each([
    ["+10 to Strength\n+20 to Intelligence", 30],
    ["+10 to Strength and Dexterity (desecrated)\n+5 to Dexterity (fractured)", 25],
    ["+7 to all Attributes (implicit)\n+3 to all Attributes", 30],
  ])("attributes %j total %d", (lines, min) => {
    expect(search(`Item Class: Rings\nRarity: Rare\n--------\n${lines}`).stats)
      .toEqual([{ type: "and", filters: [{ id: "pseudo.pseudo_total_attributes", value: { min } }] }]);
  });

  test("reductions search the increased stat with an upper bound", () => {
    expect(search("Item Class: Body Armours\nRarity: Rare\n--------\n43(45-41)% reduced Poison Duration on you").stats)
      .toEqual([{ type: "and", filters: [{ id: "explicit.stat_3301100256", value: { max: "-43" } }] }]);
  });

  test("single-element damage and Runic Ward become equipment filters", () => {
    const weapon = search("Item Class: Quarterstaves\nRarity: Rare\n--------\nLightning Damage: 3-101\nAttacks per Second: 1.75");
    expect(weapon.filters.equipment_filters.filters.edps).toEqual({ min: 91 });
    const helmet = search("Item Class: Helmets\nRarity: Rare\n--------\nRunic Ward: 66 (augmented)");
    expect(helmet.filters.equipment_filters.filters.ward).toEqual({ min: 66 });
  });
});
