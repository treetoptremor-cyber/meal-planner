-- Narrower filtering of pages, videos and AI answers: anything cached under the earlier,
-- looser rules is dropped so no cooking steps stay behind (plan §3.6).
DELETE FROM "api_cache" WHERE "service" IN ('fetcher', 'youtube') OR "purpose" = 'library-extract';
