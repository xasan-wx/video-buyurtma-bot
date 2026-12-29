import type { MessageEntity } from "grammy/types";

/** Formatlash `entities` orqali: matnni ekranlash kerak emas, uzun xabar ham buzilmasdan bo'linadi. */
export type Rich = { text: string; entities: MessageEntity[] };

export type Block = string | { quote: string } | { bold: string } | false | null | undefined;

/** Sarlavha qalin, keyin qisqa qatorlar; uzun matnlar alohida blockquote da. */
export function rich(title: string, ...blocks: Block[]): Rich {
  let text = title;
  const entities: MessageEntity[] = title ? [{ type: "bold", offset: 0, length: title.length }] : [];
  for (const b of blocks) {
    if (b === false || b === null || b === undefined) continue;
    if (typeof b === "string") {
      text += "\n" + b;
    } else if ("bold" in b) {
      text += "\n";
      entities.push({ type: "bold", offset: text.length, length: b.bold.length });
      text += b.bold;
    } else if (b.quote) {
      text += "\n\n";
      entities.push({ type: b.quote.length > 700 ? "expandable_blockquote" : "blockquote", offset: text.length, length: b.quote.length });
      text += b.quote;
    }
  }
  return { text, entities };
}

/** Bo'lingan matnning [start, start+length) qismiga tegishli formatlar. */
export function sliceEntities(entities: MessageEntity[], start: number, length: number): MessageEntity[] {
  return entities.flatMap((e) => {
    const from = Math.max(e.offset, start);
    const to = Math.min(e.offset + e.length, start + length);
    return to > from ? [{ ...e, offset: from - start, length: to - from } as MessageEntity] : [];
  });
}
