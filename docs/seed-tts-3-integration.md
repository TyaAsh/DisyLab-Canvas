# HFSY Seed TTS 3

Official interface and voice directory: https://www.hfsyapi.cn/docs/api?model=seed-tts-3

- HFSY connections automatically expose `seed-tts-3` alongside the existing default `seed-audio-1.5`.
- Submit `POST /v1/audio/generations` with exactly `model`, `prompt`, and string `voice_id`. Do not add narration directions, language, speed, or reference media.
- Input limit: 1–10,000 Unicode code points including punctuation, whitespace and newlines. Reject blank input and null characters before submission.
- The editor contains the 143 distinct voice IDs from the official guide. Names can repeat, so selections are identified by the complete string ID. Users can also enter another account-authorized voice ID. This does not implement voice cloning or creation.
- Query the original task at `GET /v1/audio/generations/{id}` every five seconds. Unknown submissions reuse the original idempotency key and immutable request. Downloads use the returned top-level URL without sending the API credential to the file host.
- The guide documents thousand-character billing, rounded up separately for each request. The screenshot's CNY 0.04 quote is used as an estimate per block, not a flat price for arbitrarily long text. Account multipliers, minimum billable characters and actual logs remain authoritative.
- Changing the model does not erase existing reference connections; incompatible reference media are rejected before hosting/upload or generation. Seed Audio 1.5 remains the initial default, and explicitly selected TTS models are retained.

Validation: TypeScript checks, mocked submission/resume/download checks, Unicode and billing boundaries, complete string voice IDs, family routing, store persistence, catalog synchronization and shared model picker tests. No paid generation was performed.

The image node footer now displays the merged family name (for example `Seedream 5.5`) while its selected resolution retains the real request ID.

Release validation and artifact metadata are recorded separately in the Windows private package. Only application source is published to the public source repository; the existing Windows-encrypted bootstrap is included exclusively in the private Windows installer.
