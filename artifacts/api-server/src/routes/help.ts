import { Router } from 'express';
import { getAuth, clerkClient } from '@clerk/express';
import { z } from 'zod';
import { BrevoClient, BrevoEnvironment } from '@getbrevo/brevo';
import { openai } from '@workspace/integrations-openai-ai-server';

const router = Router();

function requireAuth(req: any, res: any, next: any) {
  const auth = getAuth(req);
  const userId = auth?.userId;
  if (!userId) { res.status(401).json({ error: 'Unauthorized' }); return; }
  req.userId = userId;
  next();
}

const SYSTEM_PROMPT = `You are the VectorFree AI Helper — a friendly, concise assistant that answers questions about the VectorFree app.

About VectorFree:
- VectorFree converts raster images (PNG, JPG, WEBP, BMP, GIF) into clean SVG vector files using automatic tracing.
- Users upload an image on the home page, preview the vectorized result, then download the SVG.
- Each download costs 1 token.
- New accounts start with 1 free token.
- Additional tokens can be purchased via the Buy Tokens button (powered by Stripe).
- Users can earn 3 bonus tokens by leaving a Google review and claiming the reward in the app.
- SVG files are infinitely scalable and work great for logos, icons, illustrations, and print work.
- The app supports transparent backgrounds and colour or monochrome output depending on the source image.
- There is no file size limit stated, but very large or complex images may take longer to process.
- Purchased tokens do not expire.
- Refunds: contact support via the help form.

Rules:
- Keep answers short and helpful — 1–3 sentences unless more detail is truly needed.
- If you don't know something specific to VectorFree, say so honestly and suggest using the contact form below.
- Never make up pricing or policies.
- Do not discuss competitors or unrelated topics.`;

const chatSchema = z.object({
  message: z.string().min(1).max(1000),
  history: z
    .array(z.object({ role: z.enum(['user', 'assistant']), content: z.string() }))
    .max(20)
    .optional()
    .default([]),
});

router.post('/chat', requireAuth, async (req: any, res): Promise<void> => {
  try {
    const parsed = chatSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid request' });
      return;
    }
    const { message, history } = parsed.data;

    const completion = await openai.chat.completions.create({
      model: 'gpt-5.6-luna',
      max_completion_tokens: 512,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        ...history.map((m) => ({ role: m.role, content: m.content })),
        { role: 'user', content: message },
      ],
    });

    const reply = completion.choices[0]?.message?.content ?? 'Sorry, I couldn\'t generate a response.';
    res.json({ reply });
  } catch (err) {
    req.log?.error({ err }, 'help/chat error');
    res.status(500).json({ error: 'AI Helper is unavailable right now. Please try the contact form.' });
  }
});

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
