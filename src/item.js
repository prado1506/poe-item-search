import { addRegexToStats } from "./stat.js";
import { buildTypeFilters, getCategoryFromItemText } from "./itemClass.js";
import { normalizeItemText } from "./itemNormalizer.js";
import { buildPropertyFilters } from "./itemProperties.js";

export function getSearchQuery(item, stats, { poe2 = true } = {}) {
  const query = {};

  // Normalize 0.5+ in-game item text (roll ranges + modifier headers) to the
  // legacy line format the matcher understands. No-op for legacy/API text.
  item = normalizeItemText(item);

  const regexStats = addRegexToStats(stats);
  const unique = matchUniqueItem(item);

  if (unique) {
    query.term = unique;
  }

  if (!unique) {
    // Normal items have a base name directly after rarity. Magic names include
    // affixes, so those searches keep matching by category and modifiers.
    const normalName = item.match(/^Rarity: Normal[ \t]*\r?\n([^\r\n]+)/m)?.[1].trim();
    if (normalName && !/^-{3,}$/.test(normalName)) {
      // Quality can decorate the copied name; the API requires the base type.
      query.type = normalName.replace(/^(?:Superior|Exceptional) /, "");
    }

    const filters = buildPropertyFilters(item, { poe2 });
    const categoryFilters = buildTypeFilters(item);
    if (categoryFilters) {
      filters.type_filters = { filters: {
        ...categoryFilters.type_filters.filters,
        ...filters.type_filters?.filters,
      } };
    }
    if (Object.keys(filters).length > 0) query.filters = filters;
  }

  // ✅ NOVO: Adicionar equipment filters
  // equipment_filters only exists in the PoE2 trade API.
  const equipmentStats = poe2 ? extractEquipmentStats(item) : null;
  if (equipmentStats) {
    if (!query.filters) query.filters = {};
    query.filters.equipment_filters = {
      filters: equipmentStats,
      disabled: false
    };
  }

  const allMatched = matchStatsOnItem(item, regexStats);
  // Stats whose text belongs to several API ids are searched as "any of these".
  const matched = allMatched.filter((stat) => !stat.alternativeIds);
  const ambiguousStats = allMatched.filter((stat) => stat.alternativeIds);

  // ✨ NOVO: Detectar runas
  const runeStats = matched.filter(stat =>
    stat.text.includes("(rune)")
  );

  const nonRuneStats = matched.filter(stat =>
    !stat.text.includes("(rune)")
  );

  // Resistance stat IDs (explicit) - ✅ DEFINIR PRIMEIRO
  const resistanceIds = {
    fire: "explicit.stat_3372524247",
    cold: "explicit.stat_4220027924",
    lightning: "explicit.stat_1671376347",
    chaos: "explicit.stat_2923486259",
    fireChaos: "explicit.stat_378817135",      // Fire and Chaos
    lightningChaos: "explicit.stat_3465022881", // Lightning and Chaos
    coldChaos: "explicit.stat_3393628375"       // Cold and Chaos
  };
  const resistanceExplicitIds = Object.values(resistanceIds);

  // Increased Spell Damage stat IDs (explicit)
  const spellDamageIds = {
    spell: "explicit.stat_2974417149",
    fire: "explicit.stat_3962278098",
    cold: "explicit.stat_3291658075",
    lightning: "explicit.stat_2231156303",
    chaos: "explicit.stat_736967255",
    spellPhysical: "explicit.stat_2768835289",
  };
  const spellDamageExplicitIds = Object.values(spellDamageIds);

  // Gain as Extra Damage stat IDs (explicit)
  const gainExtraDamageIds = {
    fire: "explicit.stat_3015669065",
    cold: "explicit.stat_2505884597",
    lightning: "explicit.stat_3278136794",
    chaos: "explicit.stat_3398787959",
    physical: "explicit.stat_4019237939",
  };
  const gainExtraDamageExplicitIds = Object.values(gainExtraDamageIds);

  // Attacks Gain as Extra Damage stat IDs (explicit)
  const attacksGainExtraDamageIds = {
    fire: "explicit.stat_1049080093",
    cold: "explicit.stat_1484500028",
    physicalAsChaos: "explicit.stat_261503687",
  };
  const attacksGainExtraDamageExplicitIds = Object.values(attacksGainExtraDamageIds);

  // IDs de elemental/chaos damage to Attacks
  const elementalAttackDamageIds = {
    fire: "explicit.stat_1573130764",
    cold: "explicit.stat_4067062424",
    lightning: "explicit.stat_1754445556",
    chaos: "explicit.stat_674553446",
  };
  const elementalAttackDamageAllIds = Object.values(elementalAttackDamageIds);

  // IDs de physical damage to Attacks
  const physicalAttackDamageIds = {
    explicit: "explicit.stat_3032590688",
    implicit: "implicit.stat_3032590688",
  };
  const physicalAttackDamageAllIds = Object.values(physicalAttackDamageIds);

  // Agora sim, usar nonRuneStats
  const resistanceStats = nonRuneStats.filter(stat =>
    resistanceExplicitIds.includes(normalizeStatIdToExplicit(stat.id)) ||
    normalizeStatIdToExplicit(stat.id) === "explicit.stat_2901986750" // to all Elemental Resistances
  );

  const attributeStats = nonRuneStats.filter(stat => {
    const normalizedId = normalizeStatIdToExplicit(stat.id);
    return normalizedId === "explicit.stat_4080418644" || // Strength
      normalizedId === "explicit.stat_3261801346" || // Dexterity
      normalizedId === "explicit.stat_328541901" || // Intelligence
      normalizedId === "explicit.stat_1535626285" || // Strength and Intelligence
      normalizedId === "explicit.stat_538848803" || // Strength and Dexterity
      normalizedId === "explicit.stat_2300185227"; // Dexterity and Intelligence
  });

  const spellDamageStats = nonRuneStats.filter((stat) =>
    spellDamageExplicitIds.includes(normalizeStatIdToExplicit(stat.id))
  );

  const gainExtraDamageStats = nonRuneStats.filter((stat) =>
    gainExtraDamageExplicitIds.includes(normalizeStatIdToExplicit(stat.id))
  );

  const attacksGainExtraDamageStats = nonRuneStats.filter((stat) =>
    attacksGainExtraDamageExplicitIds.includes(normalizeStatIdToExplicit(stat.id))
  );

  const elementalAttackDamageStats = nonRuneStats
    .map((stat) => {
      const resolvedId = resolveAttackDamageIdFromText(stat);
      if (!resolvedId) return null;
      return { ...stat, resolvedId };
    })
    .filter((s) => s && elementalAttackDamageAllIds.includes(s.resolvedId));

  const physicalAttackDamageStats = nonRuneStats
    .map((stat) => {
      const resolvedId = resolvePhysicalAttackDamageId(stat);
      if (!resolvedId) return null;
      return { ...stat, resolvedId };
    })
    .filter((s) => s && physicalAttackDamageAllIds.includes(s.resolvedId));

  const nonResistanceStats = nonRuneStats.filter(stat =>
    !resistanceExplicitIds.includes(normalizeStatIdToExplicit(stat.id)) &&
    normalizeStatIdToExplicit(stat.id) !== "explicit.stat_4080418644" &&
    normalizeStatIdToExplicit(stat.id) !== "explicit.stat_3261801346" &&
    normalizeStatIdToExplicit(stat.id) !== "explicit.stat_328541901" &&
    !spellDamageExplicitIds.includes(normalizeStatIdToExplicit(stat.id)) &&
    !gainExtraDamageExplicitIds.includes(normalizeStatIdToExplicit(stat.id)) &&
    !attacksGainExtraDamageExplicitIds.includes(normalizeStatIdToExplicit(stat.id))
  );

  const nonResistanceStatsWithoutLife = nonResistanceStats;

  const statsArray = [];

  // Add non-resistance stats as an "and" filter
  if (nonResistanceStatsWithoutLife.length > 0 || runeStats.length > 0) {
    const nonResistanceFilters = nonResistanceStatsWithoutLife.map((stat) => {
      const disabled =
        elementalAttackDamageStats.some(
          (s) => normalizeStatIdToExplicit(s.id) === normalizeStatIdToExplicit(stat.id)
        ) ||
        physicalAttackDamageStats.some(
          (s) => normalizeStatIdToExplicit(s.id) === normalizeStatIdToExplicit(stat.id)
        );

      return {
        id: normalizeStatIdToExplicit(stat.id),
        ...(stat.value && { value: stat.value }),
        ...(disabled ? { disabled: true } : {}),
      };
    });

    // ✨ NOVO: Adicionar runas ao bloco AND
    runeStats.forEach((stat) => {
      nonResistanceFilters.push({
        id: normalizeStatIdToRune(stat.id),
        ...(stat.value && { value: stat.value }),
      });
    });

    // Se resistances estão disabled, adicionar pseudo-stat
    if (resistanceStats.length > 0 && elementalAttackDamageStats.length > 0) {
      let totalResistance = 0;
      resistanceStats.forEach(stat => {
        const value = parseInt(stat.value.min);
        const multiplier = normalizeStatIdToExplicit(stat.id) === "explicit.stat_2901986750" ? 3 : 1;
        const adjustedValue = value * multiplier;
        totalResistance += adjustedValue;
      });

      nonResistanceFilters.push({
        id: "pseudo.pseudo_total_resistance",
        value: { min: totalResistance },
      });
    }

    // Se attributes estão disabled, adicionar pseudo-stat
    if (attributeStats.length > 0 && elementalAttackDamageStats.length > 0) {
      let totalAttributes = 0;
      attributeStats.forEach(stat => {
        totalAttributes += parseInt(stat.value.min);
      });

      nonResistanceFilters.push({
        id: "pseudo.pseudo_total_attributes",
        value: { min: totalAttributes },
      });
    }

    statsArray.push({
      type: "and",
      filters: nonResistanceFilters,
    });
  }

  // Bloco Weighted Sum para elemental/chaos damage to Attacks
  if (elementalAttackDamageStats.length > 0) {
    const elementalAttackDamageFilters = [];
    let totalAttackDamageWeight = 0;

    elementalAttackDamageStats.forEach((stat) => {
      const value = Math.floor(Number(stat.value?.min ?? 0));
      totalAttackDamageWeight += value;

      elementalAttackDamageFilters.push({
        id: normalizeStatIdToExplicit(stat.id),
        value: { weight: 1 },
        disabled: false,
      });
    });

    elementalAttackDamageAllIds.forEach((id) => {
      if (!elementalAttackDamageStats.find((s) => normalizeStatIdToExplicit(s.id) === id)) {
        elementalAttackDamageFilters.push({
          id: normalizeStatIdToExplicit(id),
          value: { weight: 1 },
          disabled: false,
        });
      }
    });

    statsArray.push({
      type: "weight",
      filters: elementalAttackDamageFilters,
      value: { min: totalAttackDamageWeight },
    });
  }

  // Bloco Weighted Sum para physical damage to Attacks
  if (physicalAttackDamageStats.length > 0) {
    const physicalAttackDamageFilters = [];
    let totalPhysicalAttackDamageWeight = 0;

    physicalAttackDamageStats.forEach((stat) => {
      const value = Math.floor(Number(stat.value?.min ?? 0));
      totalPhysicalAttackDamageWeight += value;

      physicalAttackDamageFilters.push({
        id: normalizeStatIdToExplicit(stat.id),
        value: { weight: 1 },
        disabled: false,
      });
    });

    physicalAttackDamageAllIds.forEach((id) => {
      if (!physicalAttackDamageStats.find((s) => normalizeStatIdToExplicit(s.id) === id)) {
        physicalAttackDamageFilters.push({
          id: normalizeStatIdToExplicit(id),
          value: { weight: 1 },
          disabled: false,
        });
      }
    });

    statsArray.push({
      type: "weight",
      filters: physicalAttackDamageFilters,
      value: { min: totalPhysicalAttackDamageWeight },
    });
  }

  // Add resistance stats as a weighted filter if any exist
  if (resistanceStats.length > 0) {
    const resistanceFilters = [];

    // Add found resistances with their values
    let totalWeight = 0;
    resistanceStats.forEach(stat => {
      const value = parseInt(stat.value.min);

      // ✨ NOVO: Detectar múltiplas resistências no mesmo mod
      const resistancesInText = getResistancesFromText(stat.text);
      const resistanceCount = resistancesInText.length > 0 ? resistancesInText.length : 1;

      // Se é "to all Elemental Resistances", multiplicar por 3
      const multiplier = normalizeStatIdToExplicit(stat.id) === "explicit.stat_2901986750" ? 3 : resistanceCount;
      const adjustedValue = value * multiplier;

      totalWeight += adjustedValue;
      resistanceFilters.push({
        id: normalizeStatIdToExplicit(stat.id),
        value: { weight: multiplier, min: value },
        disabled: false,
      });
    });

    Object.values(resistanceIds).forEach(id => {
      if (!resistanceStats.find(stat => normalizeStatIdToExplicit(stat.id) === id)) {
        resistanceFilters.push({
          id,
          value: { weight: 1 },
          disabled: true,
        });
      }
    });

    statsArray.push({
      type: "weight",
      filters: resistanceFilters,
      value: { min: totalWeight },
    });
  }

  // Add attribute stats as a weighted filter if any exist
  if (attributeStats.length > 0) {
    const attributeFilters = [];
    const attributeIds = {
      strength: "explicit.stat_4080418644",
      dexterity: "explicit.stat_3261801346",
      intelligence: "explicit.stat_328541901",
    };

    let totalWeight = 0;
    attributeStats.forEach((stat) => {
      const value = parseInt(stat.value.min);

      // ✅ NOVO: Detectar múltiplos atributos no mesmo mod
      const attributesInText = getAttributesFromText(stat.text);
      const attributeCount = attributesInText.length > 0 ? attributesInText.length : 1;

      const adjustedValue = value * attributeCount;
      totalWeight += adjustedValue;

      attributeFilters.push({
        id: normalizeStatIdToExplicit(stat.id),
        value: { weight: attributeCount, min: value },
        disabled: false,
      });
    });

    Object.values(attributeIds).forEach((id) => {
      if (!attributeStats.find((stat) => stat.id === id)) {
        attributeFilters.push({
          id,
          value: { weight: 1 },
          disabled: true,
        });
      }
    });

    // 👉 aqui está a regra: só “mata” o grupo quando tiver elemental + físico
    const hasBothAttackBlocks =
      elementalAttackDamageStats.length > 0 &&
      physicalAttackDamageStats.length > 0;

    if (!hasBothAttackBlocks) {
      statsArray.push({
        type: "weight",
        filters: hasBothAttackBlocks
          ? attributeFilters.map((f) => ({ ...f, disabled: true }))
          : attributeFilters,
        value: { min: totalWeight },
      });
    }
  }

  // Add spell damage stats as a weighted filter if any exist
  if (spellDamageStats.length > 0) {
    const spellDamageFilters = [];
    let totalWeight = 0;

    spellDamageStats.forEach((stat) => {
      const value = Math.floor(Number(stat.value?.min ?? 0));
      totalWeight += value;
      spellDamageFilters.push({
        id: normalizeStatIdToExplicit(stat.id),
        value: { weight: 1, min: value },
        disabled: false,
      });
    });

    spellDamageExplicitIds.forEach((id) => {
      if (
        !spellDamageStats.find(
          (stat) => normalizeStatIdToExplicit(stat.id) === id
        )
      ) {
        spellDamageFilters.push({
          id,
          value: { weight: 1 },
          disabled: true,
        });
      }
    });

    statsArray.push({
      type: "weight",
      filters: spellDamageFilters,
      value: { min: totalWeight },
    });
  }

  // Add gain as extra damage stats as a weighted filter if any exist
  if (gainExtraDamageStats.length > 0) {
    const gainExtraDamageFilters = [];
    let totalWeight = 0;

    gainExtraDamageStats.forEach((stat) => {
      const value = Math.floor(Number(stat.value?.min ?? 0));
      totalWeight += value;
      gainExtraDamageFilters.push({
        id: normalizeStatIdToExplicit(stat.id),
        value: { weight: 1, min: value },
        disabled: false,
      });
    });

    gainExtraDamageExplicitIds.forEach((id) => {
      if (
        !gainExtraDamageStats.find(
          (stat) => normalizeStatIdToExplicit(stat.id) === id
        )
      ) {
        gainExtraDamageFilters.push({
          id,
          value: { weight: 1 },
          disabled: true,
        });
      }
    });

    statsArray.push({
      type: "weight",
      filters: gainExtraDamageFilters,
      value: { min: totalWeight },
    });
  }

  // Add attacks gain as extra damage stats as a weighted filter if any exist
  if (attacksGainExtraDamageStats.length > 0) {
    const attacksGainExtraDamageFilters = [];
    let totalWeight = 0;

    attacksGainExtraDamageStats.forEach((stat) => {
      const value = Math.floor(Number(stat.value?.min ?? 0));
      totalWeight += value;
      attacksGainExtraDamageFilters.push({
        id: normalizeStatIdToExplicit(stat.id),
        value: { weight: 1, min: value },
        disabled: false,
      });
    });

    attacksGainExtraDamageExplicitIds.forEach((id) => {
      if (
        !attacksGainExtraDamageStats.find(
          (stat) => normalizeStatIdToExplicit(stat.id) === id
        )
      ) {
        attacksGainExtraDamageFilters.push({
          id,
          value: { weight: 1 },
          disabled: true,
        });
      }
    });

    statsArray.push({
      type: "weight",
      filters: attacksGainExtraDamageFilters,
      value: { min: totalWeight },
    });
  }

  ambiguousStats.forEach((stat) => {
    const isRune = stat.type === "augment";
    statsArray.push({
      type: "count",
      filters: [stat.id, ...stat.alternativeIds].map((id) => ({
        id: isRune ? normalizeStatIdToRune(id) : normalizeStatIdToExplicit(id),
        ...(stat.value && { value: stat.value }),
      })),
      value: { min: 1 },
    });
  });

  query.stats = statsArray;
  console.log("[PoE Search] query.stats =", JSON.stringify(statsArray, null, 2));
  console.log("[PoE Search] query =", JSON.stringify(query, null, 2));
  return query;
}

