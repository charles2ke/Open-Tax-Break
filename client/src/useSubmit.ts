import { useState } from 'react';
import { ApiError } from './api';

/** Tracks the pending and failed state of a form that calls the API. */
export function useSubmit() {
  const [error, setError] = useState<string | undefined>();
  const [isSubmitting, setIsSubmitting] = useState(false);

  const submit = async (action: () => Promise<void>) => {
    setError(undefined);
    setIsSubmitting(true);
    try {
      await action();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return { error, isSubmitting, submit };
}
