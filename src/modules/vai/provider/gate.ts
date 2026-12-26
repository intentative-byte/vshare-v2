import type { ModelReply, Passage } from "../model-provider";

/**
 * The evidence gate.
 *
 * Whatever a model says is discarded unless every one of these holds. There is
 * no partial pass and no repair: a refusal means the reviewed text is used.
 *
 * It proves that quotations are real and that numbers were in the sources. It
 * cannot prove the wording is a fair reading of them, which is why a person
 * who did not ask for the draft still has to approve it.
 */
const plain = (text: string) =>
  text.normalize("NFKC").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim().toLowerCase();

const words: Record<string, string> = {
  two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10",
  eleven: "11", twelve: "12", twenty: "20", thirty: "30", forty: "40", fifty: "50", hundred: "100", thousand: "1000", million: "1000000",
};

/** Every figure in a text, written the same way however it was typed. */
export function numbersIn(text: string): Set<string> {
  const found = new Set<string>();
  const joined = plain(text).replace(/(\d)\s?,\s?(?=\d{3}\b)/g, "$1");
  for (const [figure] of joined.matchAll(/\d+(?:\.\d+)?/g)) found.add(String(Number(figure)));
  for (const [word] of joined.matchAll(/[a-z]+/g)) if (words[word]) found.add(words[word]);
  return found;
}

export function checkReply(reply: ModelReply, grounding: Passage[], maxWords: number): string[] {
  const reasons: string[] = [];
  const byId = new Map(grounding.map((passage) => [passage.id, plain(passage.text)]));
  const text = reply.text.trim();

  if (text.length < 40) reasons.push("too_short");
  if (text.split(/\s+/).length > maxWords) reasons.push("too_long");
  if (reply.evidence.length === 0) reasons.push("no_evidence");
  for (const { passageId, quote } of reply.evidence) {
    const source = byId.get(passageId);
    if (source === undefined) reasons.push("unknown_source");
    else if (plain(quote).length < 12 || !source.includes(plain(quote))) reasons.push("quote_not_in_source");
  }
  const known = numbersIn(grounding.map((passage) => passage.text).join(" "));
  if ([...numbersIn(text)].some((figure) => !known.has(figure))) reasons.push("number_not_in_source");
  if (/https?:|www\.|<[a-z/!]|\]\(/i.test(text)) reasons.push("link_or_markup");
  return [...new Set(reasons)];
}
