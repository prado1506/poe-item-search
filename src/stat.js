const STAT_NUMBER = "[+-]?\\d+(?:\\.\\d+)?";
// Advanced copies include the possible roll after the actual value: 62(55-64).
// Only capture the actual roll; damage-range filters average the captured values.
const STAT_VALUE = `(${STAT_NUMBER})(?:\\(${STAT_NUMBER}-${STAT_NUMBER}\\))?`;

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function addRegexToStat(stat) {
  if (!stat) return null;
  let regexPattern = stat.text
    .replace(/[ \t]*\r?\n/g, "\n")
    .split(/(\[[^\]]+\])/g)
    .map(part => part.startsWith("[")
      ? `(?:${part.slice(1, -1).split("|").map(escapeRegex).join("|")})`
      : escapeRegex(part))
    .join("")
    // The trade API uses singular "Charm Slot" even for rolls above one.
    .replace(/\bCharm Slots?\b/g, "Charm Slots?")
    // Tablet implicits similarly use singular "use" in the API template.
    .replace(/\buses? remaining\b/g, "uses? remaining")
    .replaceAll("#", STAT_VALUE);

  // Item text never carries the API's "(Local)" marker.
  regexPattern = regexPattern.replace(/ \\\(Local\\\)$/, "(?: \\(Local\\))?");

  // Advanced copies annotate fixed modifiers; this is not part of the stat.
  regexPattern += "(?: — Unscalable Value)?";

  // Newer stats data carries the type on the entry; older data only in the text.
  const textTag = stat.text.match(/\((implicit|fractured|desecrated|rune|augment)\)/)?.[1];
  if (textTag) {
    stat.type = textTag === "rune" ? "augment" : textTag;
  }

  // Tagged types must keep their type: identical text can also exist in the
  // API's explicit group, where it describes a different modifier.
  const tag = {
    implicit: "implicit",
    enchant: "enchant",
    fractured: "fractured",
    desecrated: "desecrated",
    augment: "(?:rune|augment)",
  }[stat.type];
  if (tag) {
    // Header-based copies label each line during normalization. Legacy copies
    // can carry a single label at the end of a multiline modifier.
    regexPattern = regexPattern.replace(/\r?\n/g, `(?: \\(${tag}\\))?[ \\t]*\\r?\\n`);
    regexPattern += ` \\(${tag}\\)`;
  } else {
    regexPattern = regexPattern.replace(/\r?\n/g, "[ \\t]*\\r?\\n");
  }

  const source = `^${regexPattern}$`;
  // The API expresses Ritual Tribute costs as increases, even for reductions.
  // Lower costs are better, so both spellings must use a maximum API value.
  const tributeCost = /\bcosts #% increased Tribute$/.test(stat.text);
  // Other increases can also be copied as reductions ("43% reduced ..."), which
  // the API stores as negative values: a stronger reduction is a lower value.
  const reduction = /^#% increased /.test(stat.text) ? "reduced" : /^#% more /.test(stat.text) ? "less" : null;
  return {
    ...stat,
    regex: new RegExp(source, 'gm'),
    ...(reduction && {
      reducedRegex: new RegExp(source.replace(reduction === "reduced" ? "% increased " : "% more ", `% ${reduction} `), 'gm'),
      reducedBound: "max",
    }),
    ...(tributeCost && {
      reducedRegex: new RegExp(source.replace("increased Tribute", "reduced Tribute"), 'gm'),
      valueBound: "max",
    }),
  };
}

export function addRegexToStats(stats) {
  return {
    result: stats.result.map(category => ({
      ...category,
      entries: category.entries.map(addRegexToStat),
    })),
  };
}
