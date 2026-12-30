/** Compare JSON calculation results without depending on object key order. */
export function calculationResultsMatch(displayed: unknown, saved: unknown): boolean {
  const normalize = (value: unknown) =>
    JSON.stringify(value, (_key, item: unknown) => {
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        return Object.fromEntries(
          Object.entries(item).sort(([first], [second]) => first.localeCompare(second)),
        );
      }
      return item;
    });
  return normalize(displayed) === normalize(saved);
}
