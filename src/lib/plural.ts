/**
 * Picks the word that goes with a count, so a text can say "{n} {item|items}": the first word is for
 * exactly 1, the second for everything else.
 */
export const plural = (text: string, count: number): string =>
  text.replace(/\{([^{}|]*)\|([^{}|]*)\}/g, (_, one: string, other: string) =>
    count === 1 ? one : other,
  );
