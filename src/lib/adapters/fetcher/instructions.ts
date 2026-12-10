// Spotting cooking directions in short values and in text written by the AI or the user.
// This is a list of known wording, so it is only a second line of defence. Free text from
// pages and video descriptions goes through ingredient-text.ts instead, which keeps what
// looks like an ingredient and drops everything else (plan §3.6).

// "Cooking Instructions", "The Method": a short heading that names the steps.
const NAMES_STEPS = /^(?!\W*(?:\d|ingredient)).*\b(?:instructions?|directions?|method|steps)\b/i;
const SECTION_START =
  /^\W*(instructions?|directions?|method|preparation|steps?|how to (make|cook|prepare)\b.*|to make( it| this)?)\b[^.!?]{0,40}$/i;
const SECTION_END = /^\W*(ingredients?|notes?|nutrition|equipment|you(['’]ll)? need|shopping list)\b/i;
const MAX_HEADING = 40;

const VERBS =
  "preheat|heat|add|stir|whisk|mix|combine|bake|roast|simmer|boil|bring|cook|saute|sauté|fry|sear|pour|drain|place|transfer|remove|serve|season|toss|fold|knead|spread|sprinkle|drizzle|cover|reduce|let|cut|chop|slice|dice|mince|grate|melt|marinate|grill|broil|steam|chill|refrigerate|arrange|layer|top|garnish|blend|process|puree|beat|line|grease|brush|flip|turn|set|return|divide|shape|roll|wrap|soak|rinse|pat|rub|coat|dip|microwave|warm|cool|adjust|taste|peel|put|squeeze|crack|mash|toast|strain|whip|pulse|scatter|rest|sift|make|use|lay|scoop|ladle|zest|juice|trim|halve|shred|crumble|tear|break|separate|store|freeze|thaw|assemble|fill|stuff|pop|enjoy";
// "Juice of a lemon" and "top-quality tuna" are not directions.
const VERB = `(?:${VERBS})\\b(?![-'’]|\\s+of\\b)`;
const LEAD = "(?:(?:step\\s*\\d+|\\d{1,2}[.)]|[-•*▢])\\s*[:.)-]?\\s*)*(?:(?:then|next|now|first|finally|meanwhile|after that|once [^,]*,|when [^,]*,|while [^,]*,|in a [^,]*,|in the [^,]*,)[,\\s]+)*";
const DIRECTION = new RegExp(`^${LEAD}${VERB}`, "i");
const METADATA = /^\W*(prep|cook|cooking|total|bake|chill|rest)(ing)?\s*time\b/i;
const NUMBERED_STEP = /^\W*step\s*\d+/i;
const TIMED_VERB = new RegExp(
  `\\b(?:${VERBS})\\b[^.]*(?:\\bfor (?:about |another )?\\d+[^.]*\\b(?:seconds?|minutes?|mins?|hours?)\\b|\\d+\\s*(?:°|degrees\\b))`,
  "i",
);
const CUE = /\b(?:the|it|them|until|into|over|together|minutes?|mins?|degrees)\b|°/i;
// These also start everyday notes ("Make again soon."), so they need a cooking cue too.
const CASUAL = /^\W*(?:make|use|enjoy|store|freeze|rest|put|break|pop)\b/i;

export const isInstructionHeading = (line: string) => {
  const text = line.trim();
  return SECTION_START.test(text) || (text.length <= MAX_HEADING && NAMES_STEPS.test(text) && !/[.!?]$/.test(text));
};
export const isSectionEnd = (line: string) => SECTION_END.test(line.trim());
export const startsWithDirection = (line: string) => DIRECTION.test(line.trim());

const isDirection = (sentence: string) =>
  !METADATA.test(sentence) &&
  (NUMBERED_STEP.test(sentence) ||
    TIMED_VERB.test(sentence) ||
    (DIRECTION.test(sentence) && (!CASUAL.test(sentence) || CUE.test(sentence))));

// Split after sentence punctuation, but not after a bare list number like "1.".
const sentencesOf = (line: string) => line.split(/(?<=[^\d\s][.!?])\s+/);

/**
 * A step written where a short value belongs, such as an ingredient name or a tag.
 * "Roast beef" is a food; "Roast the beef." is a step.
 */
export const isStepLike = (line: string) => {
  const text = line.trim();
  return (
    NUMBERED_STEP.test(text) ||
    TIMED_VERB.test(text) ||
    (DIRECTION.test(text) && /\b(?:the|until|into|over|together|minutes?|mins?|degrees)\b|°|[.!]$/i.test(text))
  );
};

/** How many sentences or headings of free text read as cooking directions. */
export const countDirections = (text: string): number =>
  text
    .split(/\r?\n/)
    .flatMap(sentencesOf)
    .map((sentence) => sentence.trim())
    // Only a leading "Method" or "Steps" counts here: "Love this method" is a note.
    .filter((sentence) => sentence && (SECTION_START.test(sentence) || isDirection(sentence))).length;

/** Removes cooking directions from a summary written by the AI. */
export function stripInstructions(text: string): string {
  const kept: string[] = [];
  let skipping = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+/g, " ").trim();
    if (!line) continue;
    if (isInstructionHeading(line)) {
      skipping = true;
      continue;
    }
    if (skipping) {
      if (!isSectionEnd(line)) continue;
      skipping = false;
    }
    const clean = sentencesOf(line).filter((sentence) => !isDirection(sentence.trim())).join(" ");
    if (clean) kept.push(clean);
  }
  return kept.join("\n");
}
