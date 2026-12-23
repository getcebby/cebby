-- A draft is "internal, not yet published", but the read policy only held back
-- hidden events, so a visitor could read one as soon as it was saved.
ALTER POLICY "anon_read" ON "public"."events" USING (status NOT IN ('hidden', 'draft'));

-- The slug usually holds the event's name, and the source link points at it, so
-- the side tables follow the event. The subquery runs under the policy above.
ALTER POLICY "anon_read" ON "public"."event_slugs"
    USING (EXISTS (SELECT 1 FROM "public"."events" e WHERE e.id = event_id));
ALTER POLICY "anon_read" ON "public"."event_source_links"
    USING (EXISTS (SELECT 1 FROM "public"."events" e WHERE e.id = event_id));
ALTER POLICY "anon_read" ON "public"."event_organizers"
    USING (EXISTS (SELECT 1 FROM "public"."events" e WHERE e.id = event_id));
ALTER POLICY "anon_read" ON "public"."event_tags"
    USING (EXISTS (SELECT 1 FROM "public"."events" e WHERE e.id = event_id));
