-- The communities behind the public API (20261224038000).
BEGIN;
SELECT plan(10);

SELECT is((SELECT count(*) FROM public.communities), 28::bigint, 'the list is filled in');

INSERT INTO public.accounts (account_id, name, type, kind, community_id)
VALUES ('c-test', 'Community test', 'facebook', 'fb_page', 'pizzapy');

SELECT throws_ok($$UPDATE public.accounts SET community_id = 'nope' WHERE account_id = 'c-test'$$, '23503', NULL,
    'an account can only join a community that exists');
SELECT throws_ok($$DELETE FROM public.communities WHERE id = 'pizzapy'$$, '23503', NULL,
    'a community with accounts cannot be deleted by accident');
SELECT throws_ok(q, '23514', NULL, 'refused: ' || q) FROM unnest(ARRAY[
    $$INSERT INTO public.communities (id, name) VALUES ('Bad Id', 'x')$$,
    $$INSERT INTO public.communities (id, name) VALUES ('x', ' ')$$,
    $$INSERT INTO public.communities (id, name, link) VALUES ('x', 'x', 'javascript:alert(1)')$$,
    $$INSERT INTO public.communities (id, name, account_prefixes) VALUES ('x', 'x', '{""}')$$
]) AS q;

SET LOCAL ROLE anon;
SELECT is((SELECT count(*) FROM public.communities), 28::bigint, 'visitors can read the list');
SELECT throws_ok($$UPDATE public.communities SET name = 'x'$$, '42501', NULL, 'visitors cannot change it');
SELECT throws_ok($$INSERT INTO public.communities (id, name) VALUES ('x', 'x')$$, '42501', NULL, 'visitors cannot add to it');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
