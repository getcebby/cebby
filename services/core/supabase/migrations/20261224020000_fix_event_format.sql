-- events.format said "online" for events at a named venue, because the Facebook
-- imports took missing coordinates for "online". Meetup had it the other way
-- round: its "Online event" venue has coordinates, in Tuvalu. The imports now use
-- shared/event-format.ts; this corrects the rows they already wrote.

-- In person: the source says it isn't online, or it names a venue. A bare city
-- isn't a venue, because Facebook gives online events one too.
WITH said AS (
    SELECT e.id,
           bool_or(l.raw->>'isOnline' = 'true' OR l.raw->>'is_online' = 'true'
                   OR l.raw->>'location_type' <> 'offline') AS online,
           bool_or(l.raw->>'isOnline' = 'false' OR l.raw->>'location_type' = 'offline') AS offline
    FROM public.events e
    LEFT JOIN public.event_source_links l ON l.event_id = e.id
    WHERE e.format = 'online'
    GROUP BY e.id
)
UPDATE public.events e
SET format = 'in_person'
FROM said
WHERE said.id = e.id
  AND said.online IS NOT TRUE
  AND coalesce(e.location, '') !~* '^\s*(online|https?:)|\m(zoom|google meet|microsoft teams|discord|webex)\M'
  AND (
      said.offline
      OR (
          nullif(btrim(e.location), '') IS NOT NULL
          AND e.location !~* '^(\d{4} )?cebu( city)?(, (cebu|philippines))?$'
          AND e.location NOT IN ('Anywhere You Are', 'From Here', 'TBA')
      )
  );

UPDATE public.events
SET format = 'online', location_details = NULL
WHERE format = 'in_person' AND location ~* '^\s*online';
