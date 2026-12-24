# itinly v1.9.0

**Claude can now read your itineraries.** itinly has a read-only connector, so you can ask Claude things like "what time is our dinner on Tuesday?" and get the answer from your actual trip.

## Claude connector

- **Ask about your trips.** Claude can list your trips and read their itineraries, confirmation codes, saved places, to-dos and costs, including trips shared with you. If a share hides costs or to-dos, they stay hidden from Claude too.
- **Read-only.** Claude can't change anything. Connected apps are refused by itinly's API and database.
- **You approve it first.** Adding the connector asks you to sign in to itinly and choose Allow.

## Under the hood

- **New endpoint** `/mcp`, enabled by the `MCP_PUBLIC_URL` setting. See `docs/claude-connector.md`.
- **Migration `0011_block_oauth_clients`** blocks connected-app tokens from direct database access and ensures row-level security is on for every table.
- **Tests:** 1,079 across 69 test suites.

---

# itinly v1.8.0

A behind-the-scenes release that makes itinly lighter on its database and simpler to run. **Saving a trip now writes only what changed**, so ticking a to-do or editing one segment no longer rewrites the whole trip. **Share-link previews live in itinly's own database** instead of a separate Redis service, so they survive server restarts. And the **old Google-only sign-in is gone**: every account now signs in through the same Google or Microsoft flow.

## Faster, lighter saves

- **Only changed rows are written.** Editing a trip used to delete and re-insert every segment, to-do, place and up to 500 history rows on each save. itinly now compares against what's stored and writes only the rows that changed, were added or were removed. Ticking a to-do writes one row instead of hundreds.
- **Email scans stop rewriting their history.** Every scan, apply, dismiss and scheduled run used to rewrite the full list of processed emails. Those saves now use the same change-only approach.
- **Created dates stick.** A side effect of the above: segment and to-do creation times are no longer reset on every edit.

## Share-link previews

- **Previews survive restarts.** The title and dates shown when you paste a share link into a chat app are now stored in Postgres and served by itinly's API, instead of an in-memory fallback that reset every time the server restarted. Links shared before this release show the generic card until they're re-shared.
- **Upstash is no longer used.** itinly's privacy policy and terms list one less data provider (effective December 16, 2026).

## Sign-in

- **One sign-in path.** The legacy custom Google sign-in has been removed; Google and Microsoft sign-in both go through Supabase Auth. If you were still signed in the old way, you'll be signed out once and asked to sign in again. Connecting Gmail for email scans works as before.

## Under the hood

- **Migration `0010_share_snapshots`** adds the `share_snapshots` table with owner-only row-level security. New public endpoint `GET /api/v1/shared/:token/preview` serves previews, rate-limited per IP.
- **Removed endpoints:** `POST /auth/google`, `POST /auth/refresh`, `GET /auth/scopes`, `GET` and `DELETE /auth/google/gmail`. The server now refuses to start in Postgres mode without `SUPABASE_URL`.
- **Removed dependency:** `@upstash/redis` and the `UPSTASH_*` settings.
- **Tests:** 1,069 across 68 test suites, plus storage contract cases for partial trip edits that run against both in-memory and Postgres storage.

---

# itinly v1.7.1

Removing a trip from your calendar no longer cancels plans with friends. If you invited people to a synced itinly event (say, you added your travel companions to the dinner reservation), **turning off calendar sync or deleting that segment now leaves the event in place** on Google Calendar and Outlook, instead of deleting it and sending every guest a cancellation. Plus **clearing a field in the segment editor now sticks**.

## Calendar sync

- **Events with invited guests are left alone.** Before itinly deletes a synced event, whether you're turning off calendar sync for a trip or deleting a single segment, it checks who's on the invite. If you organized the event and invited anyone other than yourself, the event stays on your calendar, since deleting it would cancel it for everyone. Events organized by someone else (an airline or hotel invite) are still removed from your calendar as before, because that only removes your copy. This works for both Google Calendar and Outlook.
- **If itinly can't check, it doesn't delete.** When the guest lookup fails, the event counts as a failed removal rather than risk cancelling an invite.

## Segment editor

- **Clearing a field sticks.** Emptying a field like Address, venue, URL, confirmation code, times or seats in the segment editor used to be ignored, and the old value came back on the next refresh. Cleared fields are now saved as empty on desktop and mobile. This fix went out to production as a hotfix shortly after v1.7.0 and is listed here for completeness.

## Under the hood

- **The unsync response reports kept events.** `DELETE /trips/:id/calendar/sync` returns a `kept` count alongside `removed` and `failed` when events were left in place.
- **Tests grew to 1,115** across 68 test suites, with new coverage for leaving invited-guest events on Outlook.

---

# itinly v1.7.0

Trip cards get the picture right. **Pick your own cover photo** — any city or attraction, like "Alhambra" or "Sagrada Família" — from the trip card menu on desktop or **Edit trip** on mobile, with a live preview. When you leave it on automatic, **the trip title now steers the pick**: "Spain December 2026" shows a Spanish city even if a London stopover has more days. And **trip photos load again** — Wikipedia moved its thumbnails to a new host that itinly was blocking, so cards had been showing a broken image or a plain gradient. Plus email scans read the **HTML body when the plain-text part is a stub**, restaurant confirmations keep their **cancellation policy**, and a crash that blanked the app in privacy-hardened browsers is fixed.

## Trip cover photos

