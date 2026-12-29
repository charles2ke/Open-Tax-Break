import { useState } from 'react';
import { useAuth } from '../AuthContext';
import { ApiError } from '../api';
import { AuthField, FormError, SubmitButton } from './AuthForm';
import { OAuthButtons } from './OAuthButtons';
import { useSubmit } from '../useSubmit';

interface Props {
  onSuccess: () => void;
  onSwitchToSignup: () => void;
  onForgotPassword: () => void;
  /** Starts at the two-step code, after Google or GitHub sign-in to an account that uses it. */
  startWithMfa?: boolean;
  /** Shown above the form, e.g. after a password reset. */
  notice?: string;
}

export function LoginPage({
  onSuccess,
  onSwitchToSignup,
  onForgotPassword,
  startWithMfa = false,
  notice,
}: Props) {
  const { login } = useAuth();
  const [needsMfa, setNeedsMfa] = useState(startWithMfa);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(undefined);
    setIsSubmitting(true);
    try {
      if (await login(email, password)) setNeedsMfa(true);
      else onSuccess();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Login failed. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (needsMfa) {
    return <MfaStep onSuccess={onSuccess} onCancel={() => setNeedsMfa(false)} />;
  }

  return (
    <div className="mx-auto max-w-sm px-4 py-16">
      <h1 className="text-2xl font-bold text-slate-900">Log in</h1>
      {notice && (
        <p role="status" className="mt-4 rounded-md bg-emerald-50 p-3 text-sm text-emerald-800">
          {notice}
        </p>
      )}
      <form className="mt-6 space-y-4" onSubmit={handleSubmit}>
        <label className="block">
          <span className="text-sm font-medium text-slate-700">Email</span>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm"
          />
        </label>
        <label className="block">
          <span className="text-sm font-medium text-slate-700">Password</span>
          <input
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm"
          />
        </label>
        <button
          type="button"
          onClick={onForgotPassword}
          className="text-sm font-medium text-indigo-600 hover:underline"
        >
          Forgot your password?
        </button>
        {error && <p role="alert" className="text-sm font-medium text-red-600">{error}</p>}
        <button
          type="submit"
          disabled={isSubmitting}
          className="w-full rounded-md bg-indigo-600 px-6 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500 disabled:opacity-60"
        >
          {isSubmitting ? 'Logging in…' : 'Log in'}
        </button>
      </form>
      <OAuthButtons action="Log in" />
      <p className="mt-4 text-sm text-slate-600">
        Don&apos;t have an account?{' '}
        <button type="button" onClick={onSwitchToSignup} className="font-medium text-indigo-600 hover:underline">
          Sign up
        </button>
      </p>
    </div>
  );
}

function MfaStep({ onSuccess, onCancel }: { onSuccess: () => void; onCancel: () => void }) {
  const { verifyMfa } = useAuth();
  const { error, isSubmitting, submit } = useSubmit();
  const [code, setCode] = useState('');

  return (
    <div className="mx-auto max-w-sm px-4 py-16">
      <h1 className="text-2xl font-bold text-slate-900">Two-step verification</h1>
      <p className="mt-2 text-sm text-slate-600">
        Enter the 6-digit code from your authenticator app, or one of your recovery codes.
      </p>
      <form
        className="mt-6 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit(async () => {
            await verifyMfa(code);
            onSuccess();
          });
        }}
      >
        <AuthField
          label="Code"
          value={code}
          onChange={setCode}
          autoComplete="one-time-code"
          autoFocus
        />
        <FormError message={error} />
        <SubmitButton isSubmitting={isSubmitting}>Verify</SubmitButton>
      </form>
      <button
        type="button"
        onClick={onCancel}
        className="mt-4 text-sm font-medium text-indigo-600 hover:underline"
      >
        ← Back to log in
      </button>
    </div>
  );
}
