import { useState } from 'react';
import qrcode from 'qrcode-generator';
import { disableMfa, enableMfa, setupMfa } from '../api';
import { useAuth } from '../AuthContext';
import { useSubmit } from '../useSubmit';
import { AuthField, FormError, SubmitButton } from './AuthForm';

function qrCodeUrl(text: string): string {
  const code = qrcode(0, 'M');
  code.addData(text);
  code.make();
  return code.createDataURL(5, 20);
}

export function AccountPage({ onBack }: { onBack: () => void }) {
  const { user } = useAuth();
  if (!user) return null;
  return (
    <div className="mx-auto max-w-lg px-4 py-10">
      <button
        type="button"
        onClick={onBack}
        className="mb-6 text-sm font-medium text-indigo-600 hover:underline"
      >
        ← Back
      </button>
      <h1 className="text-2xl font-bold text-slate-900">Account security</h1>
      <p className="mt-2 text-sm text-slate-600">
        {user.email} ({user.emailVerified ? 'confirmed' : 'not confirmed yet'})
      </p>
      <TwoStepSection enabled={user.mfaEnabled} />
    </div>
  );
}

function TwoStepSection({ enabled }: { enabled: boolean }) {
  const { updateUser } = useAuth();
  const { error, isSubmitting, submit } = useSubmit();
  const [setup, setSetup] = useState<
    { secret: string; otpauthUri: string; challenge: string } | undefined
  >();
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | undefined>();
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');

  const confirm = () =>
    submit(async () => {
      if (enabled) {
        updateUser(await disableMfa(code));
      } else {
        const result = await enableMfa(code, password, setup!.challenge);
        setRecoveryCodes(result.recoveryCodes);
        setSetup(undefined);
        updateUser(result.user);
      }
      setCode('');
      setPassword('');
    });

  return (
    <section className="mt-6 rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-base font-semibold text-slate-900">
        Two-step verification: {enabled ? 'on' : 'off'}
      </h2>
      <p className="mt-1 text-sm text-slate-600">
        Asks for a code from an authenticator app each time you log in, including with Google or
        GitHub.
      </p>
      {!enabled && (
        <p className="mt-1 text-sm text-slate-600">
          Confirm your password at both steps. If you only use Google or GitHub, set a password
          using the password reset link first. This requires email delivery to be configured.
        </p>
      )}

      {recoveryCodes && (
        <div className="mt-4 rounded-md border border-amber-300 bg-amber-50 p-4">
          <p className="text-sm font-semibold text-amber-900">
            Save these recovery codes now. They will not be shown again.
          </p>
          <p className="mt-1 text-xs text-amber-900">
            Each one logs you in once if you lose your authenticator app.
          </p>
          <ul className="mt-3 grid grid-cols-2 gap-1 font-mono text-sm text-slate-900">
            {recoveryCodes.map((recoveryCode) => (
              <li key={recoveryCode}>{recoveryCode}</li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => setRecoveryCodes(undefined)}
            className="mt-3 text-sm font-medium text-indigo-700 hover:underline"
          >
            I have saved them
          </button>
        </div>
      )}

      {!enabled && !setup && (
        <form
          className="mt-4 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submit(async () => {
              const result = await setupMfa(password);
              setPassword('');
              setSetup(result);
            });
          }}
        >
          <AuthField
            label="Password"
            type="password"
            value={password}
            onChange={setPassword}
            autoComplete="current-password"
          />
          <FormError message={error} />
          <SubmitButton isSubmitting={isSubmitting}>Set up two-step verification</SubmitButton>
        </form>
      )}

      {(enabled ? !recoveryCodes : setup) && (
        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void confirm();
          }}
        >
          {setup && (
            <>
              <p className="text-sm text-slate-700">
                Scan this code with your authenticator app, then enter the 6 digits it shows.
              </p>
              <img
                src={qrCodeUrl(setup.otpauthUri)}
                alt="QR code for your authenticator app. The same key is written below."
                className="mx-auto"
              />
              <p className="text-xs text-slate-600">
                Cannot scan it? Enter this key instead:{' '}
                <code className="break-all font-mono text-slate-900">{setup.secret}</code>
              </p>
            </>
          )}
          <AuthField
            label={enabled ? 'Authenticator or recovery code' : '6-digit code'}
            value={code}
            onChange={setCode}
            autoComplete="one-time-code"
          />
          {!enabled && (
            <AuthField
              label="Confirm password again"
              type="password"
              value={password}
              onChange={setPassword}
              autoComplete="current-password"
            />
          )}
          <FormError message={error} />
          <SubmitButton isSubmitting={isSubmitting}>
            {enabled ? 'Turn off two-step verification' : 'Turn on two-step verification'}
          </SubmitButton>
          {!enabled && (
            <button
              type="button"
              onClick={() => {
                setSetup(undefined);
                setCode('');
                setPassword('');
              }}
              className="text-sm font-medium text-indigo-700 hover:underline"
            >
              Start setup again
            </button>
          )}
        </form>
      )}
    </section>
  );
}
