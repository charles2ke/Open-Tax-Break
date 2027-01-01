import { useEffect, useState } from 'react';
import type {
  AssessmentYearConfig,
  ComparisonCurrency,
  InternationalTaxCalculationInput,
  InternationalTaxResult,
  ReconciliationSources,
  RegimeComparisonResult,
  TaxCalculationInput,
  TaxCountry,
  UsState,
} from '@tax-break/tax-engine';
import { calculateTax, resendVerification, ApiError } from './api';
import { AuthProvider, useAuth } from './AuthContext';
import { LandingPage } from './components/LandingPage';
import { CountryComparisonPage } from './components/CountryComparisonPage';
import { TaxForm } from './components/TaxForm';
import { ResultsView } from './components/ResultsView';
import { LoginPage } from './components/LoginPage';
import { SignupPage } from './components/SignupPage';
import { SavedReturnsPage } from './components/SavedReturnsPage';
import { AdminConfigPage } from './components/AdminConfigPage';
import { AccountPage } from './components/AccountPage';
import { ForgotPasswordPage, ResetPasswordPage, VerifyEmailPage } from './components/EmailLinkPages';

type View =
  | 'landing'
  | 'compare'
  | 'form'
  | 'results'
  | 'login'
  | 'signup'
  | 'forgot-password'
  | 'reset-password'
  | 'verify-email'
  | 'account'
  | 'saved-returns'
  | 'admin';

interface HashLink {
  view: View;
  token?: string;
}

/** Reads the links used in account emails and the return from Google or GitHub sign-in. */
function readHashLink(): HashLink | undefined {
  const hash = window.location.hash.slice(1);
  if (hash === 'mfa') return { view: 'login' };
  const [name, token] = [hash.split('=')[0], new URLSearchParams(hash).get(hash.split('=')[0])];
  if ((name === 'verify-email' || name === 'reset-password') && token) return { view: name, token };
  return undefined;
}

/** Asks a signed-in user to confirm their address, without blocking the calculator. */
function UnverifiedEmailBanner() {
  const { user } = useAuth();
  const [message, setMessage] = useState<string | undefined>();
  const [isSending, setIsSending] = useState(false);
  if (!user || user.emailVerified) return null;

  const resend = async () => {
    setIsSending(true);
    try {
      setMessage(await resendVerification());
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : 'Could not send the email.');
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-center gap-3 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900 print:hidden"
    >
      <span>{message ?? `${user.email} is not confirmed yet. Open the link in the confirmation email.`}</span>
      <button
        type="button"
        onClick={() => void resend()}
        disabled={isSending}
        className="font-semibold underline disabled:opacity-60"
      >
        Send a new email
      </button>
    </div>
  );
}

function NavBar({ view, setView }: { view: View; setView: (v: View) => void }) {
  const { user, logout } = useAuth();
  return (
    <nav className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-slate-200 bg-white px-4 py-3 print:hidden">
      <button
        type="button"
        onClick={() => setView('landing')}
        className="text-lg font-bold text-slate-900"
      >
        Tax Break
      </button>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <button
          type="button"
          onClick={() => setView('compare')}
          className={`font-medium ${view === 'compare' ? 'text-indigo-600' : 'text-slate-600 hover:text-indigo-600'}`}
        >
          Compare countries
        </button>
        {user ? (
          <>
            <button
              type="button"
              onClick={() => setView('saved-returns')}
              className={`font-medium ${view === 'saved-returns' ? 'text-indigo-600' : 'text-slate-600 hover:text-indigo-600'}`}
            >
              My Returns
            </button>
            {user.role === 'admin' && (
              <button
                type="button"
                onClick={() => setView('admin')}
                className={`font-medium ${view === 'admin' ? 'text-indigo-600' : 'text-slate-600 hover:text-indigo-600'}`}
              >
                Admin
              </button>
            )}
            <button
              type="button"
              onClick={() => setView('account')}
              aria-label={`Account security for ${user.email}`}
              className={`font-medium ${view === 'account' ? 'text-indigo-600' : 'text-slate-500 hover:text-indigo-600'}`}
            >
              {user.email}
            </button>
            <button
              type="button"
              onClick={() => {
                logout();
                setView('landing');
              }}
              className="font-medium text-slate-600 hover:text-indigo-600"
            >
              Log out
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setView('login')}
              className={`font-medium ${view === 'login' ? 'text-indigo-600' : 'text-slate-600 hover:text-indigo-600'}`}
            >
              Log in
            </button>
          </>
        )}
      </div>
    </nav>
  );
}

