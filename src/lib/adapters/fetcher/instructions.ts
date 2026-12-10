// Full recipe instructions are never stored (plan §3.6). Text from pages and video
// descriptions passes through here before it is cached or returned.
// This is a heuristic: it removes instruction sections, numbered steps and
// sentences that read as cooking directions.

const SECTION_START =
  /^\W*(instructions?|directions?|method|preparation|steps?|how to (make|cook|prepare)\b.*|to make( it| this)?)\b[^.!?]{0,40}$/i;
const SECTION_END = /^\W*(ingredients?|notes?|nutrition|equipment|you(['’]ll)? need|shopping list)\b/i;

const VERBS =
  "preheat|heat|add|stir|whisk|mix|combine|bake|roast|simmer|boil|bring|cook|saute|sauté|fry|sear|pour|drain|place|transfer|remove|serve|season|toss|fold|knead|spread|sprinkle|drizzle|cover|reduce|let|cut|chop|slice|dice|mince|grate|melt|marinate|grill|broil|steam|chill|refrigerate|arrange|layer|top|garnish|blend|process|puree|beat|line|grease|brush|flip|turn|set|return|divide|shape|roll|wrap|soak|rinse|pat|rub|coat|dip|microwave|warm|cool|adjust|taste";
const LEAD = "(?:(?:step\\s*\\d+|\\d{1,2}[.)]|[-•*▢])\\s*[:.)-]?\\s*)*(?:(?:then|next|now|first|finally|meanwhile|after that|once [^,]*,|when [^,]*,|while [^,]*,|in a [^,]*,|in the [^,]*,)[,\\s]+)*";
const DIRECTION = new RegExp(`^${LEAD}(?:${VERBS})\\b`, "i");
const METADATA = /^\W*(prep|cook|cooking|total|bake|chill|rest)(ing)?\s*time\b/i;
const NUMBERED_STEP = /^\W*step\s*\d+/i;
const TIMED_VERB = new RegExp(
  `\\b(?:${VERBS})\\b[^.]*(?:\\bfor (?:about |another )?\\d+[^.]*\\b(?:seconds?|minutes?|mins?|hours?)\\b|\\d+\\s*(?:°|degrees\\b))`,
  "i",
);

export const isInstructionHeading = (line: string) => SECTION_START.test(line.trim());
export const isSectionEnd = (line: string) => SECTION_END.test(line.trim());

const isDirection = (sentence: string) =>
  !METADATA.test(sentence) && (NUMBERED_STEP.test(sentence) || DIRECTION.test(sentence) || TIMED_VERB.test(sentence));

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
    .filter((sentence) => sentence && (isInstructionHeading(sentence) || isDirection(sentence))).length;

/** Removes cooking directions from free text, keeping ingredient lines and other details. */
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