export function matchUniqueItem(item) {
  // Allow both LF and CRLF line endings
  const uniqueRegex = /Rarity: Unique\r?\n([^\r\n]+)/;
  const match = item.match(uniqueRegex);

  return match ? match[1] : undefined;
}

function stripTag(text, type) {
  if (type === "implicit") return text; // mantém implicit

  return text
    .replace(" (fractured)", "")
    .replace(" (desecrated)", "")
    .replace(" (rune)", "");
}

function normalizeStatIdToExplicit(id) {
  if (id.startsWith("fractured.")) {
    return id.replace("fractured.", "explicit.");
  }
  if (id.startsWith("desecrated.")) {
    return id.replace("desecrated.", "explicit.");
  }
  return id;
}

function normalizeStatIdToRune(id) {
  const baseId = id.split(".").pop();
  return `rune.${baseId}`;
}

function resolveAttackDamageIdFromText(stat) {
  const text = stat.text.toLowerCase();

  if (text.includes("damage to attacks")) {
    if (text.includes("fire damage")) {
      return "explicit.stat_1573130764";
    }
    if (text.includes("cold damage")) {
      return "explicit.stat_4067062424";
    }
    if (text.includes("lightning damage")) {
      return "explicit.stat_1754445556";
    }
    if (text.includes("chaos damage")) {
      return "explicit.stat_674553446";
    }
  }

  return null;
}

