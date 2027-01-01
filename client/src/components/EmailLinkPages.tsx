import { useState } from 'react';
import { ApiError, forgotPassword, resetPassword, verifyEmail } from '../api';
import { useAuth } from '../AuthContext';
import { useSubmit } from '../useSubmit';
import { AuthField, FormError, SubmitButton } from './AuthForm';

const LINK_CLASS = 'mt-4 text-sm font-medium text-indigo-600 hover:underline';

export function ForgotPasswordPage({ onBack }: { onBack: () => void }) {
  const { error, isSubmitting, submit } = useSubmit();
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState<string | undefined>();

  return (
    <div className="mx-auto max-w-sm px-4 py-16">
      <h1 className="text-2xl font-bold text-slate-900">Reset your password</h1>
      {message ? (
        <p role="status" className="mt-4 rounded-md bg-emerald-50 p-3 text-sm text-emerald-800">
          {message}
        </p>
      ) : (
        <form
          className="mt-6 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit(async () => setMessage(await forgotPassword(email)));
          }}
        >
          <AuthField
            label="Email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={setEmail}
            hint="We will email you a link to choose a new password."
          />
          <FormError message={error} />
          <SubmitButton isSubmitting={isSubmitting}>Send reset link</SubmitButton>
        </form>
      )}
      <button type="button" onClick={onBack} className={LINK_CLASS}>
        ← Back to log in
      </button>
    </div>
  );
}

interface ResetProps {
  token: string;
  onDone: (message: string) => void;
  onRequestNew: () => void;
}

export function ResetPasswordPage({ token, onDone, onRequestNew }: ResetProps) {
  const { refreshUser } = useAuth();
  const { error, isSubmitting, submit } = useSubmit();
  const [password, setPassword] = useState('');

  return (
    <div className="mx-auto max-w-sm px-4 py-16">
      <h1 className="text-2xl font-bold text-slate-900">Choose a new password</h1>
      <form
        className="mt-6 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit(async () => {
            const message = await resetPassword(token, password);
            // The reset ends every session, including one open in this browser.
            await refreshUser();
            onDone(message);
          });
        }}
      >
        <AuthField
          label="New password"
          type="password"
          autoComplete="new-password"
          minLength={8}
          value={password}
          onChange={setPassword}
          hint="At least 8 characters. You will be signed out on every device."
        />
        <FormError message={error} />
        <SubmitButton isSubmitting={isSubmitting}>Save new password</SubmitButton>
      </form>
      {error && (
        <button type="button" onClick={onRequestNew} className={LINK_CLASS}>
          Request a new link
        </button>
      )}
    </div>
  );
}

/** Asks for a click so that a mail scanner opening the link does not use it up. */
export function VerifyEmailPage({ token, onDone }: { token: string; onDone: () => void }) {
  const { refreshUser } = useAuth();
  const { error, isSubmitting, submit } = useSubmit();
  const [message, setMessage] = useState<string | undefined>();
  const [passwordRequired, setPasswordRequired] = useState(false);
  const [password, setPassword] = useState('');

  return (
    <div className="mx-auto max-w-sm px-4 py-16">
      <h1 className="text-2xl font-bold text-slate-900">Confirm your email address</h1>
      {message ? (
        <>
          <p role="status" className="mt-4 rounded-md bg-emerald-50 p-3 text-sm text-emerald-800">
            {message}
          </p>
          <button type="button" onClick={onDone} className={LINK_CLASS}>
            Continue →
          </button>
        </>
      ) : (
        <form
          className="mt-6 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit(async () => {
              try {
                const result = await verifyEmail(token, passwordRequired ? password : undefined);
                await refreshUser();
                setMessage(result);
              } catch (err) {
                if (err instanceof ApiError && err.code === 'PASSWORD_REQUIRED') {
                  setPasswordRequired(true);
                  return;
                }
                throw err;
              }
            });
          }}
        >
          {passwordRequired && (
            <AuthField
              label="New password"
              type="password"
              autoComplete="new-password"
              minLength={8}
              value={password}
              onChange={setPassword}
              hint="Choose a new password to secure the account. Existing sessions and any unverified two-step setup will be removed."
            />
          )}
          <FormError message={error} />
          <SubmitButton isSubmitting={isSubmitting}>
            {passwordRequired ? 'Confirm and secure account' : 'Confirm my email'}
          </SubmitButton>
        </form>
      )}
    </div>
  );
}