- **Choose the cover photo.** A trip's card photo can now be any city or attraction you name — "Alhambra", "Granada", "Skógafoss". On desktop it's **Change cover photo…** in the trip card's ⋯ menu (and the trip page's ⋯ menu); on mobile it's the **Cover photo** field in **Edit trip**. A live preview shows the photo before you save, empty means automatic (and the preview shows what automatic picks), and "Use automatic" clears your choice. Attractions borrow the trip's country for the flag, so "Alhambra" on a Spain trip still shows 🇪🇸. Add a country to disambiguate — "Granada, Nicaragua" finds the Nicaraguan city.
- **The title steers the automatic pick.** When the trip title names a country or one of the trip's cities, only those cities compete for the card — "Spain December 2026" picks Madrid over a longer London stopover. Informal names work too (UK, England, USA, Holland). Titles that name nothing recognisable behave exactly as before.
- **More flags.** Cities outside the built-in list now get their country from the airport dataset — San Juan resolves to Puerto Rico 🇵🇷. Names shared by airports in several countries (Valencia in Spain and Venezuela) are skipped rather than guessed.

## Trip photos load again

- **Wikipedia's new image host is allowed.** Wikipedia began serving thumbnails from `thumb.wikimedia.org` instead of `upload.wikimedia.org`, and itinly's content-security policy blocked every one — on every browser. The new host is allowed in the policy, the service worker's image cache, and the photo proxy.
- **Photos load through itinly's own domain.** A new `/api/wiki-image` route fetches the thumbnail server-side and serves it same-origin, so cross-origin rules, the offline cache, and Wikimedia throttling of shared connections (e.g. iCloud Private Relay) can't block it. The browser falls back to loading Wikimedia directly, then to the gradient. The route only accepts Wikimedia image URLs, refuses redirects and non-images, caps size at 5 MB, and caches successes at the CDN.
- **No more broken-image icons.** A photo that can't load now leaves the card's colour gradient instead of the browser's broken-image glyph plus a duplicated title. Thumbnails are requested at Wikimedia's standard sizes.

## Email scanning

- **HTML body when the plain text is a stub.** Some confirmations (TheFork / Mailjet, museum tickets) ship a plain-text part that's just the subject line or boilerplate without the booking lines, so they parsed as "no travel content". Gmail scans and EML imports now compare the plain-text and HTML parts and use the one with the booking details.
- **Restaurant cancellation policies are kept.** "Cancel 24h in advance" or "No-shows charged $50/person" now lands in the segment's Details field, even when the confirmation quotes no price.
- **Reconnect when the email connection times out.** A desktop scan that times out talking to your mailbox now offers a one-click reconnect instead of a dead end.

## Reliability

- **Privacy-hardened browsers no longer crash the app.** Brave, Firefox with resist-fingerprinting, and some privacy extensions make canvas reads return nothing, which crashed the country-flag polyfill and blanked the whole app. The polyfill failure is now caught — flags fall back to country-code letters.

## Under the hood

- **Migration `0009_trip_cover_location`** adds a nullable `trips.cover_location` column — metadata-only, existing trips stay automatic.
- **Tests grew to 1,110** across 68 test suites — new coverage for the title hint, cover-location override, airport-dataset country fallback, plain-text vs. HTML body selection, and the cover-location route + storage round-trip.

---

# itinly v1.6.0

Booking confirmations that arrive as several emails now collapse into one segment that keeps **every confirmation number** — book two rooms at the same hotel or three seats on the same flight as separate reservations, and the merged segment lists all the confirmation codes comma-separated, the same way it already combined seat assignments. The segment **Details** field now **saves even when you don't enter a price** — a flight note like "Premium Economy, 2 checked bags" no longer vanishes on save just because the cost was left blank. And **label-scoped Gmail scans stop hiding older bookings**: scanning a Gmail label now returns every matching email regardless of age, instead of quietly dropping anything more than a year old.

## Smarter email scanning

- **Confirmation numbers combine across duplicate emails.** When multiple emails describe the same booking with different confirmation numbers — two rooms at one hotel for the same nights, three tickets on the same flight — itinly now merges them into a single segment and combines all the confirmation codes into one comma-separated value (deduped), mirroring how it already merged multiple seat assignments. Hotels group by venue + check-in/check-out so separate room bookings for the same stay land as one entry; flights group by route + date.
- **Label scans no longer skip anything older than a year.** A label-scoped Gmail scan previously applied a 365-day age filter that silently excluded older confirmations sitting in the label. Scanning a label now surfaces every booking in it, however old.

## Segment editor

- **The Details field persists without a price.** The free-form Details note on a segment is stored alongside its cost, and the form used to drop it entirely unless you also filled in an amount — so a flight's baggage/cabin note typed without a fare was lost on save. Details now save on their own; a note without a price shows as a plain "Details" line (no misleading "$0.00") and doesn't clutter the Costs tab or exports with a zero-dollar row.

## Under the hood

- **Vercel skip-ci marker matches the commit subject.** The `[skip ci]` deploy-skip check now reads the commit subject line rather than the full body, so back-merges and no-op chores skip Vercel as intended.
- **Tests grew to 1,082** across 67 test suites — new coverage for the cross-email confirmation-code merge, the hotel/flight dedup keys, and the details-only cost persistence + aggregation exclusion.

## Thanks

A tighten-the-bolts release for email scanning and the segment form: confirmations stop losing information when they arrive piecemeal, older labeled bookings stop hiding, and a note typed without a price finally sticks.

---

# itinly v1.5.0

