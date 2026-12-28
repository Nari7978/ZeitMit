-- The gender filter in Discover ("Show me") now stays on the phone: it can reveal something sensitive about a person
-- (Art. 9 GDPR), so the server no longer keeps it. Removes what was stored.
UPDATE users SET prefs = json_remove(prefs, '$.discoveryPref')
WHERE prefs IS NOT NULL AND json_valid(prefs) AND json_extract(prefs, '$.discoveryPref') IS NOT NULL;
