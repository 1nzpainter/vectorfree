import { Router } from 'express';
import { getAuth, clerkClient } from '@clerk/express';
import { z } from 'zod';
import { BrevoClient, BrevoEnvironment } from '@getbrevo/brevo';

const router = Router();

function requireAuth(req: any, res: any, next: any) {
  const auth = getAuth(req);
  const userId = auth?.userId;
  if (!userId) { res.status(401).json({ error: 'Unauthorized' }); return; }
  req.userId = userId;
  next();
}

const contactSchema = z.object({
  subject: z.string().min(1, 'Subject is required').max(200, 'Subject too long'),
  message: z.string().min(1, 'Message is required').max(5000, 'Message too long'),
});

router.post('/contact', requireAuth, async (req: any, res): Promise<void> => {
  try {
    const parsed = contactSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message ?? 'Invalid input' });
      return;
    }

    const { subject, message } = parsed.data;
    const userId: string = req.userId;

    // Fetch user details from Clerk
    const user = await clerkClient.users.getUser(userId);
    const userEmail =
      user.emailAddresses.find((e) => e.id === user.primaryEmailAddressId)?.emailAddress ??
      user.emailAddresses[0]?.emailAddress ??
      'unknown@unknown.com';
    const userName =
      [user.firstName, user.lastName].filter(Boolean).join(' ') || userEmail;

    const apiKey = process.env.BREVO_API_KEY;
    if (!apiKey) {
      req.log?.error('BREVO_API_KEY not configured');
      res.status(500).json({ error: 'Email service not configured' });
      return;
    }

    const brevo = new BrevoClient({
      apiKey,
      environment: BrevoEnvironment.Default,
    });

    await brevo.transactionalEmails.sendTransacEmail({
      sender: { name: 'VectorFree Support', email: 'noreply@vectorfree.app' },
      to: [{ email: 'richard@mypaintingclub.com', name: 'Richard' }],
      replyTo: { email: userEmail, name: userName },
      subject: `[VectorFree Help] ${subject}`,
      textContent: [
        `From: ${userName} <${userEmail}>`,
        `Clerk User ID: ${userId}`,
        '',
        `Subject: ${subject}`,
        '',
        message,
      ].join('\n'),
      htmlContent: `
        <p><strong>From:</strong> ${escapeHtml(userName)} &lt;${escapeHtml(userEmail)}&gt;</p>
        <p><strong>Clerk User ID:</strong> ${escapeHtml(userId)}</p>
        <hr/>
        <p><strong>Subject:</strong> ${escapeHtml(subject)}</p>
        <br/>
        <p>${escapeHtml(message).replace(/\n/g, '<br/>')}</p>
      `,
    });

    // Send acknowledgement to the user
    await brevo.transactionalEmails.sendTransacEmail({
      sender: { name: 'VectorFree Support', email: 'noreply@vectorfree.app' },
      to: [{ email: userEmail, name: userName }],
      replyTo: { email: 'richard@mypaintingclub.com', name: 'VectorFree Support' },
      subject: `Re: ${subject}`,
      textContent: [
        `Hi ${userName},`,
        '',
        'Thanks for reaching out! We\'ve received your message and will get back to you within 1–2 business days.',
        '',
        'Here\'s a copy of what you sent:',
        '',
        `Subject: ${subject}`,
        '',
        message,
        '',
        '— The VectorFree Team',
      ].join('\n'),
      htmlContent: `
        <p>Hi ${escapeHtml(userName)},</p>
        <p>Thanks for reaching out! We've received your message and will get back to you within 1–2 business days.</p>
        <p>Here's a copy of what you sent:</p>
        <hr/>
        <p><strong>Subject:</strong> ${escapeHtml(subject)}</p>
        <br/>
        <p>${escapeHtml(message).replace(/\n/g, '<br/>')}</p>
        <hr/>
        <p>— The VectorFree Team</p>
      `,
    });

    res.json({ ok: true });
  } catch (err) {
    req.log?.error({ err }, 'help/contact error');
    res.status(500).json({ error: 'Failed to send message. Please try again.' });
  }
});

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export default router;
