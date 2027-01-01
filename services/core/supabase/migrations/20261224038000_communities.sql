-- The communities in the public API (/api/v1/communities), edited in the admin at
-- /communities.
--
-- Separate from organizations on purpose. An organization is a trust group: one
-- partner or verified account in it makes every other account in it count as
-- trusted on the site. Putting, say, all the AWS campus groups in one
-- organization would show badges that nobody has vouched for.

CREATE TABLE "public"."communities" (
    "id"                text          PRIMARY KEY CHECK (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    "name"              text          NOT NULL CHECK (btrim(name) <> ''),
    "description"       text,
    "topics"            text[]        NOT NULL DEFAULT '{}',
    "link"              text          CHECK (link ~ '^https?://[^[:space:]]+$'),
    "account_prefixes"  text[]        NOT NULL DEFAULT '{}' CHECK (array_position(account_prefixes, '') IS NULL),
    "created_at"        timestamptz   NOT NULL DEFAULT now(),
    "updated_at"        timestamptz   NOT NULL DEFAULT now()
);

COMMENT ON TABLE  "public"."communities" IS 'Communities in the public API. Does not affect trust badges; organizations do.';
COMMENT ON COLUMN "public"."communities"."id" IS 'Other sites store it, so never change or reuse one.';
COMMENT ON COLUMN "public"."communities"."account_prefixes" IS 'An account whose account_id starts with one of these joins by itself, such as a new AWS campus group.';

CREATE TRIGGER "set_communities_updated_at"
    BEFORE UPDATE ON "public"."communities"
    FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();

ALTER TABLE "public"."communities" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "anon_read" ON "public"."communities" FOR SELECT TO anon, authenticated USING (true);
REVOKE ALL ON "public"."communities" FROM "anon", "authenticated";
GRANT SELECT ON "public"."communities" TO "anon", "authenticated", "cebby_reader";
GRANT ALL ON "public"."communities" TO "postgres", "service_role";

ALTER TABLE "public"."accounts" ADD COLUMN "community_id" text REFERENCES "public"."communities"("id");
COMMENT ON COLUMN "public"."accounts"."community_id" IS 'The community this account posts events for, in the public API.';

-- Ids, wording and topics come from the cebutechcommunities.org preview, plus
-- AgentCon Cebu, SpaceXAI for Cebu and enspace Cebu.
INSERT INTO "public"."communities" (id, name, description, topics, link, account_prefixes) VALUES
    ('devcon-cebu', 'DEVCON Cebu', 'The Cebu chapter of DEVCON, with talks for developers and coding hours for kids.', '{Web,"AI and data"}', 'https://www.facebook.com/devconcebu', '{}'),
    ('aws-students', 'AWS student groups', 'Cloud study jams run by students at campuses across Cebu.', '{Cloud,Campus}', NULL, '{aws-sbg-at-,aws-cloud-club-at-}'),
    ('gdg-cebu', 'GDG Cebu', 'Google Developer Group, the people behind DevFest Cebu.', '{Web,"AI and data"}', 'https://gdg.community.dev/gdg-cebu/', '{}'),
    ('javascript-cebu', 'JavaScript Cebu', 'Volunteers sharing JavaScript and web development. They also help run Cebu Hacktoberfest.', '{Web}', 'https://www.jscebu.org/', '{}'),
    ('aws-ug', 'AWS User Group Cebu', 'Cloud engineers and the cloud curious, with study days and AWS Community Day.', '{Cloud}', 'https://www.facebook.com/awsugcebu', '{}'),
    ('wordpress-cebu', 'WordPress Cebu', 'WordPress users, new or experienced. Home of WordPress Weekend.', '{Web,Freelance}', 'https://www.meetup.com/wordpresscebu/', '{}'),
    ('owasp-cebu', 'OWASP Cebu', 'Application security: workshops and the APEX exchange.', '{Security}', 'https://www.facebook.com/561732450361447', '{}'),
    ('pizzapy', 'PizzaPy', 'Cebu''s Python users group, with meetups, a book club and PyConf Mini.', '{Web,"AI and data"}', 'https://pizzapy.ph/', '{}'),
    ('data-engineering-cebu', 'Data Engineering Cebu', 'Talks on data engineering, analytics and getting data ready for AI.', '{"AI and data"}', 'https://www.facebook.com/61574188777317', '{}'),
    ('cebu-digital-freelancers', 'Cebu Digital Freelancers', 'Freelancers trading skills, tools and leads.', '{Freelance}', 'https://www.facebook.com/117360484652023', '{}'),
    ('ai-cebu', 'AI Cebu Community', 'Small evenings with people building AI.', '{"AI and data"}', 'https://www.facebook.com/61560564626776', '{}'),
    ('microsoft-cebu', 'Cebu Microsoft Tech Users Group', 'For people working with .NET and Microsoft technology.', '{Web,Cloud}', 'https://www.facebook.com/61561295923335', '{}'),
    ('ai-gen-cebu', 'AI Gen Cebu', 'AI Generation Cebu, on using AI in everyday work and business.', '{"AI and data"}', 'https://luma.com/ai-generation-cebu', '{}'),
    ('phpxcebu', 'PHPxCebu', 'A local meetup for PHP developers.', '{Web}', 'https://phpxcebu.com/', '{}'),
    ('cebuxd', 'CebUXD', 'User experience design: research, talks and bootcamps since 2016.', '{Design}', 'https://www.facebook.com/CebUXD', '{}'),
    ('notion-cebu', 'Notion Cebu', 'People who organize work and life in Notion.', '{Freelance}', 'https://www.facebook.com/61566184891202', '{}'),
    ('laravel-cebu', 'Laravel Cebu', 'PHP and Laravel developers, meeting since 2017.', '{Web}', 'https://www.facebook.com/laravelcebu', '{}'),
    ('web3-cebu', 'Web3 Cebu', 'Blockchain meetups and workshops.', '{Web3}', 'https://www.linkedin.com/company/web3cebu', '{}'),
    ('cebu-game-dev', 'Cebu Game Dev', 'Game makers since 2017: game jams, playtests and workshops.', '{Games}', 'https://www.facebook.com/CebuGameDev/', '{}'),
    ('react-cebu', 'React Cebu', 'Workshops and meetups for people building with React.', '{Web}', 'https://react.jscebu.org/', '{}'),
    ('bisayang-cre8tives', 'Bisayang Cre8tives', 'Bisaya creatives, with mixers and film screenings.', '{Design,Freelance}', 'https://www.facebook.com/151389241384956', '{}'),
    ('vuejs-cebu', 'Vue.js Cebu', 'For people building with Vue, from the JavaScript Cebu family.', '{Web}', 'https://www.facebook.com/459565984464942', '{}'),
    ('product-practitioners', 'The Product Practitioners', 'For people who work on products.', '{Design}', 'https://www.facebook.com/425572160645898', '{}'),
    ('golang-cebu', 'Golang Cebu', 'For people writing Go.', '{Web}', 'https://www.meetup.com/golang-cebu/', '{}'),
    ('r-users', 'Cebu R Users Group', 'For people using R for data and statistics.', '{"AI and data"}', 'https://www.meetup.com/cebu-r-users-group-crug/', '{}'),
    ('agentcon-cebu', 'AgentCon Cebu', NULL, '{"AI and data"}', 'https://www.meetup.com/agentcon-cebu/', '{}'),
    ('spacexai-cebu', 'SpaceXAI for Cebu', NULL, '{"AI and data"}', 'https://luma.com/spacexai-cebu', '{}'),
    ('enspace-cebu', 'enspace Cebu', 'A venue that hosts many Cebu tech events, its own and those of other groups.', '{}', 'https://www.facebook.com/103078931914363', '{}');

UPDATE "public"."accounts" a
SET community_id = v.community_id
FROM (VALUES
    ('661589497368972', 'devcon-cebu'),
    ('cal-2ocXbsNYyBphGAZ', 'devcon-cebu'),
    ('cal-u9TD3AKbFGe7fld', 'devcon-cebu'),
    ('61583698383385', 'aws-students'),
    ('100064574894287', 'gdg-cebu'),
    ('gdgcebuorg', 'gdg-cebu'),
    ('593043454462797', 'javascript-cebu'),
    ('javascript-cebu', 'javascript-cebu'),
    ('cebu-javascript-meetup', 'javascript-cebu'),
    ('61577675367103', 'aws-ug'),
    ('cal-58Fivtd4JcBjF6A', 'aws-ug'),
    ('AWS-Usergroup-PH-Central-Visayas', 'aws-ug'),
    ('aws-usergroup-ph-central-visayas', 'aws-ug'),
    ('1218205884980671', 'wordpress-cebu'),
    ('wordpresscebu', 'wordpress-cebu'),
    ('561732450361447', 'owasp-cebu'),
    ('107049890702460', 'pizzapy'),
    ('usr-5UqijmJnhlXlnUq', 'pizzapy'),
    ('pizzapy-ph', 'pizzapy'),
    ('61574188777317', 'data-engineering-cebu'),
    ('cal-Zdvs0Rukm8QSGCd', 'data-engineering-cebu'),
    ('117360484652023', 'cebu-digital-freelancers'),
    ('cal-pGP0USHrmQjUtwr', 'cebu-digital-freelancers'),
    ('61560564626776', 'ai-cebu'),
    ('cal-aRvpGAFjQUoFt3f', 'ai-cebu'),
    ('61561295923335', 'microsoft-cebu'),
    ('cebumicrosofttechusersgroup', 'microsoft-cebu'),
    ('61560581234811', 'ai-gen-cebu'),
    ('283151804891522', 'ai-gen-cebu'),
    ('cal-uFHHg14qXzgmZJV', 'ai-gen-cebu'),
    ('721865187856528', 'cebuxd'),
    ('CebUXD', 'cebuxd'),
    ('61566184891202', 'notion-cebu'),
    ('412631465270287', 'notion-cebu'),
    ('cal-hUJoKNUxb02Hzry', 'notion-cebu'),
    ('cal-IHDuxIG5IWeraKK', 'notion-cebu'),
    ('notion.cebu', 'notion-cebu'),
    ('1221595687860839', 'laravel-cebu'),
    ('102452875984486', 'web3-cebu'),
    ('100069418982370', 'cebu-game-dev'),
    ('285763702318843', 'react-cebu'),
    ('151389241384956', 'bisayang-cre8tives'),
    ('459565984464942', 'vuejs-cebu'),
    ('425572160645898', 'product-practitioners'),
    ('golang-cebu', 'golang-cebu'),
    ('cebu-r-users-group-crug', 'r-users'),
    ('agentcon-cebu', 'agentcon-cebu'),
    ('cal-zEkgxroFqEGTMfw', 'spacexai-cebu'),
    ('103078931914363', 'enspace-cebu')
) AS v (account_id, community_id)
WHERE a.account_id = v.account_id;
