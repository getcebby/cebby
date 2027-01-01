// Mail apps call this when someone presses their own Unsubscribe button.
import { handleUnsubscribe } from '../shared/alerts/handlers.ts';
import { serve } from '../shared/alerts/serve.ts';

serve('event-alerts-unsubscribe', handleUnsubscribe);