The segment editor got smart: **flights and transfers auto-title themselves** (`JFK → NRT (JL 5)`, `Car service — Hotel pickup`), the **airport typeahead searches 1,178 airports** by code, city, name, or alias, the departure/arrival **city auto-fills from the airport you pick**, and edits **save on blur** instead of forcing a Save click. Email scanning is **~3× faster** — emails now parse in parallel batches — and the parser **skips marketing blasts and pre-trip reminder emails** that used to produce junk segments. **Trips advance their own status** as their dates arrive (planning → active → completed), so your list stays honest without manual bookkeeping. Plus PDF exports can now **omit costs**, the mobile map stops flashing Japan while it geocodes, and a Deno-based crawler that was flooding Sentry with unactionable errors is filtered out.

## Smarter segment editor

- **Auto-titles.** Leave the title blank and itinly derives one from the segment's own fields — flights become `DEP → ARR (Carrier RouteCode)` once both airports are set, car service and other ground transport get sensible defaults (`Car service — <pickup>`), and the title stops fighting you when you edit the underlying fields. Titles you type by hand are always respected; only auto-generated ones re-derive.
- **Airport typeahead everywhere.** The departure/arrival fields search a bundled catalogue of **1,178 commercial airports** by IATA code, city, airport name, or alias (so "Tokyo" finds `NRT`), matching the flight-endpoint UX already in the itinerary view.
- **City auto-fill.** Picking an airport fills in the matching departure/arrival city automatically, so map pins and day-city grouping get the right location without a second lookup.
- **Blur-to-save.** Segment fields persist when you tab or click away instead of requiring an explicit Save press — fewer lost edits, faster multi-field entry.
- **Baggage field dropped** from the flight form — it was noise more often than signal.
- **Corrected placeholders** for car-service and other-transport segments so the ghost text matches what the field actually wants.

## Faster, cleaner email scanning

