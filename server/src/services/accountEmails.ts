/** Account emails: address verification and password reset. */

import { EmailTokenPurpose, issueEmailToken } from '../auth/emailTokens';
import { getMailProvider } from './mailProvider';

/** Address of the web app, used to build the links in emails. */
function getAppBaseUrl(): string {
  const configured =
    process.env.APP_BASE_URL || process.env.OAUTH_SUCCESS_REDIRECT_URL || 'http://localhost:5173';
  return configured.replace(/\/+$/, '');
}

const MESSAGES: Record<EmailTokenPurpose, { subject: string; fragment: string; text: string }> = {
  verifyEmail: {
    subject: 'Confirm your email address',
    fragment: 'verify-email',
    text: 'Open this link within 24 hours to confirm your Tax Break email address. ' +
      'Outside your signup session, you will be asked to choose a new password to secure the account:',
  },
  resetPassword: {
    subject: 'Reset your password',
    fragment: 'reset-password',
    text: 'Open this link within one hour to choose a new Tax Break password:',
  },
};

/**
 * Sends the link in the background, so the response time does not reveal whether an account
 * exists. The token travels in the URL fragment, which browsers never send to a server.
 */
export function sendAccountEmail(user: { id: number; email: string }, purpose: EmailTokenPurpose) {
  const { subject, fragment, text } = MESSAGES[purpose];
  const link = `${getAppBaseUrl()}/#${fragment}=${issueEmailToken(user.id, purpose)}`;
  getMailProvider()
    .send({
      to: user.email,
      subject,
      text: `${text}\n\n${link}\n\nIf you did not ask for this, you can ignore this email.`,
    })
    .catch((err: Error) => {
      // eslint-disable-next-line no-console
      console.error(`[integrations] account email failed: ${err.message}`);
    });
}

/** Whether this server can deliver email at all. */
export function isEmailConfigured(): boolean {
  return getMailProvider().name !== 'console';
}
