// Sends confirmations and the weekly digest. Called by pg_cron and by a new sign-up.
import { handleRun } from '../shared/alerts/handlers.ts';
import { serve } from '../shared/alerts/serve.ts';

serve('event-alerts', handleRun);