function resolvePhysicalAttackDamageId(stat) {
  const text = stat.text.toLowerCase();

  if (text.includes("physical damage to attacks")) {
    if (stat.type === "implicit") {
      return "implicit.stat_3032590688";
    }
    return "explicit.stat_3032590688";
  }

  return null;
}

function getResistancesFromText(text) {
  const resistances = [];
  const lowerText = text.toLowerCase();

  if (lowerText.includes("fire")) resistances.push("fire");
  if (lowerText.includes("cold")) resistances.push("cold");
  if (lowerText.includes("lightning")) resistances.push("lightning");
  if (lowerText.includes("chaos")) resistances.push("chaos");

  return resistances;
}

function extractEquipmentStats(item) {
  const equipment = {};

  // Armour
  const armourMatch = item.match(/^Armour: (\d+)/m);
  if (armourMatch) {
    equipment.ar = { min: parseInt(armourMatch[1], 10) };
  }

  // Evasion
  const evasionMatch = item.match(/^Evasion Rating: (\d+)/m);
  if (evasionMatch) {
    equipment.ev = { min: parseInt(evasionMatch[1], 10) };
  }

  // Energy Shield
  const energyShieldMatch = item.match(/^Energy Shield: (\d+)/m);
  if (energyShieldMatch) {
    equipment.es = { min: parseInt(energyShieldMatch[1], 10) };
  }

  // Runic Ward
  const wardMatch = item.match(/^Runic Ward: (\d+)/m);
  if (wardMatch) {
    equipment.ward = { min: parseInt(wardMatch[1], 10) };
  }

  // Attacks per Second (para cálculos)
  const apsMatch = item.match(/^Attacks per Second: ([0-9]+(?:\.[0-9]+)?)/m);
  let aps = 0;
  if (apsMatch) {
    aps = parseFloat(apsMatch[1]);
    equipment.aps = { min: aps };
  }

  // Critical Hit Chance
  const critMatch = item.match(/^Critical Hit Chance: ([0-9.]+)%/m);
  if (critMatch) {
    const crit = parseFloat(critMatch[1]);
    equipment.crit = { min: crit };
  }

  // ============================================
  // Elemental Damage (para EDPS)
  // ============================================
  // A single element is shown on its own line instead of "Elemental Damage".
  const elementalLines = [...item.matchAll(/^(?:Elemental|Fire|Cold|Lightning) Damage: (.+)$/gm)];
  if (elementalLines.length > 0) {
    const elementalLine = elementalLines.map((match) => match[1]).join(",");
    const parts = elementalLine.split(",").map(p => p.trim());

    const nums = [];
    for (const p of parts) {
      const rangeMatch = p.match(/(\d+)\s*-\s*(\d+)/);
      if (!rangeMatch) continue;
      const min = parseInt(rangeMatch[1], 10);
      const max = parseInt(rangeMatch[2], 10);
      nums.push(min, max);
    }

    if (nums.length > 0) {
      const sumEPS = nums.reduce((acc, v) => acc + v, 0) / 2;
      let calcEDPS;
      if (aps > 0) {
        calcEDPS = sumEPS + (sumEPS * (aps - 1));
      } else {
        calcEDPS = sumEPS;
      }
      equipment.edps = { min: Math.floor(calcEDPS) };
    }
  }

  // ============================================
  // Physical Damage (para PDPS)
  // ============================================
  const physicalLineMatch = item.match(/^Physical Damage: (.+)$/m);
  if (physicalLineMatch) {
    const physicalLine = physicalLineMatch[1]; // "104-171 (augmented)" ou "104-171"

    // Remove tags como "(augmented)"
    const cleanPhysicalLine = physicalLine.replace(/ \(.+\)$/, "").trim();

    const rangeMatch = cleanPhysicalLine.match(/(\d+)\s*-\s*(\d+)/);
    if (rangeMatch) {
      const min = parseInt(rangeMatch[1], 10);
      const max = parseInt(rangeMatch[2], 10);

      const sumPPS = (min + max) / 2;
      let calcPDPS;
      if (aps > 0) {
        calcPDPS = sumPPS + (sumPPS * (aps - 1));
      } else {
        calcPDPS = sumPPS;
      }
      equipment.pdps = { min: Math.floor(calcPDPS) };
    }
  }

  return Object.keys(equipment).length > 0 ? equipment : null;
}

