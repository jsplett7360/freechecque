/**
 * The only emails the site sends (docs/PLAN-ITEM-6.md section 5). They never contain names, amounts,
 * business details or anything typed into the calculator. Links carry their token after "#", so it
 * never reaches the server, logs or a Referer header.
 */
import type { Env } from './types.ts';

export type EmailKind = 'verify' | 'signup-attempt' | 'password-changed' | 'recovery-used' | 'account-deleted' | 'delete-link';

const SIGN = '\n\n- FreeChecque (freechecque.com)\nThis is an automatic message. Replies are not read.';

export function emailText(kind: EmailKind, origin: string, token?: string): { subject: string; text: string } {
  const page = `${origin}/account/`;
  switch (kind) {
    case 'verify':
      return {
        subject: 'Confirm your FreeChecque account',
        text:
          `Open this link to confirm your email and finish creating your account:\n\n${page}#verify=${token}\n\n` +
          'The link works for 24 hours. If you did not sign up, ignore this email and nothing will be created.' + SIGN,
      };
    case 'signup-attempt':
      return {
        subject: 'Someone tried to sign up with your email',
        text:
          'Someone tried to create a FreeChecque account with this email address, but it already has one. ' +
          'Nothing was changed.\n\nIf this was you, sign in instead. If you forgot your password, use your ' +
          `recovery key at ${page}.` + SIGN,
      };
    case 'password-changed':
      return {
        subject: 'Your FreeChecque password was changed',
        text:
          'The password for your FreeChecque account was just changed, and all other sign-ins were ended.\n\n' +
          `If this was not you, use your recovery key at ${page} right away.` + SIGN,
      };
    case 'recovery-used':
      return {
        subject: 'Your FreeChecque recovery key was used',
        text:
          'Your recovery key was just used to set a new password. A new recovery key was made, and the old one ' +
          'no longer works.\n\nIf this was not you, someone else has your recovery key. You can delete the account ' +
          `with "Delete my account and start over" at ${page}.` + SIGN,
      };
    case 'account-deleted':
      return {
        subject: 'Your FreeChecque account was deleted',
        text: 'Your FreeChecque account and everything saved in it were deleted. This cannot be undone.' + SIGN,
      };
    case 'delete-link':
      return {
        subject: 'Delete your FreeChecque account',
        text:
          'Someone asked to delete the FreeChecque account for this email so it can start over. ' +
          'Saved data cannot be recovered without the password or recovery key.\n\n' +
          `To delete the account and everything in it, open this link within 1 hour:\n\n${page}#delete=${token}\n\n` +
          'If you did not ask for this, ignore this email and nothing will change.' + SIGN,
      };
  }
}

/** Sends one email. Failures are logged by error code only (never the address) and do not throw. */
export async function sendEmail(env: Env, to: string, kind: EmailKind, token?: string): Promise<boolean> {
  const { subject, text } = emailText(kind, env.APP_ORIGIN, token);
  try {
    await env.EMAIL.send({ to, from: env.MAIL_FROM, subject, text });
    return true;
  } catch (err) {
    const code = err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : 'unknown';
    console.error(`email ${kind} not sent: ${code}`);
    return false;
  }
}
