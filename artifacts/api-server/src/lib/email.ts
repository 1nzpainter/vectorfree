/**
 * Thin Brevo email helper.
 * All transactional emails sent by the server go through this module.
 */
import { BrevoClient, BrevoEnvironment } from '@getbrevo/brevo';
import { clerkClient } from '@clerk/express';
import { logger } from './logger';

const SENDER = { name: 'VectorFree', email: 'noreply@vectorfree.app' };

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function getBrevo(): Promise<BrevoClient | null> {
  const apiKey = process.env.BREVO_API_KEY;
  if (!apiKey) {
    logger.error('BREVO_API_KEY not configured — email not sent');
    return null;
  }
  return new BrevoClient({ apiKey, environment: BrevoEnvironment.Default });
}

/** Look up the user's primary email + display name from Clerk. */
async function getUserContact(clerkUserId: string): Promise<{ email: string; name: string }> {
  try {
    const user = await clerkClient.users.getUser(clerkUserId);
    const email =
      user.emailAddresses.find((e) => e.id === user.primaryEmailAddressId)?.emailAddress ??
      user.emailAddresses[0]?.emailAddress ??
      '';
    const name = [user.firstName, user.lastName].filter(Boolean).join(' ') || email;
    return { email, name };
  } catch (err) {
    logger.warn({ err, clerkUserId }, 'email: failed to fetch user from Clerk');
    return { email: '', name: '' };
  }
}

/** Send auto top-up success receipt. */
export async function sendAutoTopupSuccessEmail(
  clerkUserId: string,
  tokensAdded: number,
  amountCents: number,
  newBalance: number,
): Promise<void> {
  const brevo = await getBrevo();
  if (!brevo) return;
  const { email, name } = await getUserContact(clerkUserId);
  if (!email) return;

  const amountFormatted = (amountCents / 100).toFixed(2);
  const subject = `VectorFree: ${tokensAdded} tokens added to your account`;

  await brevo.transactionalEmails.sendTransacEmail({
    sender: SENDER,
    to: [{ email, name }],
    subject,
    textContent: [
      `Hi ${name},`,
      '',
      `Your VectorFree account was automatically topped up.`,
      '',
      `Tokens added: ${tokensAdded}`,
      `Amount charged: $${amountFormatted}`,
      `New balance: ${newBalance} tokens`,
      '',
      'This charge was triggered because your balance fell below your auto top-up threshold.',
      '',
      'You can manage your auto top-up settings at: https://vectorfree.app/account',
      '',
      '— The VectorFree Team',
    ].join('\n'),
    htmlContent: `
      <p>Hi ${escapeHtml(name)},</p>
      <p>Your VectorFree account was automatically topped up.</p>
      <table style="border-collapse:collapse;margin:16px 0;">
        <tr><td style="padding:4px 16px 4px 0;color:#666;">Tokens added</td><td><strong>${tokensAdded}</strong></td></tr>
        <tr><td style="padding:4px 16px 4px 0;color:#666;">Amount charged</td><td><strong>$${amountFormatted}</strong></td></tr>
        <tr><td style="padding:4px 16px 4px 0;color:#666;">New balance</td><td><strong>${newBalance} tokens</strong></td></tr>
      </table>
      <p>This charge was triggered because your balance fell below your auto top-up threshold.</p>
      <p>You can manage your auto top-up settings at: <a href="https://vectorfree.app/account">vectorfree.app/account</a></p>
      <p>— The VectorFree Team</p>
    `,
  });
}

/** Send auto top-up failure notice (card declined / expired). */
export async function sendAutoTopupFailureEmail(clerkUserId: string): Promise<void> {
  const brevo = await getBrevo();
  if (!brevo) return;
  const { email, name } = await getUserContact(clerkUserId);
  if (!email) return;

  await brevo.transactionalEmails.sendTransacEmail({
    sender: SENDER,
    to: [{ email, name }],
    subject: 'VectorFree: auto top-up failed — action required',
    textContent: [
      `Hi ${name},`,
      '',
      'We were unable to charge your saved payment method for an automatic token top-up.',
      'Auto top-up has been paused on your account.',
      '',
      'To re-enable it, please update your payment method and turn auto top-up back on:',
      'https://vectorfree.app/account',
      '',
      '— The VectorFree Team',
    ].join('\n'),
    htmlContent: `
      <p>Hi ${escapeHtml(name)},</p>
      <p>We were unable to charge your saved payment method for an automatic token top-up.
      <strong>Auto top-up has been paused</strong> on your account.</p>
      <p>To re-enable it, please update your payment method and turn auto top-up back on:</p>
      <p><a href="https://vectorfree.app/account">Manage payment method →</a></p>
      <p>— The VectorFree Team</p>
    `,
  });
}

/** Send monthly spending cap reached notice. */
export async function sendMonthlyCapReachedEmail(
  clerkUserId: string,
  capCents: number,
): Promise<void> {
  const brevo = await getBrevo();
  if (!brevo) return;
  const { email, name } = await getUserContact(clerkUserId);
  if (!email) return;

  const capFormatted = (capCents / 100).toFixed(2);
  const now = new Date();
  const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const resetDate = nextMonth.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

  await brevo.transactionalEmails.sendTransacEmail({
    sender: SENDER,
    to: [{ email, name }],
    subject: 'VectorFree: monthly auto top-up cap reached',
    textContent: [
      `Hi ${name},`,
      '',
      `Your monthly auto top-up spending cap of $${capFormatted} has been reached.`,
      `Auto top-ups will resume on ${resetDate}.`,
      '',
      'You can adjust your cap at any time:',
      'https://vectorfree.app/account',
      '',
      '— The VectorFree Team',
    ].join('\n'),
    htmlContent: `
      <p>Hi ${escapeHtml(name)},</p>
      <p>Your monthly auto top-up spending cap of <strong>$${capFormatted}</strong> has been reached.</p>
      <p>Auto top-ups will resume on <strong>${escapeHtml(resetDate)}</strong>.</p>
      <p>You can adjust your cap at any time: <a href="https://vectorfree.app/account">vectorfree.app/account</a></p>
      <p>— The VectorFree Team</p>
    `,
  });
}