function getAttributesFromText(text) {
  const attributes = [];
  const lowerText = text.toLowerCase();

  if (lowerText.includes("strength")) attributes.push("strength");
  if (lowerText.includes("dexterity")) attributes.push("dexterity");
  if (lowerText.includes("intelligence")) attributes.push("intelligence");

  return attributes;
}

export function matchStatsOnItem(item, stats) {
  const normalizedItem = normalizeItemText(item);
  const matched = [];
  for (const category of stats.result) {
    for (const entry of category.entries) {
      if (
        !entry ||
        !["explicit", "implicit", "fractured", "desecrated", "rune", "augment", "enchant"].includes(entry.type)
      ) {
        continue;
      }

      for (const [regex, multiplier] of [[entry.regex, 1], [entry.reducedRegex, -1]]) {
        if (!regex) continue;
        let m;
        while ((m = regex.exec(normalizedItem)) !== null) {
          // This is necessary to avoid infinite loops with zero-width matches
          if (m.index === regex.lastIndex) {
            regex.lastIndex++;
          }

          const capturedValues = [];
          for (let i = 1; i < m.length; i++) {
            if (m[i] !== undefined) {
              capturedValues.push(parseFloat(m[i]));
            }
          }

          // Fixed modifiers are existence filters; option stats require a choice
          // and cannot be inferred from their text alone.
          if (capturedValues.length === 0 && entry.option) {
            continue;
          }

          // Range stats (e.g. Adds X to Y) use the average as a number; single
          // values stay strings. Fixed modifiers have no numeric value.
          let statValue;
          if (capturedValues.length === 2) {
            statValue = multiplier * (capturedValues[0] + capturedValues[1]) / 2;
          } else if (capturedValues.length > 0) {
            statValue = multiplier === 1 ? m[1].replace(/^\+/, "") : String(-capturedValues[0]);
          }

          matched.push({
            ...entry,
            text: stripTag(entry.text, entry.type),
            ...(statValue !== undefined && { value: { [(multiplier === -1 && entry.reducedBound) || (entry.valueBound ?? "min")]: statValue } }),
          });
        }
      }
    }
  }

  return resolveSameTextStats(matched, getCategoryFromItemText(normalizedItem));
}