- **Parallel parsing (~3× faster).** The scan pipeline parses emails in concurrent batches of three instead of one-at-a-time. A twelve-email inbox drops from roughly 54s to ~18s, well within Anthropic's rate limits.
- **Marketing + reminder emails skipped.** The parser now recognises promotional venue blasts and airline/hotel "your trip is coming up" reminder emails and skips them, instead of hallucinating segments out of content that has no booking in it.
- **Skip emails during review.** The mobile review step lets you skip individual emails (and "Skip all" when nothing's worth adding) before applying.
- **Atomic dismiss.** Dismissing emails now updates in one atomic step, fixing the staggered banner flicker where the pending count lagged behind the list.
- **Mobile scroll fix.** The scan sheet no longer lets you scroll past the day's content into empty space.

## Trips that keep themselves current

- **Automatic status transitions.** A trip's status now derives from its dates on load: **planning** before the start date, **active** once it's underway, **completed** after the end date. Cancelled trips stay cancelled. Transitions persist lazily in the background, so the Now / Upcoming / Past buckets stay accurate without anyone touching a status dropdown.

## Exports + maps

- **Cost-free PDF exports.** PDF export can now omit per-segment costs and the cost summary — handy for sharing an itinerary with someone who doesn't need to see what you paid.
- **Mobile map stops flashing Japan.** The full-screen mobile map no longer renders a default Japan viewport while it geocodes the trip's real locations, and falls back to the segment's city when precise coordinates aren't available yet.

## Reliability + under the hood

- **Sentry bot-noise filter.** A Deno-based crawler / link-preview bot was executing client JS on `/login` and generating unrecoverable errors — a stubbed Service Worker API and Next.js's internal RSC `getReader()` both crash in a runtime that can't stream `fetch` responses. The browser Sentry client now drops events from any runtime whose `Response.prototype` lacks `body`, so these never leave the browser. The SW registration path is also hardened against `register()` resolving to `undefined`.
- **Release-PR-only version bumps.** The version embedded in the in-app footer (`NEXT_PUBLIC_APP_VERSION`) is now bumped inside the release PR's own commit rather than a follow-up workflow commit, so production always deploys a commit that already carries the right version. The Release Tag workflow verifies the bump and pushes the tag without creating commits. Documented in `RELEASING.md`.
- **Release Tag workflow YAML fixes.** Quoted the job-level `if` expression whose embedded colon broke YAML parsing.
- **Tests grew to 1065** across 66 test suites — new coverage for the segment auto-title derivation, the marketing/reminder email-skip parser branch, the parallel-scan pipeline, and the trip auto-transition helper.

## Thanks

A quality-of-life release: the segment editor finally does the tedious typing for you, scans finish in a third of the time, and trips stop needing manual status babysitting. Onward to 1.6.x.

---

# itinly v1.3.0

Save destinations you haven't scheduled yet — museums, viewpoints, restaurants — to a per-trip **Places to go** list that pins them onto the map without forcing a date and time. **Calendar sync now works on shared trips**, so every co-traveller can push the same itinerary to their own Google or Outlook calendar without clobbering anyone else's event ids. **Auto email-scan** picks up safety nets — a "Run now" button on each schedule, a Sentry alert when scheduled runs start failing, and an in-app banner that one-click reconnects a provider that revoked your token between runs. Plus a long list of mobile + desktop polish: the email-scan review card stops conflating the action chip with the checkbox, the trip header on shared trips no longer renders two `…` menus, and the user-menu "Account" entry now reads "Settings" to match what's actually in there.

## Places to go

- **Per-trip POI list** that isn't tied to a date or time — distinct from todos (action) and segments (date + time bound). Each place takes a **name**, **address**, and/or **URL** (at least one required), with optional **city** and **notes**.
- **Renders as an orange map pin** on both the desktop Map view and the mobile full-screen map, alongside the existing four itinerary pin categories (transport / lodging / activity / dining). Uses the `--brand` vermilion token so the colour stays in sync with the rest of the palette.
- **Dedicated Places tab** on the trip detail page on desktop, mirrored as a `/m/trip/places` route on mobile, with city-grouped section headers so a long list stays scannable.
- **Backed by a new `places` Postgres table** (`server/drizzle/0007_places.sql`) with cascade-delete from `trips` and an owner-only RLS policy following the canonical `0004_email_scan_rls.sql` pattern. `Trip.schemaVersion` bumps 2 → 3 with a `migrateTrip` step that backfills `places: []` on legacy trips.
- **Future "schedule this" action** can promote a place into a real segment with a date and time — the data model is ready; the affordance lands in a future release.

## Calendar sync on shared trips

- **Recipients can sync now.** A shared-edit trip's calendar-sync button used to be hidden behind `useTripPermission().isOwner`. The gate is now `canEdit`, so anyone with edit access (owner + any edit-share recipient) can push to their own Google or Outlook calendar independently.
- **Per-(trip, user) sync state.** New `trip_user_calendar_syncs` table holds `(tripId, userId, calendarId, segmentEventMap)` per user. Two users syncing the same trip can't clobber each other's event ids — each user's mapping lives on their own row.
- **Migration backfills the owner's existing state** from `trips.calendar_id` + `segments.calendar_event_id` into the new table via `jsonb_object_agg`, with `ON CONFLICT (trip_id, user_id) DO NOTHING` so it's idempotent. Existing sync setups carry over without a re-sync.
- **All calendar-sync routes** read/write keyed by `req.userId` instead of mutating the trip row, and the menu label on every surface (desktop trip-actions, mobile calendar sheet) flips to "Calendar synced (N)" once the **current user** has any segments synced — not the owner's count.

## Auto email-scan robustness

- **Run now** on any schedule from `/settings/account` — fires the same executor the cron tick uses, so you can verify a configuration works without waiting for the next anchored fire-time.
- **Sentry alert when scheduled runs start failing** — every failed run is reported with `email.outcome=failed` + the schedule id + the provider so an operator gets paged before the user notices nothing's happening.
- **Reconnect banner.** When a scheduled-scan provider revokes its refresh token (Google reissues a session, Microsoft mandatory MFA bounces it, etc.), the in-app `ConnectionRevokedBanner` surfaces a one-click reconnect link instead of the schedule silently failing under the hood. Pauses the schedule until the user reconnects.
- **`DEBUG_EMAIL_SCHEDULE=1` Railway debug knob** documents what each tick does (fan-out → per-schedule start/finish → cadence advance → next-run timestamp) so steady-state cron operation is debuggable without spelunking through application code. Failures still go to Sentry + `console.error` regardless.

## Mobile + desktop polish

- **Email-scan review card cleaned up.** The action chip (cycling Add / Merge / Replace / Skip) is gone — it was redundant with the status pill (New / Enrich / Conflict / Duplicate) on the top-right and confusing alongside the checkbox. Checkbox is now the sole add/skip control; the footer button matches desktop's "Add N segments" wording. Same treatment on the `/m/share` PWA share-target review card. Toggling a Duplicate's checkbox promotes the action so the apply call doesn't silently drop it.
- **Trip header stops rendering two `…` menus** on shared editor trips. "Leave trip" folded into the main `TripActionsMenu` for non-owner editors; the standalone `LeaveTripMenu` is now reserved for read-only viewers who have nowhere else to put the affordance.
- **`Account` → `Settings`** on the user menu (desktop + mobile) and the destination page H1. Better reflects the catch-all settings surface (theme, notifications, connections, delete account, scheduled scans, …).
- **`EditableTitle` + trip-picker `<select>` overflow** fixed on narrow viewports — both lacked `min-w-0`, so the edit-mode input box and the trip-picker dropdown extended past the right edge on 320–375px screens.
- **Calendar-sync info dialog** no longer flashes a pre-loaded description from a stale fetch before the current trip's state lands.
- **"Tap to confirm" review sheet on mobile** updates immediately when a segment is confirmed instead of waiting for the next React Query refetch — matches the optimistic-mutation conventions used everywhere else in the app.
- **Page-shell padding standardized** across home / trip / account on the web — the previous mix of `p-4 sm:p-8` and ad-hoc values caused inconsistent left-margins between adjacent surfaces.

## Sign-in + trust

OAuth and session-recovery improvements:

- **Privacy + Terms surfaced in-app** with a Google Limited Use disclosure on the privacy page (sections renumbered to match the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy)). No ads, no model training, no human review without consent; narrow transfer to Anthropic + Supabase. Closes the gaps a Google OAuth verification reviewer would flag.
- **OAuth sign-in buttons** repainted to match Google + Microsoft's published branding specs — full-colour Google "G," approved container colours, Microsoft logo on a white-on-cyan layout that matches the identity-platform reference. Required for OAuth verification on both providers.
- **Recovery from broken Supabase sessions.** Stale `refresh_token` exchanges that previously left the user stuck in a "signed in but every request 401s" loop now surface the exchange error explicitly and route the user back to sign-in.

## Under the hood

