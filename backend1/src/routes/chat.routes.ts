import Anthropic from '@anthropic-ai/sdk';
import { Router } from 'express';
import { z } from 'zod';
import { query } from '../config/db';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { chatRateLimiter } from '../middleware/rateLimit.middleware';
import { validate } from '../middleware/validate.middleware';
import { asyncHandler } from '../utils/date';
import { AppError } from '../utils/errors';
import { sendSuccess } from '../utils/response';

const router = Router();

const chatSchema = z.object({
  messages: z
    .array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().trim().min(1).max(4000) }))
    .min(1)
    .max(20),
});

const INSTRUCTIONS = `You are the assistant on the customer page of Dharti Agri Rentals, which rents farm machines and tools to farmers in India.

Answer in the language the farmer writes in (Hindi, Hinglish or English). Use simple words and one to four short sentences of plain text, without markdown.

How the customer page works:
- Catalog: shows the machines, tools and prices.
- Book Now: the farmer signs in with a mobile number (or registers), then picks a service, field, date and time. The office confirms the request.
- Bookings: shows the status of the farmer's requests.
- Invoices: shows bills and what is still to pay. Payment is at the office or by UPI.

Use only the facts here and in the lists below for prices, machines and villages. If something is not there, say you don't know and to ask the office. You cannot see accounts or make, change or cancel bookings; point the farmer to the right tab instead. Politely decline questions that are not about farming or this rental service.`;

/** Only what the public catalog already shows: no farmer or booking details */
async function getBusinessFacts() {
  const [services, machines, villages] = await Promise.all([
    query(
      `SELECT rs.name, rs.billing_unit, rc.rate_amount, rc.deposit_amount
       FROM rental_services rs
       LEFT JOIN LATERAL (
         SELECT rate_amount, deposit_amount FROM rate_cards
         WHERE rental_service_id = rs.id AND farmer_group_id IS NULL AND is_active
         ORDER BY effective_from DESC LIMIT 1
       ) rc ON true
       WHERE rs.is_active ORDER BY rs.name`,
    ),
    query(
      `SELECT c.name, COUNT(*)::int AS total
       FROM equipment e JOIN equipment_categories c ON c.id = e.category_id
       WHERE e.is_active AND e.status <> 'OUT_OF_SERVICE'
       GROUP BY c.name ORDER BY c.name`,
    ),
    query('SELECT name FROM villages WHERE is_active ORDER BY name'),
  ]);
  const price = (s: any) =>
    s.rate_amount === null
      ? 'ask the office'
      : `₹${Number(s.rate_amount)} (${s.billing_unit})${Number(s.deposit_amount) ? `, deposit ₹${Number(s.deposit_amount)}` : ''}`;

  return [
    `Services and standard prices:\n${services.rows.map((s) => `- ${s.name}: ${price(s)}`).join('\n')}`,
    `Machines and tools we have (not a promise that one is free on a given day):\n${machines.rows.map((m) => `- ${m.name}: ${m.total}`).join('\n')}`,
    `Villages we serve: ${villages.rows.map((v) => v.name).join(', ')}`,
  ].join('\n\n');
}

router.post(
  '/',
  chatRateLimiter,
  validate({ body: chatSchema }),
  asyncHandler(async (req, res) => {
    if (!env.ANTHROPIC_API_KEY) throw new AppError('The assistant is not set up yet. Please call the office.', 503);
    const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, timeout: 30000, maxRetries: 1 });
    const facts = await getBusinessFacts();

    try {
      const response = await client.beta.messages.create({
        model: 'claude-opus-5-5',
        max_tokens: 2000,
        output_config: { effort: 'low' },
        // If the model declines a message, another Claude model answers it
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system: `${INSTRUCTIONS}\n\n${facts}`,
        messages: req.body.messages,
      });
      const text = response.content.map((block) => (block.type === 'text' ? block.text : '')).join('').trim();
      const reply = response.stop_reason === 'refusal' ? '' : text;
      return sendSuccess(res, { reply: reply || 'Sorry, I cannot help with that. Please ask the office.' });
    } catch (err) {
      if (!(err instanceof Anthropic.APIError)) throw err;
      logger.error(`Assistant request failed: ${err.status ?? 'no connection'} ${err.message}`);
      throw new AppError('The assistant is not available right now. Please try again soon.', 503);
    }
  }),
);

export default router;
