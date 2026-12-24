import type { Metadata } from "next";
import Link from "next/link";
import { AppLogo } from "@/components/app-logo";

export const metadata: Metadata = {
  title: "Release notes — itinly",
  description:
    "What's new in itinly. Per-version release notes, latest first.",
};

export default function ReleaseNotesPage(): React.JSX.Element {
  return (
    <main className="min-h-screen px-4 py-10 sm:px-8 sm:py-16">
      <div className="mx-auto max-w-2xl">
        <Link
          href="/"
          className="mb-8 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
        >
          <AppLogo className="h-6 w-6" />
          <span className="font-semibold">itinly</span>
        </Link>

        <article className="space-y-10">
          <header className="space-y-2">
            <h1 className="text-3xl font-bold tracking-tight">Release notes</h1>
            <p className="text-sm text-muted-foreground">
              What&apos;s new in itinly, latest first.
            </p>
          </header>

          <section className="space-y-6">
            <header className="space-y-1">
              <h2 className="text-2xl font-semibold tracking-tight">
                v1.9.0 — Ask Claude about your trips
              </h2>
              <p className="text-sm text-muted-foreground">December 24, 2026</p>
            </header>

            <p>
              <strong>Claude can now read your itineraries.</strong> itinly has
              a read-only connector, so you can ask Claude things like
              &quot;what time is our dinner on Tuesday?&quot; and get the answer
              from your actual trip.
            </p>

            <Subsection title="Claude connector">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>Ask about your trips.</strong> Claude can list your
                  trips and read their itineraries, confirmation codes, saved
                  places, to-dos and costs, including trips shared with you. If
                  a share hides costs or to-dos, they stay hidden from Claude
                  too. (<PrLink number={455} />)
                </li>
                <li>
                  <strong>Read-only.</strong> Claude can&apos;t change anything.
                  Connected apps are refused by itinly&apos;s API and database.
                  (<PrLink number={455} />)
                </li>
                <li>
                  <strong>You approve it first.</strong> Adding the connector
                  asks you to sign in to itinly and choose Allow. (
                  <PrLink number={455} />)
                </li>
              </ul>
            </Subsection>

            <Subsection title="Under the hood">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>New endpoint</strong> <code>/mcp</code>, enabled by the{" "}
                  <code>MCP_PUBLIC_URL</code> setting.
                </li>
                <li>
                  <strong>Migration <code>0011_block_oauth_clients</code></strong>{" "}
                  blocks connected-app tokens from direct database access and
                  ensures row-level security is on for every table.
                </li>
                <li>
                  <strong>Tests:</strong> 1,079 across 69 test suites.
                </li>
              </ul>
            </Subsection>
          </section>

          <section className="space-y-6">
            <header className="space-y-1">
              <h2 className="text-2xl font-semibold tracking-tight">
                v1.8.0 — Lighter saves, durable share previews, one sign-in path
              </h2>
              <p className="text-sm text-muted-foreground">December 17, 2026</p>
            </header>

            <p>
              A behind-the-scenes release that makes itinly lighter on its
              database and simpler to run. <strong>Saving a trip now writes
              only what changed</strong>, so ticking a to-do or editing one
              segment no longer rewrites the whole trip.{" "}
              <strong>Share-link previews live in itinly&apos;s own
              database</strong> instead of a separate Redis service, so they
              survive server restarts. And the <strong>old Google-only sign-in
              is gone</strong>: every account now signs in through the same
              Google or Microsoft flow.
            </p>

            <Subsection title="Faster, lighter saves">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>Only changed rows are written.</strong> Editing a
                  trip used to delete and re-insert every segment, to-do, place
                  and up to 500 history rows on each save. itinly now compares
                  against what&apos;s stored and writes only the rows that
                  changed, were added or were removed. Ticking a to-do writes
                  one row instead of hundreds. (<PrLink number={450} />)
                </li>
                <li>
                  <strong>Email scans stop rewriting their history.</strong>{" "}
                  Every scan, apply, dismiss and scheduled run used to rewrite
                  the full list of processed emails. Those saves now use the
                  same change-only approach. (<PrLink number={450} />)
                </li>
                <li>
                  <strong>Created dates stick.</strong> Segment and to-do
                  creation times are no longer reset on every edit. (<PrLink number={450} />)
                </li>
              </ul>
            </Subsection>

            <Subsection title="Share-link previews">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>Previews survive restarts.</strong> The title and
                  dates shown when you paste a share link into a chat app are
                  now stored in Postgres and served by itinly&apos;s API,
                  instead of an in-memory fallback that reset whenever the
                  server restarted. Links shared before this release show the
                  generic card until they&apos;re re-shared. (<PrLink number={451} />)
                </li>
                <li>
                  <strong>Upstash is no longer used.</strong> The privacy
                  policy and terms list one less data provider (effective
                  December 16, 2026). (<PrLink number={451} />)
                </li>
              </ul>
            </Subsection>

            <Subsection title="Sign-in">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>One sign-in path.</strong> The legacy custom Google
                  sign-in has been removed; Google and Microsoft sign-in both go
                  through Supabase Auth. If you were still signed in the old
                  way, you&apos;ll be signed out once and asked to sign in
                  again. Connecting Gmail for email scans works as before. (<PrLink number={452} />)
                </li>
              </ul>
            </Subsection>

            <Subsection title="Under the hood">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>Migration <code>0010_share_snapshots</code></strong>{" "}
                  adds the <code>share_snapshots</code> table with owner-only
                  row-level security. New public endpoint{" "}
                  <code>GET /api/v1/shared/:token/preview</code> serves
                  previews, rate-limited per IP.
                </li>
                <li>
                  <strong>Removed endpoints:</strong>{" "}
                  <code>POST /auth/google</code>, <code>POST /auth/refresh</code>,{" "}
                  <code>GET /auth/scopes</code>, and <code>GET</code> /{" "}
                  <code>DELETE /auth/google/gmail</code>. The server now refuses
                  to start in Postgres mode without <code>SUPABASE_URL</code>.
                </li>
                <li>
                  <strong>Removed dependency:</strong>{" "}
                  <code>@upstash/redis</code> and the <code>UPSTASH_*</code>{" "}
                  settings.
                </li>
                <li>
                  <strong>Tests:</strong> 1,069 across 68 test suites, plus
                  storage contract cases for partial trip edits that run
                  against both in-memory and Postgres storage.
                </li>
              </ul>
            </Subsection>
          </section>

          <section className="space-y-6">
            <header className="space-y-1">
              <h2 className="text-2xl font-semibold tracking-tight">
                v1.7.1 — Calendar sync leaves invited guests alone, cleared fields stick
              </h2>
              <p className="text-sm text-muted-foreground">December 16, 2026</p>
            </header>

            <p>
              Removing a trip from your calendar no longer cancels plans with
              friends. If you invited people to a synced itinly event,
              <strong> turning off calendar sync or deleting that segment now
              leaves the event in place</strong> on Google Calendar and Outlook,
              instead of deleting it and sending every guest a cancellation.
              Plus <strong>clearing a field in the segment editor now
              sticks</strong>.
            </p>

            <Subsection title="Calendar sync">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>Events with invited guests are left alone.</strong>{" "}
                  Before itinly deletes a synced event, whether you&apos;re
                  turning off calendar sync for a trip or deleting a single
                  segment, it checks who&apos;s on the invite. If you organized
                  the event and invited anyone other than yourself, the event
                  stays on your calendar, since deleting it would cancel it for
                  everyone. Events organized by someone else (an airline or
                  hotel invite) are still removed from your calendar as before.
                  This works for both Google Calendar and Outlook. (<PrLink number={447} />)
                </li>
                <li>
                  <strong>If itinly can&apos;t check, it doesn&apos;t delete.</strong>{" "}
                  When the guest lookup fails, the event counts as a failed
                  removal rather than risk cancelling an invite. (<PrLink number={447} />)
                </li>
              </ul>
            </Subsection>

            <Subsection title="Segment editor">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>Clearing a field sticks.</strong> Emptying a field
                  like Address, venue, URL, confirmation code, times or seats
                  used to be ignored, and the old value came back on the next
                  refresh. Cleared fields are now saved as empty on desktop and
                  mobile. This went out as a hotfix shortly after v1.7.0. (<PrLink number={446} />)
                </li>
              </ul>
            </Subsection>

            <Subsection title="Under the hood">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>The unsync response reports kept events.</strong>{" "}
                  <code>DELETE /trips/:id/calendar/sync</code> returns a{" "}
                  <code>kept</code> count alongside <code>removed</code> and{" "}
                  <code>failed</code> when events were left in place.
                </li>
                <li>
                  <strong>Tests grew to 1,115</strong> across 68 test suites,
                  with new coverage for leaving invited-guest events on Outlook.
                </li>
              </ul>
            </Subsection>
          </section>

          <section className="space-y-6">
            <header className="space-y-1">
              <h2 className="text-2xl font-semibold tracking-tight">
                v1.7.0 — Pick your cover photo, smarter automatic photos, photos load again
              </h2>
              <p className="text-sm text-muted-foreground">October 3, 2026</p>
            </header>

            <p>
              Trip cards get the picture right. 
              <strong>Pick your own cover photo</strong> — any city or
              attraction, like &ldquo;Alhambra&rdquo; or &ldquo;Sagrada
              Família&rdquo; — from the trip card menu on desktop or 
              <strong>Edit trip</strong> on mobile, with a live preview. When
              you leave it on automatic, 
              <strong>the trip title now steers the pick</strong>: &ldquo;Spain
              December 2026&rdquo; shows a Spanish city even if a London
              stopover has more days. And <strong>trip photos load again</strong> 
              — Wikipedia moved its thumbnails to a new host that itinly was
              blocking, so cards had been showing a broken image or a plain
              gradient. Plus email scans read the 
              <strong>HTML body when the plain-text part is a stub</strong>,
              restaurant confirmations keep their 
              <strong>cancellation policy</strong>, and a crash that blanked the
              app in privacy-hardened browsers is fixed.
            </p>

            <Subsection title="Trip cover photos">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>Choose the cover photo.</strong> A trip&apos;s card
                  photo can now be any city or attraction you name —
                  &ldquo;Alhambra&rdquo;, &ldquo;Granada&rdquo;,
                  &ldquo;Skógafoss&rdquo;. On desktop it&apos;s 
                  <strong>Change cover photo…</strong> in the trip card&apos;s ⋯
                  menu (and the trip page&apos;s ⋯ menu); on mobile it&apos;s the 
                  <strong>Cover photo</strong> field in <strong>Edit trip</strong>.
                  A live preview shows the photo before you save, empty means
                  automatic (and the preview shows what automatic picks), and
                  &ldquo;Use automatic&rdquo; clears your choice. Attractions
                  borrow the trip&apos;s country for the flag, so
                  &ldquo;Alhambra&rdquo; on a Spain trip still shows 🇪🇸. Add a
                  country to disambiguate — &ldquo;Granada, Nicaragua&rdquo;
                  finds the Nicaraguan city. (<PrLink number={442} />)
                </li>
                <li>
                  <strong>The title steers the automatic pick.</strong> When the
                  trip title names a country or one of the trip&apos;s cities,
                  only those cities compete for the card — &ldquo;Spain December
                  2026&rdquo; picks Madrid over a longer London stopover.
                  Informal names work too (UK, England, USA, Holland). Titles
                  that name nothing recognisable behave exactly as before. (
                  <PrLink number={442} />)
                </li>
                <li>
                  <strong>More flags.</strong> Cities outside the built-in list
                  now get their country from the airport dataset — San Juan
                  resolves to Puerto Rico 🇵🇷. Names shared by airports in
                  several countries (Valencia in Spain and Venezuela) are
                  skipped rather than guessed. (<PrLink number={441} />)
                </li>
              </ul>
            </Subsection>

            <Subsection title="Trip photos load again">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>Wikipedia&apos;s new image host is allowed.</strong> 
                  Wikipedia began serving thumbnails from 
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">thumb.wikimedia.org</code> instead of 
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">upload.wikimedia.org</code>, and itinly&apos;s
                  content-security policy blocked every one — on every browser.
                  The new host is allowed in the policy, the service
                  worker&apos;s image cache, and the photo proxy. (
                  <PrLink number={444} />)
                </li>
                <li>
                  <strong>Photos load through itinly&apos;s own domain.</strong> 
                  A new <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">/api/wiki-image</code> route fetches the
                  thumbnail server-side and serves it same-origin, so
                  cross-origin rules, the offline cache, and Wikimedia
                  throttling of shared connections (e.g. iCloud Private Relay)
                  can&apos;t block it. The browser falls back to loading
                  Wikimedia directly, then to the gradient. The route only
                  accepts Wikimedia image URLs, refuses redirects and
                  non-images, caps size at 5 MB, and caches successes at the
                  CDN. (<PrLink number={442} />)
                </li>
                <li>
                  <strong>No more broken-image icons.</strong> A photo that
                  can&apos;t load now leaves the card&apos;s colour gradient
                  instead of the browser&apos;s broken-image glyph plus a
                  duplicated title. Thumbnails are requested at Wikimedia&apos;s
                  standard sizes. (<PrLink number={441} />)
                </li>
              </ul>
            </Subsection>

            <Subsection title="Email scanning">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>HTML body when the plain text is a stub.</strong> Some
                  confirmations (TheFork / Mailjet, museum tickets) ship a
                  plain-text part that&apos;s just the subject line or
                  boilerplate without the booking lines, so they parsed as
                  &ldquo;no travel content&rdquo;. Gmail scans and EML imports
                  now compare the plain-text and HTML parts and use the one with
                  the booking details. (<PrLink number={443} />)
                </li>
                <li>
                  <strong>Restaurant cancellation policies are kept.</strong> 
                  &ldquo;Cancel 24h in advance&rdquo; or &ldquo;No-shows charged
                  $50/person&rdquo; now lands in the segment&apos;s Details
                  field, even when the confirmation quotes no price. (
                  <PrLink number={439} />)
                </li>
                <li>
                  <strong>Reconnect when the email connection times out.</strong> 
                  A desktop scan that times out talking to your mailbox now
                  offers a one-click reconnect instead of a dead end. (
                  <PrLink number={438} />)
                </li>
              </ul>
            </Subsection>

            <Subsection title="Reliability">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>Privacy-hardened browsers no longer crash the
                  app.</strong> Brave, Firefox with resist-fingerprinting, and
                  some privacy extensions make canvas reads return nothing,
                  which crashed the country-flag polyfill and blanked the whole
                  app. The polyfill failure is now caught — flags fall back to
                  country-code letters. (<PrLink number={440} />)
                </li>
              </ul>
            </Subsection>

            <Subsection title="Under the hood">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>Migration 
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">0009_trip_cover_location</code></strong> adds a
                  nullable <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">trips.cover_location</code> column —
                  metadata-only, existing trips stay automatic.
                </li>
                <li>
                  <strong>Tests grew to 1,110</strong> across 68 test suites —
                  new coverage for the title hint, cover-location override,
                  airport-dataset country fallback, plain-text vs. HTML body
                  selection, and the cover-location route + storage round-trip.
                </li>
              </ul>
            </Subsection>
          </section>

          <section className="space-y-6">
            <header className="space-y-1">
              <h2 className="text-2xl font-semibold tracking-tight">
                v1.6.0 — Confirmation numbers combined, details that stick, wider label scans
              </h2>
              <p className="text-sm text-muted-foreground">September 7, 2026</p>
            </header>

            <p>
              Booking confirmations that arrive as several emails now collapse
              into one segment that keeps{" "}
              <strong>every confirmation number</strong> — book two rooms at the
              same hotel or three seats on the same flight as separate
              reservations, and the merged segment lists all the codes
              comma-separated, the same way it already combined seat
              assignments. The segment <strong>Details</strong> field now{" "}
              <strong>saves even when you don&apos;t enter a price</strong> — a
              flight note like &ldquo;Premium Economy, 2 checked bags&rdquo; no
              longer vanishes on save just because the cost was left blank. And{" "}
              <strong>label-scoped Gmail scans stop hiding older bookings</strong>
              : scanning a label now returns every matching email regardless of
              age.
            </p>

            <Subsection title="Smarter email scanning">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>Confirmation numbers combine across duplicate
                  emails.</strong> When multiple emails describe the same
                  booking with different confirmation numbers — two rooms at one
                  hotel for the same nights, three tickets on the same flight —
                  itinly merges them into a single segment and combines all the
                  confirmation codes into one comma-separated value (deduped),
                  mirroring how it already merged multiple seat assignments.
                  Hotels group by venue + check-in / check-out; flights group by
                  route + date. (<PrLink number={435} />)
                </li>
                <li>
                  <strong>Label scans no longer skip anything older than a
                  year.</strong> A label-scoped Gmail scan previously applied a
                  365-day age filter that silently excluded older confirmations
                  in the label. Scanning a label now surfaces every booking in
                  it, however old. (<PrLink number={434} />)
                </li>
              </ul>
            </Subsection>

            <Subsection title="Segment editor">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>The Details field persists without a price.</strong>{" "}
                  The free-form Details note is stored alongside a segment&apos;s
                  cost, and the form used to drop it unless you also filled in an
                  amount — so a flight&apos;s baggage / cabin note typed without a
                  fare was lost on save. Details now save on their own; a note
                  without a price shows as a plain &ldquo;Details&rdquo; line (no
                  misleading &ldquo;$0.00&rdquo;) and doesn&apos;t clutter the
                  Costs tab or exports with a zero-dollar row. (<PrLink number={436} />)
                </li>
              </ul>
            </Subsection>

            <Subsection title="Under the hood">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>Vercel skip-ci marker matches the commit
                  subject.</strong> The{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    [skip ci]
                  </code>{" "}
                  deploy-skip check now reads the commit subject line rather than
                  the full body, so back-merges and no-op chores skip Vercel as
                  intended. (<PrLink number={433} />)
                </li>
                <li>
                  <strong>Tests grew to 1,082</strong> across 67 test suites —
                  new coverage for the cross-email confirmation-code merge, the
                  hotel / flight dedup keys, and the details-only cost
                  persistence + aggregation exclusion.
                </li>
              </ul>
            </Subsection>
          </section>

          <section className="space-y-6">
            <header className="space-y-1">
              <h2 className="text-2xl font-semibold tracking-tight">
                v1.5.0 — Smarter segment editor, 3× faster scans, self-advancing trips
              </h2>
              <p className="text-sm text-muted-foreground">July 23, 2026</p>
            </header>

            <p>
              The segment editor got smart:{" "}
              <strong>flights and transfers auto-title themselves</strong>{" "}
              (<code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                JFK → NRT (JL 5)
              </code>), the{" "}
              <strong>airport typeahead searches 1,178 airports</strong> by
              code, city, name, or alias, the departure / arrival{" "}
              <strong>city auto-fills from the airport you pick</strong>, and
              edits <strong>save on blur</strong> instead of forcing a Save
              click. Email scanning is <strong>~3× faster</strong> — emails now
              parse in parallel batches — and the parser{" "}
              <strong>skips marketing blasts and pre-trip reminder emails</strong>{" "}
              that used to produce junk segments.{" "}
              <strong>Trips advance their own status</strong> as their dates
              arrive (planning → active → completed). Plus PDF exports can now
              omit costs, the mobile map stops flashing Japan while it
              geocodes, and a Deno-based crawler that was flooding Sentry with
              unactionable errors is filtered out.
            </p>

            <Subsection title="Smarter segment editor">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>Auto-titles.</strong> Leave the title blank and itinly
                  derives one from the segment&apos;s own fields — flights
                  become{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    DEP → ARR (Carrier RouteCode)
                  </code>{" "}
                  once both airports are set, and ground transport gets sensible
                  defaults. Titles you type by hand are always respected; only
                  auto-generated ones re-derive.
                </li>
                <li>
                  <strong>Airport typeahead everywhere.</strong> The departure /
                  arrival fields search a bundled catalogue of{" "}
                  <strong>1,178 commercial airports</strong> by IATA code, city,
                  airport name, or alias (so &ldquo;Tokyo&rdquo; finds{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    NRT
                  </code>).
                </li>
                <li>
                  <strong>City auto-fill.</strong> Picking an airport fills in
                  the matching city automatically, so map pins and day-city
                  grouping get the right location without a second lookup.
                </li>
                <li>
                  <strong>Blur-to-save.</strong> Segment fields persist when you
                  tab or click away instead of requiring an explicit Save press.
                </li>
                <li>
                  <strong>Baggage field dropped</strong> from the flight form,
                  and corrected placeholders for car-service and other-transport
                  segments.
                </li>
              </ul>
            </Subsection>

            <Subsection title="Faster, cleaner email scanning">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>Parallel parsing (~3× faster).</strong> The scan
                  pipeline parses emails in concurrent batches of three instead
                  of one-at-a-time. A twelve-email inbox drops from roughly 54s
                  to ~18s, well within Anthropic&apos;s rate limits.
                </li>
                <li>
                  <strong>Marketing + reminder emails skipped.</strong> The
                  parser now recognises promotional venue blasts and airline /
                  hotel &ldquo;your trip is coming up&rdquo; reminders and skips
                  them, instead of hallucinating segments out of content with no
                  booking in it.
                </li>
                <li>
                  <strong>Skip emails during review</strong> — skip individual
                  emails, or &ldquo;Skip all&rdquo; when nothing&apos;s worth
                  adding, before applying.
                </li>
                <li>
                  <strong>Atomic dismiss</strong> fixes the staggered banner
                  flicker where the pending count lagged behind the list, and
                  the mobile scan sheet no longer scrolls past the day&apos;s
                  content.
                </li>
              </ul>
            </Subsection>

            <Subsection title="Trips that keep themselves current">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>Automatic status transitions.</strong> A trip&apos;s
                  status now derives from its dates on load:{" "}
                  <strong>planning</strong> before the start date,{" "}
                  <strong>active</strong> once it&apos;s underway,{" "}
                  <strong>completed</strong> after the end date. Cancelled trips
                  stay cancelled. Transitions persist lazily in the background,
                  so the Now / Upcoming / Past buckets stay accurate without
                  anyone touching a status dropdown.
                </li>
              </ul>
            </Subsection>

            <Subsection title="Exports + maps">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>Cost-free PDF exports.</strong> PDF export can now omit
                  per-segment costs and the cost summary — handy for sharing an
                  itinerary with someone who doesn&apos;t need to see what you
                  paid.
                </li>
                <li>
                  <strong>Mobile map stops flashing Japan.</strong> The
                  full-screen mobile map no longer renders a default Japan
                  viewport while it geocodes the trip&apos;s real locations, and
                  falls back to the segment&apos;s city when precise coordinates
                  aren&apos;t available yet.
                </li>
              </ul>
            </Subsection>

            <Subsection title="Reliability + under the hood">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>Sentry bot-noise filter.</strong> A Deno-based crawler
                  executing client JS on{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    /login
                  </code>{" "}
                  was generating unrecoverable errors in a runtime that
                  can&apos;t stream{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    fetch
                  </code>{" "}
                  responses. The browser Sentry client now drops events from any
                  such runtime, and the Service Worker registration path is
                  hardened against a{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    register()
                  </code>{" "}
                  that resolves to{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    undefined
                  </code>.
                </li>
                <li>
                  <strong>Release-PR-only version bumps.</strong> The in-app
                  version is bumped inside the release PR&apos;s own commit, so
                  production always deploys a commit that already carries the
                  right version.
                </li>
                <li>
                  <strong>Tests grew to 1,065</strong> across 66 test suites —
                  new coverage for auto-title derivation, the email-skip parser
                  branch, the parallel-scan pipeline, and the trip
                  auto-transition helper.
                </li>
              </ul>
            </Subsection>
          </section>

          <section className="space-y-6">
            <header className="space-y-1">
              <h2 className="text-2xl font-semibold tracking-tight">
                v1.3.0 — Places to go, calendar sync on shared trips, scheduled-scan safety nets
              </h2>
              <p className="text-sm text-muted-foreground">May 24, 2026</p>
            </header>

            <p>
              Save destinations you haven&apos;t scheduled yet — museums,
              viewpoints, restaurants — to a per-trip{" "}
              <strong>Places to go</strong> list that pins them onto the map
              without forcing a date and time.{" "}
              <strong>Calendar sync now works on shared trips</strong>, so
              every co-traveller can push the same itinerary to their own
              Google or Outlook calendar without clobbering anyone else&apos;s
              event ids. <strong>Auto email-scan</strong> picks up safety nets
              — a &ldquo;Run now&rdquo; button on each schedule, a Sentry
              alert when scheduled runs start failing, and an in-app banner
              that one-click reconnects a provider that revoked your token
              between runs. Plus a long list of mobile + desktop polish.
            </p>

            <Subsection title="Places to go">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>Per-trip POI list</strong> that isn&apos;t tied to a
                  date or time — distinct from todos (action) and segments
                  (date + time bound). Each place takes a{" "}
                  <strong>name</strong>, <strong>address</strong>, and / or{" "}
                  <strong>URL</strong> (at least one required), with optional
                  city and notes.
                </li>
                <li>
                  <strong>Renders as an orange map pin</strong> on both the
                  desktop Map view and the mobile full-screen map, alongside
                  the existing four itinerary pin categories (transport /
                  lodging / activity / dining). Uses the{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    --brand
                  </code>{" "}
                  vermilion token so the colour stays in sync with the rest of
                  the palette.
                </li>
                <li>
                  <strong>Dedicated Places tab</strong> on the trip detail
                  page on desktop, mirrored as a{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    /m/trip/places
                  </code>{" "}
                  route on mobile, with city-grouped section headers so a long
                  list stays scannable.
                </li>
                <li>
                  <strong>
                    Backed by a new{" "}
                    <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                      places
                    </code>{" "}
                    Postgres table
                  </strong>{" "}
                  with cascade-delete from{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    trips
                  </code>{" "}
                  and an owner-only RLS policy. Trip schema bumps 2 → 3 with
                  a migration step that backfills{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    places: []
                  </code>{" "}
                  on legacy trips.
                </li>
                <li>
                  <strong>Future &ldquo;schedule this&rdquo; action</strong>{" "}
                  can promote a place into a real segment with a date and
                  time — the data model is ready; the affordance lands in a
                  future release.
                </li>
              </ul>
            </Subsection>

            <Subsection title="Calendar sync on shared trips">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>Recipients can sync now.</strong> A shared-edit
                  trip&apos;s calendar-sync button used to be hidden behind{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    useTripPermission().isOwner
                  </code>
                  . The gate is now{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    canEdit
                  </code>
                  , so anyone with edit access can push to their own Google
                  or Outlook calendar independently.
                </li>
                <li>
                  <strong>Per-(trip, user) sync state.</strong> New{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    trip_user_calendar_syncs
                  </code>{" "}
                  table holds{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    (tripId, userId, calendarId, segmentEventMap)
                  </code>{" "}
                  per user. Two users syncing the same trip can&apos;t clobber
                  each other&apos;s event ids — each user&apos;s mapping lives
                  on their own row.
                </li>
                <li>
                  <strong>Migration backfills the owner&apos;s state</strong>{" "}
                  from{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    trips.calendar_id
                  </code>{" "}
                  +{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    segments.calendar_event_id
                  </code>{" "}
                  into the new table via{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    jsonb_object_agg
                  </code>
                  . Existing sync setups carry over without a re-sync.
                </li>
                <li>
                  <strong>The menu label flips to{" "}
                    <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                      Calendar synced (N)
                    </code>
                  </strong>{" "}
                  once the <em>current user</em> has any segments synced — not
                  the owner&apos;s count.
                </li>
              </ul>
            </Subsection>

            <Subsection title="Auto email-scan robustness">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>Run now</strong> on any schedule from{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    /settings/account
                  </code>{" "}
                  — fires the same executor the cron tick uses, so you can
                  verify a configuration works without waiting for the next
                  anchored fire-time.
                </li>
                <li>
                  <strong>Sentry alert when scheduled runs start failing</strong>{" "}
                  — every failed run is reported with{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    email.outcome=failed
                  </code>{" "}
                  + the schedule id + the provider so an operator gets paged
                  before the user notices nothing&apos;s happening.
                </li>
                <li>
                  <strong>Reconnect banner.</strong> When a scheduled-scan
                  provider revokes its refresh token (Google reissues a
                  session, Microsoft mandatory MFA bounces it, etc.), the
                  in-app{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    ConnectionRevokedBanner
                  </code>{" "}
                  surfaces a one-click reconnect link instead of the schedule
                  silently failing under the hood. Pauses the schedule until
                  the user reconnects.
                </li>
                <li>
                  <strong>
                    <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                      DEBUG_EMAIL_SCHEDULE=1
                    </code>{" "}
                    Railway debug knob
                  </strong>{" "}
                  documents what each tick does (fan-out → per-schedule start
                  / finish → cadence advance → next-run timestamp) so
                  steady-state cron operation is debuggable. Failures still go
                  to Sentry + <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">console.error</code> regardless.
                </li>
              </ul>
            </Subsection>

            <Subsection title="Mobile + desktop polish">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>Email-scan review card cleaned up.</strong> The
                  cycling action chip is gone — it was redundant with the
                  status pill (New / Enrich / Conflict / Duplicate) and
                  confusing alongside the checkbox. Checkbox is now the sole
                  add / skip control; the footer button matches desktop&apos;s
                  &ldquo;Add N segments&rdquo; wording. Same treatment on the{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    /m/share
                  </code>{" "}
                  PWA share-target review card. Toggling a Duplicate&apos;s
                  checkbox promotes the action so the apply call doesn&apos;t
                  silently drop it.
                </li>
                <li>
                  <strong>
                    Trip header stops rendering two{" "}
                    <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                      …
                    </code>{" "}
                    menus
                  </strong>{" "}
                  on shared editor trips. &ldquo;Leave trip&rdquo; folded into
                  the main{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    TripActionsMenu
                  </code>{" "}
                  for non-owner editors; the standalone{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    LeaveTripMenu
                  </code>{" "}
                  is reserved for read-only viewers.
                </li>
                <li>
                  <strong>
                    <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                      Account
                    </code>{" "}
                    →{" "}
                    <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                      Settings
                    </code>
                  </strong>{" "}
                  on the user menu (desktop + mobile) and the destination page
                  H1. Better reflects the catch-all settings surface (theme,
                  notifications, connections, delete account, scheduled scans,
                  …).
                </li>
                <li>
                  <strong>
                    <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                      EditableTitle
                    </code>{" "}
                    + trip-picker{" "}
                    <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                      &lt;select&gt;
                    </code>{" "}
                    overflow fixed
                  </strong>{" "}
                  on narrow viewports — both lacked{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    min-w-0
                  </code>
                  , so the edit-mode input box and the trip-picker dropdown
                  extended past the right edge on 320 – 375px screens.
                </li>
                <li>
                  <strong>Calendar-sync info dialog</strong> no longer flashes
                  a pre-loaded description from a stale fetch before the
                  current trip&apos;s state lands.
                </li>
                <li>
                  <strong>&ldquo;Tap to confirm&rdquo; review sheet on mobile</strong>{" "}
                  updates immediately when a segment is confirmed instead of
                  waiting for the next React Query refetch.
                </li>
                <li>
                  <strong>Page-shell padding standardized</strong> across home
                  / trip / account on the web — the previous mix of{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    p-4 sm:p-8
                  </code>{" "}
                  and ad-hoc values caused inconsistent left-margins between
                  adjacent surfaces.
                </li>
              </ul>
            </Subsection>

            <Subsection title="Sign-in + trust">
              <p className="text-sm text-muted-foreground">
                OAuth and session-recovery improvements:
              </p>
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>Privacy + Terms surfaced in-app</strong> with a
                  Google Limited Use disclosure on the privacy page (sections
                  renumbered to match the{" "}
                  <a
                    href="https://developers.google.com/terms/api-services-user-data-policy"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline underline-offset-4 hover:opacity-80"
                  >
                    Google API Services User Data Policy
                  </a>
                  ). No ads, no model training, no human review without
                  consent; narrow transfer to Anthropic + Supabase.
                </li>
                <li>
                  <strong>OAuth sign-in buttons</strong> repainted to match
                  Google + Microsoft&apos;s published branding specs — full-
                  colour Google &ldquo;G,&rdquo; approved container colours,
                  Microsoft logo on a white-on-cyan layout that matches the
                  identity-platform reference.
                </li>
                <li>
                  <strong>Recovery from broken Supabase sessions.</strong>{" "}
                  Stale refresh-token exchanges that previously left the user
                  stuck in a &ldquo;signed in but every request 401s&rdquo;
                  loop now surface the exchange error explicitly and route
                  the user back to sign-in.
                </li>
              </ul>
            </Subsection>

            <Subsection title="Under the hood">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>Drizzle migration 0007</strong> (
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    places.sql
                  </code>
                  ) adds the per-user places table with RLS following the
                  established pattern; migration 0008 (
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    per_user_calendar_sync.sql
                  </code>
                  ) adds the per-(trip, user) calendar-sync table with
                  backfill from the legacy single-user shape.
                </li>
                <li>
                  <strong>
                    <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                      Trip.schemaVersion
                    </code>
                  </strong>{" "}
                  bumps from 2 → 3 to gate the places backfill;{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    migrateTrip
                  </code>{" "}
                  handles both v1 → v2 history backfill and v2 → v3 places
                  initialisation.
                </li>
                <li>
                  <strong>
                    CSP{" "}
                    <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                      connect-src
                    </code>{" "}
                    widened
                  </strong>{" "}
                  to cover Sentry&apos;s regional ingest hosts (
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    *.sentry.io
                  </code>
                  ), unblocking client-side error reporting after Sentry moved
                  customers off the global endpoint.
                </li>
                <li>
                  <strong>Tests grew from 967 → 1052</strong> across 66 test
                  suites — new coverage for the places CRUD + RLS path, the
                  per-user calendar-sync routes + migration, the
                  scheduled-scan Run-now + reconnect banner flows, and the
                  mobile review-card promote-action behaviour.
                </li>
              </ul>
            </Subsection>

            <Subsection title="Thanks">
              <p>
                Two big features (Places + per-user calendar sync), a fistful
                of scheduled-scan safety nets, and a long-overdue mobile
                review-card rewrite. Onward to 1.5.x.
              </p>
            </Subsection>
          </section>

          <section className="space-y-6">
            <header className="space-y-1">
              <h2 className="text-2xl font-semibold tracking-tight">
                v1.2.0 — Scheduled scans, share target, cruises on the timeline
              </h2>
              <p className="text-sm text-muted-foreground">May 16, 2026</p>
            </header>

            <p>
              Schedule a scan once and let itinly check your inbox on its own.
              Send a confirmation straight from any iOS or Android share sheet
              without going through Gmail at all. Cruises and car rentals get
              their own multi-day bands on the timeline. The segment add / edit
              form trims down to its essentials, and a long list of
              accessibility, parity, and parsing fixes round out the release.
            </p>

            <Subsection title="Auto email-scan scheduler">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>Recurring scans</strong> on a daily or weekly cadence
                  — pick a folder or label per provider, anchor on a specific
                  time of day (and day-of-week, for weekly), and itinly polls
                  the mailbox on its own.
                </li>
                <li>
                  <strong>Multiple schedules per user</strong> — one per
                  (provider × folder × cadence) tuple, so a personal Gmail{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    Travel/
                  </code>{" "}
                  label and a work Outlook folder can run independently on
                  different rhythms.
                </li>
                <li>
                  <strong>Include sub-folders / sub-labels</strong> — a single
                  &ldquo;Travel&rdquo; pick optionally fans out to every
                  descendant (
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    Travel/Hotels
                  </code>
                  ,{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    Travel/Flights/Confirmed
                  </code>
                  , …) so you don&apos;t have to enumerate them.
                </li>
                <li>
                  <strong>Findings land in the same review queue</strong> as a
                  manual scan — nothing is auto-applied, so a scheduled scan
                  can&apos;t silently put a misparsed booking on a real trip.
                </li>
                <li>
                  <strong>Push notification + in-app banner</strong> when a
                  scheduled scan turns up something new, deep-linking straight
                  to the review step on either desktop or mobile.
                </li>
                <li>
                  <strong>Pause / resume / edit / delete</strong> each schedule
                  from{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    /settings/account
                  </code>
                  , with a &ldquo;Recent runs&rdquo; history dialog (last 50
                  per schedule).
                </li>
                <li>
                  <strong>Backed by Supabase pg_cron + pg_net</strong> firing a
                  shared-secret-guarded tick endpoint; per-user row-level
                  security on the new tables.
                </li>
              </ul>
            </Subsection>

            <Subsection title="PWA polish">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>&ldquo;Send to itinly&rdquo; share target</strong> —
                  pick itinly from any iOS or Android share sheet and the
                  shared text / URL / page title goes straight into the
                  parser. Forwarded confirmations from non-Gmail mailboxes
                  work without leaving Mail.
                </li>
                <li>
                  <strong>&ldquo;Create trip&rdquo; app-icon shortcut</strong>{" "}
                  — long-press the installed PWA icon (Android) or right-click
                  it (desktop) to jump straight into a new-trip sheet.
                </li>
                <li>
                  <strong>App-icon badge</strong> on the installed PWA —
                  incoming push notifications bump a numeric badge on the icon
                  (Chromium / Edge / iOS 16.4+ Safari); cleared when you bring
                  the app forward or tap the notification.
                </li>
              </ul>
            </Subsection>

            <Subsection title="Timeline + segment polish">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>
                    Cruises render as multi-day bands on the Lodging lane
                  </strong>{" "}
                  instead of a single-day pill under Activities — same visual
                  treatment as a hotel block, but with the ship name + 🚢 +
                  duration.
                </li>
                <li>
                  <strong>Car rentals get their own multi-day bands</strong>{" "}
                  on the Transport lane, packed onto the same row as the
                  per-day flight / train / transfer pills so the rental window
                  is visible at a glance.
                </li>
                <li>
                  <strong>Overlapping lodging bars no longer disappear</strong>{" "}
                  — hotels and cruises that overlap (e.g. a hotel on
                  embarkation day plus the cruise that picks up from there)
                  pack onto separate tracks instead of one bar silently
                  clobbering the other.
                </li>
                <li>
                  <strong>Richer car rental titles</strong> like &ldquo;Hertz -
                  Lihue&rdquo;, with pickup / dropoff cities and times in the
                  calendar event description; the all-day event spans through
                  the dropoff date inclusive.
                </li>
                <li>
                  <strong>
                    Dedicated{" "}
                    <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                      shipName
                    </code>{" "}
                    field on cruises
                  </strong>{" "}
                  — extracted automatically by the email parser, used in the
                  timeline pill and calendar event title; ports of call render
                  in the calendar description.
                </li>
                <li>
                  <strong>Cost displays always show 2 decimals</strong> (
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    288.40
                  </code>{" "}
                  instead of{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    288.4
                  </code>
                  ).
                </li>
              </ul>
            </Subsection>

            <Subsection title="Cleaner segment form">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>&ldquo;More options&rdquo; disclosure</strong> at the
                  bottom of the add / edit form gathers everything past the
                  core booking fields — cabin class, baggage info, address,
                  phone, breakfast included, free-form details, plus Cost and
                  Confirmation # — into one collapsible section.
                </li>
                <li>
                  <strong>&ldquo;N filled&rdquo; hint</strong> on the
                  disclosure header so a rich parsed booking still telegraphs
                  how much sits behind the fold without auto-expanding.
                </li>
                <li>
                  <strong>Whole desktop segment cards are clickable</strong>{" "}
                  to open the edit dialog (the pencil icon stays for
                  discoverability); Enter / Space on a focused row works the
                  same.
                </li>
                <li>
                  <strong>Clearing the cost field now persists</strong> —
                  previously the empty value silently no-op&apos;d and the
                  old cost stayed put.
                </li>
              </ul>
            </Subsection>

            <Subsection title="Email parsing">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>
                    Prefers the plain-text part on noisy multipart
                    confirmations
                  </strong>{" "}
                  when the HTML alternative is dominated by marketing copy and
                  image alt text. A Marriott Vacation Club receipt that
                  previously parsed as &ldquo;no travel content&rdquo; now
                  produces the right hotel + dates + total.
                </li>
                <li>
                  <strong>
                    No-travel-content emails no longer report to Sentry
                  </strong>{" "}
                  — promotional mail that Claude correctly skipped was creating
                  false-positive operator alerts.
                </li>
              </ul>
            </Subsection>

            <Subsection title="Accessibility + parity pass">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>Screen-reader labels on icon-only buttons</strong> —
                  trip-card rename save / cancel, trip-card overflow menu,
                  scheduled-scan row Pause / Edit / Delete, to-do panel
                  add / cancel toggle, EditableCity save / cancel, share-link
                  &ldquo;ready&rdquo; announcement.
                </li>
                <li>
                  <strong>Escape cancels EditableCity</strong> to match the
                  rest of the inline editors.
                </li>
                <li>
                  <strong>
                    Segment row actions reveal on keyboard focus
                  </strong>{" "}
                  (Edit / Confirm / Delete + the city-edit pencil) instead of
                  being hover-only.
                </li>
                <li>
                  <strong>
                    Empty days surface &ldquo;Add the first activity&rdquo;
                    CTA
                  </strong>{" "}
                  on desktop instead of a flat &ldquo;No activities
                  planned&rdquo; placeholder.
                </li>
                <li>
                  <strong>
                    Mobile to-do detail sheet renders a Markdown preview
                  </strong>{" "}
                  under the Notes textarea, matching the desktop edit-todo
                  dialog.
                </li>
                <li>
                  <strong>Dialog inputs stop clipping the focus ring</strong>{" "}
                  on the left (edit-todo, add / edit segment, html-import,
                  suggest-meals).
                </li>
                <li>
                  <strong>Schedule editor stores correct UTC during DST</strong>{" "}
                  — a 9:15 AM PDT pick now writes 16:15 UTC, not 17:15.
                </li>
              </ul>
            </Subsection>

            <Subsection title="Trust and polish">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>
                    RLS on every{" "}
                    <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                      email_scan_*
                    </code>{" "}
                    table
                  </strong>{" "}
                  captured in migration 0004 — idempotent and guarded for
                  vanilla Postgres so CI integration tests still pass on a
                  non-Supabase container.
                </li>
                <li>
                  <strong>
                    Routine{" "}
                    <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                      [auth] supabase token not used …
                    </code>{" "}
                    log gated behind{" "}
                    <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                      DEBUG_AUTH=1
                    </code>
                  </strong>{" "}
                  so steady-state Railway logs aren&apos;t drowned by Supabase
                  JWT expiry / legacy Google access-token coexistence noise.
                </li>
                <li>
                  <strong>Trip-card rename input auto-focuses</strong> when it
                  appears.
                </li>
                <li>
                  <strong>
                    Stale service workers unregister in dev mode
                  </strong>{" "}
                  so a cached{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    /m
                  </code>{" "}
                  shell from a prior session doesn&apos;t masquerade as the
                  live build.
                </li>
                <li>
                  <strong>Mobile / desktop parity</strong> in costs editing
                  and share-link error surfacing.
                </li>
              </ul>
            </Subsection>

            <Subsection title="Under the hood">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>Drizzle migrations 0003 – 0006</strong> land the
                  schedules + runs tables, RLS policies, the{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    include_sublabels
                  </code>{" "}
                  flag, and the time-of-day / day-of-week anchor columns.
                </li>
                <li>
                  <strong>
                    <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                      ts-node
                    </code>{" "}
                    is now an explicit devDependency
                  </strong>{" "}
                  on{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    server
                  </code>{" "}
                  so a fresh install doesn&apos;t fail the migration runner.
                </li>
                <li>
                  <strong>
                    Shared{" "}
                    <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                      expandLabelFilters
                    </code>{" "}
                    helper
                  </strong>{" "}
                  keeps the manual{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    /emails/scan
                  </code>{" "}
                  route and the scheduled executor in agreement on how to
                  expand a parent label/folder into its descendants.
                </li>
                <li>
                  <strong>
                    <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                      packIntoTracks
                    </code>{" "}
                    helper
                  </strong>{" "}
                  centralises the timeline&apos;s overlap-aware lane packing
                  for hotels, cruises, and rentals.
                </li>
                <li>
                  <strong>SSRF-guarded URL fetch</strong> on the new{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    /emails/import-shared
                  </code>{" "}
                  endpoint — http(s) only, blocks loopback / RFC1918 /
                  link-local / cloud-metadata hosts, 10s timeout, 1 MB cap,
                  content-type filter.
                </li>
                <li>
                  <strong>Tests grew from 948 → 967</strong> — new server
                  coverage for schedules CRUD, the cron tick, share-target
                  routes, plain-text-preference parsing, and the cost-clear
                  contract.
                </li>
              </ul>
            </Subsection>

            <Subsection title="Thanks">
              <p>
                Schedule one scan; never look at a confirmation email again.
                Onward to 1.2.x.
              </p>
            </Subsection>
          </section>

          <section className="space-y-6">
            <header className="space-y-1">
              <h2 className="text-2xl font-semibold tracking-tight">
                v1.1.0 — Microsoft + Outlook, end to end
              </h2>
              <p className="text-sm text-muted-foreground">May 10, 2026</p>
            </header>

            <p>
              The 1.1 release is mostly <strong>plumbing under the
              floorboards</strong> — but the floorboards are now sturdy enough
              to support Outlook + Microsoft accounts as first-class citizens
              alongside Google. Sign in with either provider, scan either
              inbox, sync to either calendar, and link both to the same
              account if you want to mix them.
            </p>

            <Subsection title="Multi-provider, end to end">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>Sign in with Microsoft or Google</strong> via
                  Supabase Auth. Both flows force the account picker so you
                  never get silently signed in as the wrong identity.
                </li>
                <li>
                  <strong>Outlook email scan</strong> alongside Gmail — point
                  at a Mail folder (or nested folder like{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    Inbox &gt; Travel
                  </code>
                  ), the same Claude parser pulls flights, hotels, and
                  reservations out. Inbox-only or all-mail toggle on both
                  sides.
                </li>
                <li>
                  <strong>Outlook Calendar sync</strong> alongside Google
                  Calendar — push segments, all-day hotel blocks, IANA-typed
                  flight events, and re-sync / unsync, with parity across
                  desktop and mobile.
                </li>
                <li>
                  <strong>Link multiple accounts</strong> on{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    /settings/account
                  </code>{" "}
                  — one Google + one Microsoft identity, with separate Mail +
                  Calendar capability rows per provider. Disconnect cascades
                  cleanly: unlinking a sign-in identity also removes its
                  Mail / Calendar rows after an &ldquo;are you sure&rdquo;
                  confirm.
                </li>
                <li>
                  <strong>Inline provider picker</strong> on calendar + email
                  sync dialogs when you&apos;ve connected more than one —
                  defaults to your most-recently-used and remembers
                  per-feature.
                </li>
              </ul>
            </Subsection>

            <Subsection title="Backend rebuilt on Supabase">
              <p className="text-sm text-muted-foreground">
                The product looks the same; underneath, it&apos;s a different
                system.
              </p>
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>Storage moved from Google Drive to Supabase
                  Postgres.</strong>{" "}
                  Trips, segments, todos, history, share-link metadata, push
                  subscriptions, and OAuth refresh tokens now live in
                  row-level-security-gated Postgres tables — not in a per-user
                  Drive folder.
                </li>
                <li>
                  <strong>Token refresh on the server</strong> — short-lived
                  access tokens for Gmail, Microsoft Graph, and both calendars
                  are minted from encrypted refresh tokens on demand, so a
                  long-tabbed-open session doesn&apos;t fall over silently.
                </li>
                <li>
                  <strong>
                    <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                      InvalidAuthError
                    </code>
                  </strong>{" "}
                  as a typed signal across every connector — a revoked-at-
                  Google or scope-stripped token surfaces a specific 4xx that
                  the UI maps to the right reconnect screen, not a generic
                  500.
                </li>
                <li>
                  <strong>Storage + connector contract tests</strong> —{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    SupabaseStorage
                  </code>
                  ,{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    InMemoryStorage
                  </code>
                  ,{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    GoogleCalendarConnector
                  </code>
                  ,{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    MicrosoftCalendarConnector
                  </code>
                  ,{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    GmailEmailConnector
                  </code>
                  , and{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    MicrosoftEmailConnector
                  </code>{" "}
                  all run the same shared test suites, so the two providers
                  and the two storage backends can&apos;t drift apart.
                </li>
              </ul>
            </Subsection>

            <Subsection title="Email scan polish">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>Live progress</strong> — &ldquo;Found N emails →
                  Parsing X of M&rdquo; as the scan runs, instead of a single
                  spinner.
                </li>
                <li>
                  <strong>Multi-trip auto-clustering</strong> on desktop —
                  scanning an inbox that spans several trips now groups
                  proposals by destination / dates instead of dumping a flat
                  list.
                </li>
                <li>
                  <strong>Better placeholder handling</strong> — TBD /
                  open-date items are skipped silently instead of producing
                  zero-day &ldquo;trips&rdquo;.
                </li>
                <li>
                  <strong>Layover-aware titles</strong> — a SFO → NRT → BKK
                  booking proposes &ldquo;Bangkok&rdquo;, not
                  &ldquo;Tokyo&rdquo;.
                </li>
                <li>
                  <strong>Provider + account stored on each parsed email</strong>{" "}
                  so re-scans don&apos;t double-process the same thread across
                  accounts.
                </li>
                <li>
                  <strong>Per-folder Outlook listing</strong> including nested
                  folders, so{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    Inbox &gt; Travel &gt; 2026
                  </code>{" "}
                  is reachable.
                </li>
                <li>
                  <strong>Anthropic 429 + Microsoft{" "}
                    <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                      MailboxConcurrency
                    </code>{" "}
                    retry</strong>{" "}
                  so a transient upstream blip doesn&apos;t fail the whole
                  scan.
                </li>
              </ul>
            </Subsection>

            <Subsection title="Calendar sync polish">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>Provider-aware dialogs</strong> that survive the
                  dropdown-menu closing, no overlap, no mid-flow remount.
                </li>
                <li>
                  <strong>Orphaned-event reuse</strong> on Outlook — if a
                  calendar event lost its segment link, the next sync rebinds
                  instead of duplicating.
                </li>
                <li>
                  <strong>Time-zone correctness</strong> verified by
                  wire-format tests: flights carry per-endpoint IANA zones,
                  hotels stay all-day, update-resync preserves the
                  event&apos;s existing extended properties.
                </li>
              </ul>
            </Subsection>

            <Subsection title="Mobile">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>Microsoft + Outlook everywhere</strong> — mobile
                  scan sheet, mobile calendar sync sheet, and the
                  account-settings panel all carry the same multi-provider
                  affordances as desktop.
                </li>
                <li>
                  <strong>Email-scan sheet</strong> surfaces partial-results
                  banners and stale-token recovery as step transitions, not
                  silent failures.
                </li>
              </ul>
            </Subsection>

            <Subsection title="Trust and polish">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>Account settings page</strong> at{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    /settings/account
                  </code>{" "}
                  — see linked identities + capability rows, with
                  primary-email sort and live cross-panel state refresh.
                </li>
                <li>
                  <strong>Initials avatar fallback</strong> for accounts
                  without a provider photo; Microsoft Graph photo support
                  added for Microsoft sign-in.
                </li>
                <li>
                  <strong>Diagnostic logging gated behind{" "}
                    <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                      DEBUG_EMAIL_SCAN
                    </code>{" "}
                    /{" "}
                    <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                      DEBUG_CONNECTIONS
                    </code>{" "}
                    /{" "}
                    <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                      DEBUG_CALENDAR
                    </code>
                  </strong>{" "}
                  — production Railway logs are quiet by default; real
                  anomalies still always surface.
                </li>
                <li>
                  <strong>Hardened token writes</strong> — the server now
                  rejects a Google-shaped token written to a Microsoft row
                  (and vice versa) instead of silently corrupting the
                  connection.
                </li>
              </ul>
            </Subsection>

            <Subsection title="Under the hood">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>Workspace packages renamed</strong> from{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    @travel-app/*
                  </code>{" "}
                  →{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    @itinly/*
                  </code>{" "}
                  (shared, api-client, server, web) with a one-shot
                  localStorage key migration so existing browser state copies
                  forward.
                </li>
                <li>
                  <strong>Node ≥ 22.13</strong> required (pnpm 11&apos;s
                  loader depends on{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    node:sqlite
                  </code>
                  ).
                </li>
                <li>
                  <strong>Vercel build config</strong> is now in a checked-in{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    vercel.json
                  </code>{" "}
                  instead of the dashboard UI.
                </li>
                <li>
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    pnpm update-test-count
                  </code>{" "}
                  keeps the README test count fresh;{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    pnpm check-test-count
                  </code>{" "}
                  runs in CI so it can&apos;t drift.
                </li>
                <li>
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    server/.env.example
                  </code>{" "}
                  audited + split — frontend-only{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    NEXT_PUBLIC_*
                  </code>{" "}
                  vars moved to{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    apps/web/.env.example
                  </code>
                  , the long-dead{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    STORAGE_BACKEND=drive
                  </code>{" "}
                  and{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    STORAGE_POSTGRES_USERS
                  </code>{" "}
                  paths removed.
                </li>
                <li>
                  <strong>DriveStorage path fully removed</strong> (Phase 6 of
                  the backend-migration plan) —{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    mode: &quot;drive&quot;
                  </code>
                  , the per-user Drive folder layout, and the partial Drive →
                  Postgres importer are all gone from the tree.
                </li>
              </ul>
            </Subsection>

            <Subsection title="Thanks">
              <p>
                The Drive era was good; the Postgres era is better. Onward.
              </p>
            </Subsection>
          </section>

          <section className="space-y-6">
            <header className="space-y-1">
              <h2 className="text-2xl font-semibold tracking-tight">
                v1.0.0 — itinly is 1.0
              </h2>
              <p className="text-sm text-muted-foreground">May 9, 2026</p>
            </header>

            <p>
              A year of work, dozens of releases, and a few hundred PRs later
              — itinly hits <strong>1.0</strong>. Sign in with Google or
              Microsoft, point it at your Gmail or Outlook inbox, and get a
              clean day-by-day itinerary back in seconds. The mobile site
              installs as a PWA and reads offline, and you can sync the
              whole trip to Google or Outlook Calendar with one tap.
            </p>

            <Subsection title="Plan a trip">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>Day-by-day view</strong> with inline segment
                  editing, per-segment costs, and confirmation codes
                </li>
                <li>
                  <strong>Timeline view</strong> — Hipmunk-style Gantt grid
                  with swimlane / chronological toggle, hotels rendered as
                  spanning bars, prints cleanly
                </li>
                <li>
                  <strong>Map view</strong> — hotels, dining, activities, and
                  transport endpoints as pins on Google Maps; KML export for
                  Google My Maps
                </li>
                <li>
                  <strong>Flight endpoints by IATA</strong> — typeahead over
                  1,178 commercial airports (search by code, city, name, or
                  alias); auto-fills titles like{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    JFK → NRT (JL 5)
                  </code>
                </li>
                <li>
                  <strong>Embedded costs</strong> + dedicated Costs tab;
                  categorized <strong>TODO</strong> tracking (meals /
                  activities / research / logistics)
                </li>
              </ul>
            </Subsection>

            <Subsection title="Auto-extract from email">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>Gmail scan</strong> — point at a label, Claude
                  parses confirmations into flights, hotels, restaurants,
                  transport
                </li>
                <li>
                  <strong>Email file import</strong> — paste or upload an{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    .html
                  </code>{" "}
                  /{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    .eml
                  </code>{" "}
                  for non-Gmail users
                </li>
                <li>
                  <strong>XLSX import</strong> — one-shot import a complete
                  trip from a OneNote-exported workbook (auto-detects column
                  layouts, attaches Costs sheet entries to lodging segments)
                </li>
              </ul>
            </Subsection>

            <Subsection title="Share, sync, export">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>Per-trip share links</strong> with configurable
                  visibility (costs, TODOs)
                </li>
                <li>
                  <strong>Auto-share rules</strong> — share every existing
                  and future trip with someone in one tap
                </li>
                <li>
                  <strong>Google Calendar sync</strong> — push segments to
                  any writable calendar; hotels and car rentals become
                  all-day events; flights and trains carry per-city IANA time
                  zones; re-sync updates, unsync removes (with a choice to
                  delete or just unlink); available on desktop{" "}
                  <strong>and</strong> mobile
                </li>
                <li>
                  <strong>Export</strong> as Markdown, OneNote-compatible
                  HTML, PDF, or <strong>iCal (.ics)</strong> with VTIMEZONE
                  blocks for correct DST in Outlook and overnight-flight
                  handling
                </li>
              </ul>
            </Subsection>

            <Subsection title="Mobile (/m)">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  End-to-end planning on mobile — create trips, edit
                  metadata, add / edit / delete segments, edit day cities
                </li>
                <li>
                  <strong>Mobile email scan sheet</strong> — Gmail → Claude →
                  review → apply, with proposals for new trips when segments
                  don&apos;t match an existing trip
                </li>
                <li>
                  <strong>Map view</strong> and{" "}
                  <strong>timeline view</strong> with rotation support
                </li>
                <li>
                  <strong>Installable PWA</strong> — add to home screen on
                  Android / iOS, launch standalone, read previously-loaded
                  trips offline (mobile trip list dims trips not loaded on
                  this device when offline)
                </li>
                <li>
                  <strong>Calendar sync</strong> and <strong>share</strong>{" "}
                  parity with desktop
                </li>
              </ul>
            </Subsection>

            <Subsection title="Trust and polish">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  <strong>Trip history (audit log)</strong> — every change
                  recorded in an append-only History tab (segments added /
                  edited / deleted, todos checked, dates rolled, day cities
                  edited, field-level diffs, shares created / revoked, XLSX
                  or email-scan imports). Reverse-chrono, grouped by day,
                  capped at 500 entries per trip. Available to owners and
                  contributors.
                </li>
                <li>
                  <strong>Dark mode</strong> — Light / Dark / System toggle
                  on desktop + mobile, follows OS preference, persists across
                  sessions
                </li>
                <li>
                  <strong>Demo mode</strong> at{" "}
                  <a
                    href="https://itinly.app/?demo=true"
                    className="underline underline-offset-4 hover:opacity-80"
                  >
                    itinly.app/?demo=true
                  </a>{" "}
                  — try it without signing in
                </li>
                <li>
                  <strong>In-app confirm dialogs</strong> (no more native{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    window.confirm
                  </code>
                  ); first-time onboarding hints; dismissible intro tour on
                  first sign-in
                </li>
                <li>
                  <strong>Optimistic mutations + Sonner toasts</strong> on
                  every user-triggered action
                </li>
                <li>
                  <strong>Locked brand palette</strong> with WCAG AA-verified
                  contrast across all token pairings
                </li>
              </ul>
            </Subsection>

            <Subsection title="Under the hood">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  Next.js 15 + React 19 + TailwindCSS 4 + ShadCN UI on the
                  frontend
                </li>
                <li>
                  Express 5 + TypeScript on the backend; managed Postgres
                  (Supabase) for trip data with per-user row-level security
                </li>
                <li>
                  Claude API (
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    claude-sonnet-4-6
                  </code>
                  ) for email parsing
                </li>
                <li>pnpm 10 monorepo orchestrated by Turborepo</li>
                <li>
                  Google OAuth (auth-code + PKCE), with Gmail split onto a
                  separate OAuth client to keep the primary client off CASA
                  review
                </li>
                <li>
                  Sentry on both web and server; per-user / per-trip log
                  tagging on email-scan, calendar-sync, and trip routes
                </li>
                <li>
                  Per-request CSP nonces, rate-limited auth + shared routes,
                  pinned{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    Access-Control-Allow-Origin
                  </code>
                </li>
                <li>
                  Hosted on Vercel (web) + Railway (API) + Upstash Redis
                  (share tokens) — all on free tiers
                </li>
              </ul>
            </Subsection>

            <Subsection title="Recent fixes since 0.81.0">
              <ul className="list-disc space-y-2 pl-6">
                <li>
                  Mobile share supports an optional recipient email (
                  <PrLink number={236} />)
                </li>
                <li>
                  Installed PWA rotates with the device; iPad portrait routes
                  to{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    /m
                  </code>{" "}
                  (<PrLink number={238} />, <PrLink number={234} />)
                </li>
                <li>
                  Mobile landscape timeline expands edge-to-edge; row labels
                  stay on a single line (<PrLink number={240} />,{" "}
                  <PrLink number={241} />)
                </li>
                <li>
                  Slash-split city display + date range polish on mobile trip
                  header (<PrLink number={239} />)
                </li>
                <li>
                  Auto-share rules + share / trip-list / auth polish (
                  <PrLink number={247} />)
                </li>
                <li>
                  Version-bump workflow tolerates commit messages with shell
                  metachars (<PrLink number={248} />)
                </li>
                <li>
                  Use Railway&apos;s documented{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-[0.875em]">
                    [skip-deploy]
                  </code>{" "}
                  marker on auto-bump commits (<PrLink number={249} />)
                </li>
              </ul>
            </Subsection>

            <Subsection title="Thanks">
              <p>
                Built on Claude Code with a lot of iteration, a lot of
                mobile-portrait testing, and an unreasonable number of
                segment-color decisions. Onward to 1.x.
              </p>
            </Subsection>
          </section>
        </article>

        <footer className="mt-16 flex flex-wrap items-center gap-x-6 gap-y-2 border-t pt-6 text-sm text-muted-foreground">
          <Link
            href="/welcome"
            className="underline underline-offset-4 hover:opacity-80"
          >
            About itinly
          </Link>
          <Link
            href="/privacy"
            className="underline underline-offset-4 hover:opacity-80"
          >
            Privacy
          </Link>
          <Link
            href="/terms"
            className="underline underline-offset-4 hover:opacity-80"
          >
            Terms
          </Link>
          <a
            href="https://github.com/justmarks/itinly/releases"
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-4 hover:opacity-80"
          >
            All releases on GitHub
          </a>
        </footer>
      </div>
    </main>
  );
}

function Subsection({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <section className="space-y-3">
      <h3 className="text-lg font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function PrLink({ number }: { number: number }): React.JSX.Element {
  return (
    <a
      href={`https://github.com/justmarks/itinly/pull/${number}`}
      target="_blank"
      rel="noopener noreferrer"
      className="underline underline-offset-4 hover:opacity-80"
    >
      #{number}
    </a>
  );
}