// Item text never says whether a modifier is local, but the API has separate
// stats for both. Local modifiers only exist on the item kinds listed here.
const LOCAL_STAT_CATEGORIES = [
  [/^#(?:% increased| to(?: maximum)?) (?:Armour|Evasion Rating|Energy Shield) \(Local\)$/, /^armour\.(?!quiver)/],
  [/^#% increased Block chance \(Local\)$/, /^armour\.(?:shield|buckler|towershield|targe|crestshield)$/],
  [/^#(?:% increased Attack Speed| to Accuracy Rating) \(Local\)$/, /^weapon\./],
];
const LOCAL_SUFFIX = " (Local)";

function isLocalStatForCategory(text, category) {
  return LOCAL_STAT_CATEGORIES.some(([stat, kind]) => stat.test(text) && kind.test(category ?? ""));
}

/**
 * Keep one entry per copied line. Different API stats can share the same text;
 * the remaining candidates are kept in `alternativeIds` so none is guessed.
 */
function resolveSameTextStats(matched, category) {
  const byText = new Map();
  for (const entry of matched) {
    const isLocal = entry.text.endsWith(LOCAL_SUFFIX);
    const text = isLocal ? entry.text.slice(0, -LOCAL_SUFFIX.length) : entry.text;
    const key = `${entry.type}|${text}`;
    byText.set(key, [...(byText.get(key) ?? []), { ...entry, isLocal }]);
  }

  return [...byText.values()].map((candidates) => {
    const local = candidates.filter((c) => c.isLocal && isLocalStatForCategory(c.text, category));
    const global = candidates.filter((c) => !c.isLocal);
    const pool = local.length > 0 ? local : global.length > 0 ? global : candidates;
    const { isLocal: _isLocal, ...first } = pool[0];
    const alternativeIds = [...new Set(pool.map((c) => c.id))].filter((id) => id !== first.id);
    return { ...first, ...(alternativeIds.length > 0 && { alternativeIds }) };
  });
}