- **Drizzle migration 0007** (`places.sql`) adds the per-user places table with RLS following the established pattern.
- **Drizzle migration 0008** (`per_user_calendar_sync.sql`) adds the per-(trip, user) calendar sync table with backfill from the legacy single-user shape.
- **`Trip.schemaVersion`** bumps from 2 → 3 to gate the `places` backfill; `migrateTrip` handles both v1 → v2 history backfill and v2 → v3 places initialisation.
- **CSP `connect-src` widened** to cover Sentry's regional ingest hosts (`*.sentry.io`), unblocking client-side error reporting after Sentry moved customers off the global endpoint.
- **Server log noise reduction** — the misleading "shared route registry miss" log no longer fires for the (very common) anonymous-link case it was meant to flag.
- **Tests grew from 967 → 1052** across 66 test suites — new coverage for the places CRUD + RLS path, the per-user calendar-sync routes + migration, the scheduled-scan Run-now + reconnect banner flows, and the mobile review-card promote-action behaviour.

## Thanks

Two big features (Places + per-user calendar sync), a fistful of scheduled-scan safety nets, and a long-overdue mobile review-card rewrite. Onward to 1.5.x.

---

# itinly v1.2.0

Schedule a scan once and let itinly check your inbox on its own. Send a confirmation straight from any iOS or Android share sheet without going through Gmail at all. Cruises and car rentals get their own multi-day bands on the timeline. The segment add/edit form trims down to its essentials, and a long list of accessibility, parity, and parsing fixes round out the release.

## Auto email-scan scheduler

- **Recurring scans** on a daily or weekly cadence — pick a folder or label per provider, anchor on a specific time of day (and day-of-week, for weekly), and itinly polls the mailbox on its own.
- **Multiple schedules per user** — one per (provider × folder × cadence) tuple, so a personal Gmail `Travel/` label and a work Outlook folder can run independently on different rhythms.
- **Include sub-folders / sub-labels** — a single "Travel" pick optionally fans out to every descendant (`Travel/Hotels`, `Travel/Flights/Confirmed`, …) so you don't have to enumerate them.
- **Findings land in the same review queue** as a manual scan — nothing is auto-applied, so a scheduled scan can't silently put a misparsed booking on a real trip.
- **Push notification + in-app banner** when a scheduled scan turns up something new, deep-linking straight to the review step on either desktop or mobile.
- **Pause / resume / edit / delete** each schedule from `/settings/account`, with a "Recent runs" history dialog (last 50 per schedule).
- **Backed by Supabase pg_cron + pg_net** firing a shared-secret-guarded tick endpoint; per-user row-level security on the new tables.

## PWA polish

- **"Send to itinly" share target** — pick itinly from any iOS or Android share sheet and the shared text / URL / page title goes straight into the parser. Forwarded confirmations from non-Gmail mailboxes work without leaving Mail.
- **"Create trip" app-icon shortcut** — long-press the installed PWA icon (Android) or right-click it (desktop) to jump straight into a new-trip sheet.
- **App-icon badge** on the installed PWA — incoming push notifications bump a numeric badge on the icon (Chromium / Edge / iOS 16.4+ Safari); cleared when you bring the app forward or tap the notification.

## Timeline + segment polish

- **Cruises render as multi-day bands on the Lodging lane** instead of a single-day pill under Activities — same visual treatment as a hotel block, but with the ship name + 🚢 + duration.
- **Car rentals get their own multi-day bands** on the Transport lane, packed onto the same row as the per-day flight / train / transfer pills so the rental window is visible at a glance.
- **Overlapping lodging bars no longer disappear** — hotels and cruises that overlap (e.g. a hotel on embarkation day plus the cruise that picks up from there) pack onto separate tracks instead of one bar silently clobbering the other.
- **Richer car rental titles** like "Hertz - Lihue", with pickup / dropoff cities and times in the calendar event description; the all-day event spans through the dropoff date inclusive.
- **Dedicated `shipName` field on cruises** — extracted automatically by the email parser, used in the timeline pill and calendar event title; ports of call render in the calendar description.
- **Multi-night hotels show "Still at … Night N of M"** on every day in between — the middle days previously looked empty even when you were sitting in the same hotel.
- **Overnight flights carry a `+1` pill** when the segment crosses midnight (departs 23:00, lands 06:30 next day), so you can tell at a glance whether the row spans two calendar days.
- **Past trips get a one-tap "Mark completed" pill** on the trip header — trips with an end date in the past used to stay stuck on "Planning" forever unless you remembered to advance the status manually.
- **Cost displays always show 2 decimals** (`288.40` instead of `288.4`).

## Cleaner segment form

- **"More options" disclosure** at the bottom of the add/edit form gathers everything past the core booking fields — cabin class, baggage info, address, phone, breakfast included, free-form details, plus Cost and Confirmation # — into one collapsible section.
- **"N filled" hint** on the disclosure header so a rich parsed booking still telegraphs how much sits behind the fold without auto-expanding.
- **Whole desktop segment cards are clickable** to open the edit dialog (the pencil icon stays for discoverability); Enter / Space on a focused row works the same.
- **Clearing the cost field now persists** — previously the empty value silently no-op'd and the old cost stayed put.

## Email parsing

- **Prefers the plain-text part on noisy multipart confirmations** when the HTML alternative is dominated by marketing copy and image alt text. A Marriott Vacation Club receipt that previously parsed as "no travel content" now produces the right hotel + dates + total.
- **No-travel-content emails no longer report to Sentry** — promotional mail that Claude correctly skipped was creating false-positive operator alerts.

## Accessibility + parity pass

