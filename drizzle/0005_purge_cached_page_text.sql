-- Pages and video descriptions cached before this version could still hold cooking steps,
-- which are never to be stored (plan §3.6). They are fetched again when next needed.
DELETE FROM "api_cache" WHERE "service" IN ('fetcher', 'youtube');
