/**
 * Monthly cap reset cron.
 *
 * Runs at 00:05 UTC on the 1st of every month and resets `monthly_auto_spent_cents`
 * to 0 for all users. The inline auto-topup logic also resets lazily per-user,
 * so this job is a belt-and-suspenders cleanup rather than the primary mechanism.
 */
import cron from 'node-cron';
import { pool } from '@workspace/db';
import { logger } from '../lib/logger';

export function startMonthlyCapResetCron(): void {
  // At 00:05 on the 1st of every month
  cron.schedule('5 0 1 * *', async () => {
    logger.info('Monthly cap reset: starting');
    try {
      const result = await pool.query(`
        UPDATE users
        SET
          monthly_auto_spent_cents = 0,
          monthly_auto_spent_reset_at = CURRENT_DATE,
          monthly_cap_notified_at = NULL
        WHERE monthly_auto_spent_cents > 0
           OR monthly_cap_notified_at IS NOT NULL
      `);
      logger.info({ rowCount: result.rowCount }, 'Monthly cap reset: complete');
    } catch (err) {
      logger.error({ err }, 'Monthly cap reset: failed');
    }
  });
  logger.info('Monthly cap reset cron scheduled (5 0 1 * *)');
}