- **Screen-reader labels on icon-only buttons** — trip-card rename save/cancel, trip-card overflow menu, scheduled-scan row Pause / Edit / Delete, to-do panel add/cancel toggle, EditableCity save/cancel, share-link "ready" announcement.
- **Escape cancels EditableCity** to match the rest of the inline editors.
- **Segment row actions reveal on keyboard focus** (Edit / Confirm / Delete + the city-edit pencil) instead of being hover-only.
- **Empty days surface "Add the first activity" CTA** on desktop instead of a flat "No activities planned" placeholder.
- **Mobile to-do detail sheet renders a Markdown preview** under the Notes textarea, matching the desktop edit-todo dialog.
- **Dialog inputs stop clipping the focus ring** on the left (edit-todo, add/edit segment, html-import, suggest-meals).
- **Visible focus rings on `/login` provider buttons** so keyboard users can see which one they're on; the wordmark above is skipped on tab so the first stop is the primary CTA.
- **Mobile "More" menu now exposes the four Export options** (Markdown / OneNote / PDF / iCal) that desktop has had — previously mobile users had no export affordance at all.
- **Mobile trip header gets the click-to-cycle status pill** that desktop has had — view-only contributors see a static badge.
- **Segment delete reachable from the Edit dialog footer**, not only from the hover-only desktop row action.
- **Date pickers clamp to the trip's date range** (and to the segment's own start for end-dates) so out-of-range picks are blocked client-side instead of bouncing off a 400.
- **Share dialog drops every "Gmail" mention** — Outlook contacts have been first-class on the server for a while; the copy lagged.
- **Schedule editor stores correct UTC during DST** — a 9:15 AM PDT pick now writes 16:15 UTC, not 17:15.
- **Shrinking a trip's date range over existing segments** pops a confirm dialog listing the segments that would be destroyed instead of silently deleting them on save.
- **Branded 404 page** (app logo + "We can't find that page" + "Back to itinly" CTA) replaces Next.js's bare 404 for everything that doesn't resolve.

## Trust and polish

- **RLS on every `email_scan_*` table** captured in migration 0004 — idempotent and guarded for vanilla Postgres so CI integration tests still pass on a non-Supabase container.
- **`/trips` is auth-gated** like every other authenticated route — previously you could land on the trip-detail shell unauthenticated. `/m/trip` was already gated.
- **`/settings` and `/m/settings`** now redirect to their `/account` children instead of falling through to a bare Next.js 404.
- **`/trips` and `/m/trip` with no `id`** redirect to the trip list instead of rendering a red "No trip selected." placeholder that looked like a hard error.
- **Mobile trip map renders the desktop empty state** ("No mappable locations yet…") when a trip has no geocodable segments — previously the inline map defaulted to Tokyo on US-only trips.
- **Scan emails dialog no longer sticks on "Connect an email account"** when the `/connections` fetch was still in flight at dialog-open time. The race made a fresh Outlook link look like it hadn't taken.
- **Calendar-sync "Choose a calendar" copy** renders the provider name with the right spacing ("Pick which Outlook Calendar should receive…") instead of the squashed "outlook calendarshould".
- **React #418 hydration error on `/shared/<token>`** (and `/m/shared/<token>`, including the not-found branch) is gone — the public share view defers its real tree until after mount.
- **React Query localStorage cache is wiped on sign-out** so the next user of the same browser can't read the previous user's serialized trip data via DevTools.
- **Routine `[auth] supabase token not used …` log gated behind `DEBUG_AUTH=1`** so steady-state Railway logs aren't drowned by Supabase JWT expiry / legacy Google access-token coexistence noise.
- **Trip-card rename input auto-focuses** when it appears.
- **Stale service workers unregister in dev mode** so a cached `/m` shell from a prior session doesn't masquerade as the live build.
- **Mobile / desktop parity** in costs editing, share-link error surfacing, and share-not-found copy / CTAs.
- **`/welcome` shows the in-page section anchors on mobile** ("How it works" / "Features") instead of hiding the nav under 640px.
- **Privacy Policy mentions Outlook** alongside Gmail — the page was the last surface still suggesting we only read Gmail.

## Privacy + security audit

- **SSRF defense on push subscriptions** — `pushSubscriptionSchema` rejects `http://`, IP literals, `localhost`, `.local`, and `0.0.0.0` URLs so a subscription endpoint can't be used to probe internal infrastructure.
- **Rate limiters now actually attribute per-client** — `app.set('trust proxy', n)` (driven by the new `TRUST_PROXY_HOPS` env var) means the auth / share-link / calendar limiters bucket by real client IP instead of the single platform-proxy IP every request used to land on.
- **Body-size caps on every JSON / text route** to refuse oversized payloads at the edge instead of letting them buffer into memory. Covered by a new `app-body-limits.test.ts` suite.
- **Sentry breadcrumb + event scrubbing** keeps tokens, emails, and trip text out of error reports — useful both for compliance and for keeping reports actionable instead of dominated by user-data noise.
- **CSP `connect-src` allows the regional Sentry ingest hosts** (`*.ingest.us.sentry.io`, `*.ingest.de.sentry.io`) so frontend errors actually reach the dashboard. Previously the policy only listed `*.ingest.sentry.io`, which is a different domain, so every browser-side envelope POST was silently blocked by the page's own CSP.

## Under the hood

- **Drizzle migrations 0003 – 0006** land the schedules + runs tables, RLS policies, the `include_sublabels` flag, and the time-of-day / day-of-week anchor columns.
- **`ts-node` is now an explicit devDependency** on `server` so a fresh install doesn't fail the migration runner.
- **Shared `expandLabelFilters` helper** keeps the manual `/emails/scan` route and the scheduled executor in agreement on how to expand a parent label/folder into its descendants.
- **`packIntoTracks` helper** centralises the timeline's overlap-aware lane packing for hotels, cruises, and rentals.
- **SSRF-guarded URL fetch** on the new `/emails/import-shared` endpoint — http(s) only, blocks loopback / RFC1918 / link-local / cloud-metadata hosts, 10s timeout, 1 MB cap, content-type filter.
- **Tests grew from 948 → 1036** — new server coverage for schedules CRUD, the cron tick, share-target routes, plain-text-preference parsing, the cost-clear contract, body-size caps, Sentry PII scrubbing, and the trust-proxy + rate-limit attribution flow.

