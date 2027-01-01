export function updatePendingStatementReads(
  current: ReadonlySet<symbol>,
  token: symbol,
  pending: boolean,
): ReadonlySet<symbol> {
  const next = new Set(current);
  if (pending) next.add(token);
  else next.delete(token);
  return next;
}

export function updateLatestStatementRead(
  latest: Map<string, symbol>,
  scope: string,
  token: symbol,
  pending: boolean,
): () => boolean {
  if (pending) latest.set(scope, token);
  else if (latest.get(scope) === token) latest.delete(scope);
  return () => latest.get(scope) === token;
}
