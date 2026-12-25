// Sends confirmations, the weekly digest and the last-minute email. Called by pg_cron and by a new sign-up.
import { handleRun } from '../shared/alerts/handlers.ts';
import { serve } from '../shared/alerts/serve.ts';

serve('event-alerts', handleRun);