## Thanks

Schedule one scan; never look at a confirmation email again. Onward to 1.2.x.

---

# itinly v1.1.0

The 1.1 release is mostly **plumbing under the floorboards** — but the floorboards are now sturdy enough to support Outlook + Microsoft accounts as first-class citizens alongside Google. Sign in with either provider, scan either inbox, sync to either calendar, and link both to the same account if you want to mix them.

## Multi-provider, end to end

- **Sign in with Microsoft or Google** via Supabase Auth. Both flows force the account picker so you never get silently signed in as the wrong identity.
- **Outlook email scan** alongside Gmail — point at a Mail folder (or nested folder like `Inbox > Travel`), the same Claude parser pulls flights, hotels, and reservations out. Inbox-only or all-mail toggle on both sides.
- **Outlook Calendar sync** alongside Google Calendar — push segments, all-day hotel blocks, IANA-typed flight events, and re-sync / unsync, with parity across desktop and mobile.
- **Link multiple accounts** on `/settings/account` — one Google + one Microsoft identity, with separate Mail + Calendar capability rows per provider. Disconnect cascades cleanly: unlinking a sign-in identity also removes its Mail/Calendar rows after an "are you sure" confirm.
- **Inline provider picker** on calendar + email sync dialogs when you've connected more than one — defaults to your most-recently-used and remembers per-feature.

## Backend rebuilt on Supabase

The product looks the same; underneath, it's a different system.

- **Storage moved from Google Drive to Supabase Postgres.** Trips, segments, todos, history, share-link metadata, push subscriptions, and OAuth refresh tokens now live in row-level-security-gated Postgres tables — not in a per-user Drive folder.
- **Token refresh on the server** — short-lived access tokens for Gmail, Microsoft Graph, and both calendars are minted from encrypted refresh tokens on demand, so a long-tabbed-open session doesn't fall over silently.
- **`InvalidAuthError`** as a typed signal across every connector — a revoked-at-Google or scope-stripped token surfaces a specific 4xx that the UI maps to the right reconnect screen, not a generic 500.
- **Storage + connector contract tests** — `SupabaseStorage`, `InMemoryStorage`, `GoogleCalendarConnector`, `MicrosoftCalendarConnector`, `GmailEmailConnector`, and `MicrosoftEmailConnector` all run the same shared test suites, so the two providers and the two storage backends can't drift apart.

## Email scan polish

- **Live progress** — "Found N emails → Parsing X of M" as the scan runs, instead of a single spinner.
- **Multi-trip auto-clustering** on desktop — scanning an inbox that spans several trips now groups proposals by destination/dates instead of dumping a flat list.
- **Better placeholder handling** — TBD / open-date items are skipped silently instead of producing zero-day "trips".
- **Layover-aware titles** — a SFO → NRT → BKK booking proposes "Bangkok", not "Tokyo".
- **Provider + account stored on each parsed email** so re-scans don't double-process the same thread across accounts.
- **Per-folder Outlook listing** including nested folders, so `Inbox > Travel > 2026` is reachable.
- **Anthropic 429 + Microsoft `MailboxConcurrency` retry** so a transient upstream blip doesn't fail the whole scan.

## Calendar sync polish

- **Provider-aware dialogs** that survive the dropdown-menu closing, no overlap, no mid-flow remount.
- **Orphaned-event reuse** on Outlook — if a calendar event lost its segment link, the next sync rebinds instead of duplicating.
- **Time-zone correctness** verified by wire-format tests: flights carry per-endpoint IANA zones, hotels stay all-day, update-resync preserves the event's existing extended properties.

## Mobile

- **Microsoft + Outlook everywhere** — mobile scan sheet, mobile calendar sync sheet, and the account-settings panel all carry the same multi-provider affordances as desktop.
- **Email-scan sheet** surfaces partial-results banners and stale-token recovery as step transitions, not silent failures.

## Trust and polish

- **Account settings page** at `/settings/account` — see linked identities + capability rows, with primary-email sort and live cross-panel state refresh.
- **Initials avatar fallback** for accounts without a provider photo; Microsoft Graph photo support added for Microsoft sign-in.
- **Diagnostic logging gated behind `DEBUG_EMAIL_SCAN` / `DEBUG_CONNECTIONS` / `DEBUG_CALENDAR`** — production Railway logs are quiet by default; real anomalies still always surface.
- **Hardened token writes** — the server now rejects a Google-shaped token written to a Microsoft row (and vice versa) instead of silently corrupting the connection.

## Under the hood

