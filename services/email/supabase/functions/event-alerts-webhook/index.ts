// Resend calls this about deliveries, bounces and complaints.
import { handleWebhook } from '../shared/alerts/handlers.ts';
import { serve } from '../shared/alerts/serve.ts';

serve('event-alerts-webhook', handleWebhook);
