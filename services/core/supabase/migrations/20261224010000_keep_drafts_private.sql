-- A draft is "internal, not yet published", but the read policy only held back
-- hidden events, so a visitor could read one as soon as it was saved.
ALTER POLICY "anon_read" ON "public"."events" USING (status NOT IN ('hidden', 'draft'));