- **Workspace packages renamed** from `@travel-app/*` → `@itinly/*` (shared, api-client, server, web) with a one-shot localStorage key migration so existing browser state copies forward.
- **Node ≥ 22.13** required (pnpm 11's loader depends on `node:sqlite`).
- **Vercel build config** is now in a checked-in `vercel.json` instead of the dashboard UI.
- **`pnpm update-test-count`** keeps the README test count fresh; `pnpm check-test-count` runs in CI so it can't drift.
- **`server/.env.example` audited + split** — frontend-only `NEXT_PUBLIC_*` vars moved to `apps/web/.env.example`, the long-dead `STORAGE_BACKEND=drive` and `STORAGE_POSTGRES_USERS` paths removed.
- **DriveStorage path fully removed** (Phase 6 of the backend-migration plan) — `mode: "drive"`, the per-user Drive folder layout, and the partial Drive → Postgres importer are all gone from the tree.

## Thanks

The Drive era was good; the Postgres era is better. Onward.

---

# itinly v1.0.0

A year of work, dozens of releases, and a few hundred PRs later — itinly hits **1.0**. Sign in with Google, point it at a Gmail label, and get a clean day-by-day itinerary back in seconds. Your data lives in your own Google Drive, the mobile site installs as a PWA and reads offline, and you can sync the whole trip to Google Calendar with one tap.

## Plan a trip

- **Day-by-day view** with inline segment editing, per-segment costs, and confirmation codes
- **Timeline view** — Hipmunk-style Gantt grid with swimlane / chronological toggle, hotels rendered as spanning bars, prints cleanly
- **Map view** — hotels, dining, activities, and transport endpoints as pins on Google Maps; KML export for Google My Maps
- **Flight endpoints by IATA** — typeahead over 1,178 commercial airports (search by code, city, name, or alias); auto-fills titles like `JFK → NRT (JL 5)`
- **Embedded costs + dedicated Costs tab**; categorized **TODO** tracking (meals / activities / research / logistics)

## Auto-extract from email

- **Gmail scan** — point at a label, Claude parses confirmations into flights, hotels, restaurants, transport
- **Email file import** — paste or upload an `.html` / `.eml` for non-Gmail users
- **XLSX import** — one-shot import a complete trip from a OneNote-exported workbook (auto-detects column layouts, attaches Costs sheet entries to lodging segments)

## Share, sync, export

- **Per-trip share links** with configurable visibility (costs, TODOs)
- **Auto-share rules** — share every existing and future trip with someone in one tap
- **Google Calendar sync** — push segments to any writable calendar; hotels and car rentals become all-day events; flights and trains carry per-city IANA time zones; re-sync updates, unsync removes (with a choice to delete or just unlink); available on desktop **and** mobile
- **Export** as Markdown, OneNote-compatible HTML, PDF, or **iCal (.ics)** with VTIMEZONE blocks for correct DST in Outlook and overnight-flight handling

## Mobile (`/m`)

- End-to-end planning on mobile — create trips, edit metadata, add / edit / delete segments, edit day cities
- **Mobile email scan sheet** — Gmail → Claude → review → apply, with proposals for new trips when segments don't match an existing trip
- **Map view** and **timeline view** with rotation support
- **Installable PWA** — add to home screen on Android / iOS, launch standalone, read previously-loaded trips offline (mobile trip list dims trips not loaded on this device when offline)
- **Calendar sync** and **share** parity with desktop

## Trust and polish

- **Trip history (audit log)** — every change recorded in an append-only History tab (segments added / edited / deleted, todos checked, dates rolled, day cities edited, field-level diffs, shares created / revoked, XLSX or email-scan imports). Reverse-chrono, grouped by day, capped at 500 entries per trip. Available to owners and contributors.
- **Dark mode** — Light / Dark / System toggle on desktop + mobile, follows OS preference, persists across sessions
- **Demo mode** at [itinly.app/?demo=true](https://itinly.app/?demo=true) — try it without signing in
- **In-app confirm dialogs** (no more native `window.confirm`); first-time onboarding hints; dismissible intro tour on first sign-in
- **Optimistic mutations + Sonner toasts** on every user-triggered action
- **Locked brand palette** with WCAG AA-verified contrast across all token pairings

## Under the hood

- Next.js 15 + React 19 + TailwindCSS 4 + ShadCN UI on the frontend
- Express 5 + TypeScript on the backend; storage abstraction with Google Drive in production
- Claude API (`claude-sonnet-4-6`) for email parsing
- pnpm 10 monorepo orchestrated by Turborepo
- Google OAuth (auth-code + PKCE), with Gmail split onto a separate OAuth client to keep the primary client off CASA review
- Sentry on both web and server; per-user / per-trip log tagging on email-scan, calendar-sync, and trip routes
- Per-request CSP nonces, rate-limited auth + shared routes, pinned `Access-Control-Allow-Origin`
- Hosted on Vercel (web) + Railway (API) + Upstash Redis (share tokens) — all on free tiers

## Recent fixes since 0.81.0

- Mobile share supports an optional recipient email ([#236](https://github.com/justmarks/itinly/pull/236))
- Installed PWA rotates with the device; iPad portrait routes to `/m` ([#238](https://github.com/justmarks/itinly/pull/238), [#234](https://github.com/justmarks/itinly/pull/234))
- Mobile landscape timeline expands edge-to-edge; row labels stay on a single line ([#240](https://github.com/justmarks/itinly/pull/240), [#241](https://github.com/justmarks/itinly/pull/241))
- Slash-split city display + date range polish on mobile trip header ([#239](https://github.com/justmarks/itinly/pull/239))
- Auto-share rules + share / trip-list / auth polish ([#247](https://github.com/justmarks/itinly/pull/247))
- Version-bump workflow tolerates commit messages with shell metachars ([#248](https://github.com/justmarks/itinly/pull/248))
- Use Railway's documented `[skip-deploy]` marker on auto-bump commits ([#249](https://github.com/justmarks/itinly/pull/249))

## Thanks

Built on Claude Code with a lot of iteration, a lot of mobile-portrait testing, and an unreasonable number of segment-color decisions. Onward to 1.x.
