import { useCallback, useEffect, useRef, useState } from 'react';

export type StatementReadPendingChange = (
  token: symbol,
  pending: boolean,
) => (() => boolean) | void;

/** Tracks a statement read and gives every overlapping uploader a distinct pending token. */
export function useStatementRead(onPendingChange: StatementReadPendingChange = () => {}) {
  const [isReading, setIsReading] = useState(false);
  const activeRef = useRef(false);
  const activeTokenRef = useRef<symbol | null>(null);
  const mountedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const beginRead = useCallback(() => {
    if (activeRef.current) return undefined;
    activeRef.current = true;
    setIsReading(true);
    const token = Symbol('statement-read');
    activeTokenRef.current = token;
    const isLatest = onPendingChange(token, true);
    return () =>
      activeRef.current &&
      activeTokenRef.current === token &&
      (typeof isLatest === 'function' ? isLatest() : true);
  }, [onPendingChange]);

  const finishRead = useCallback(() => {
    const token = activeTokenRef.current;
    if (!token) return;
    activeRef.current = false;
    activeTokenRef.current = null;
    onPendingChange(token, false);
    if (mountedRef.current) setIsReading(false);
  }, [onPendingChange]);

  return {
    isReading,
    beginRead,
    finishRead,
    isMounted: () => mountedRef.current,
  };
}