function AppShell() {
  const [link, setLink] = useState(readHashLink);
  const [view, setView] = useState<View>(link?.view ?? 'landing');
  const [loginNotice, setLoginNotice] = useState<string | undefined>();
  const [result, setResult] = useState<RegimeComparisonResult | InternationalTaxResult | null>(
    null,
  );
  const [lastInput, setLastInput] = useState<
    TaxCalculationInput | InternationalTaxCalculationInput | undefined
  >();
  const [lastSources, setLastSources] = useState<ReconciliationSources | undefined>();
  const [lastEffectiveConfig, setLastEffectiveConfig] = useState<
    AssessmentYearConfig | undefined
  >();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | undefined>();
  const [country, setCountry] = useState<TaxCountry>('india');
  const [formPrefill, setFormPrefill] = useState<
    { annualIncome: number; usState?: UsState } | undefined
  >();
  const [comparePrefill, setComparePrefill] = useState<
    { annualIncome: number; currency: ComparisonCurrency; usState?: UsState } | undefined
  >();

  useEffect(() => {
    // The token is kept in memory only, so it does not stay in the address bar or history.
    const clearHash = () => {
      if (readHashLink()) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
    };
    const openLink = () => {
      const next = readHashLink();
      if (!next) return;
      setLink(next);
      setView(next.view);
      clearHash();
    };
    clearHash();
    window.addEventListener('hashchange', openLink);
    return () => window.removeEventListener('hashchange', openLink);
  }, []);

  const navigate = (next: View) => {
    setLink(undefined);
    setLoginNotice(undefined);
    // Pages opened from the navigation bar start empty rather than reusing a hand-over.
    if (next === 'compare') setComparePrefill(undefined);
    setView(next);
  };

  const handleSubmit = async (
    input: TaxCalculationInput | InternationalTaxCalculationInput,
    sources?: ReconciliationSources,
  ) => {
    setIsSubmitting(true);
    setErrorMessage(undefined);
    try {
      const { result: response, effectiveConfig } = await calculateTax(input);
      setResult(response);
      setLastInput(input);
      setLastSources(sources);
      setLastEffectiveConfig(effectiveConfig);
      setView('results');
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError ? err.message : 'Something went wrong. Please try again.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <NavBar view={view} setView={navigate} />
      <UnverifiedEmailBanner />
      {view === 'landing' && (
        <LandingPage
          onGetStarted={(selected) => {
            setCountry(selected);
            setFormPrefill(undefined);
            setView('form');
          }}
          onCompareCountries={() => navigate('compare')}
        />
      )}
      {view === 'compare' && (
        <CountryComparisonPage
          key={
            comparePrefill
              ? `${comparePrefill.currency}:${comparePrefill.annualIncome}:${comparePrefill.usState ?? ''}`
              : ''
          }
          initialIncome={comparePrefill?.annualIncome}
          initialCurrency={comparePrefill?.currency}
          initialUsState={comparePrefill?.usState}
          onSelectCountry={(selected, annualIncome, usState) => {
            setCountry(selected);
            setFormPrefill({ annualIncome, usState });
            setView('form');
          }}
        />
      )}
      {/* Kept mounted behind the results so the entries and imported statements are not lost. */}
      {(view === 'form' || view === 'results' || view === 'login' || view === 'signup') && (
        <div hidden={view !== 'form'}>
          <TaxForm
            key={country}
            initialCountry={country}
            initialAnnualIncome={formPrefill?.annualIncome}
            initialUsState={
              country === 'us' && formPrefill ? (formPrefill.usState ?? '') : undefined
            }
            onSubmit={handleSubmit}
            isSubmitting={isSubmitting}
            errorMessage={errorMessage}
          />
        </div>
      )}
      {view === 'results' && result && (
        <ResultsView
          result={result}
          input={lastInput}
          sources={lastSources}
          effectiveConfig={lastEffectiveConfig}
          onBack={() => setView('form')}
          onRequireLogin={() => setView('login')}
          onCompareCountries={(annualIncome, currency, usState) => {
            setComparePrefill({ annualIncome, currency, usState });
            setView('compare');
          }}
        />
      )}
      {view === 'login' && (
        <LoginPage
          onSuccess={() => navigate('form')}
          onSwitchToSignup={() => navigate('signup')}
          onForgotPassword={() => navigate('forgot-password')}
          startWithMfa={link?.view === 'login'}
          notice={loginNotice}
        />
      )}
      {view === 'signup' && (
        <SignupPage onSuccess={() => setView('form')} onSwitchToLogin={() => setView('login')} />
      )}
      {view === 'forgot-password' && <ForgotPasswordPage onBack={() => navigate('login')} />}
      {view === 'reset-password' && link?.token && (
        <ResetPasswordPage
          token={link.token}
          onDone={(message) => {
            navigate('login');
            setLoginNotice(message);
          }}
          onRequestNew={() => navigate('forgot-password')}
        />
      )}
      {view === 'verify-email' && link?.token && (
        <VerifyEmailPage token={link.token} onDone={() => navigate('landing')} />
      )}
      {view === 'account' && <AccountPage onBack={() => navigate('landing')} />}
      {view === 'saved-returns' && <SavedReturnsPage onBack={() => setView('landing')} />}
      {view === 'admin' && <AdminConfigPage onBack={() => setView('landing')} />}
    </div>
  );
}

function App() {
  return (
    <AuthProvider>
      <AppShell />
    </AuthProvider>
  );
}

export default App;
