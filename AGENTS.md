# AGENTS.md — VSS Event

## Project Overview

This is the website for **Västra Sidan** (a Swedish football supporters association). It is a full-stack Next.js application handling memberships, away-game trip bookings, news/chronicles from WordPress, and admin management. The site is in **Swedish** — all routes, UI copy, and data use Swedish language.

---

## Tech Stack

| Layer      | Technology                                                       |
| ---------- | ---------------------------------------------------------------- |
| Framework  | **Next.js 15** (Pages Router)                                    |
| Language   | **TypeScript** (strict mode)                                     |
| API        | **tRPC v11** (React Query integration)                           |
| Database   | **MySQL** (MariaDB via Docker) with **Prisma ORM**               |
| Auth       | **Better Auth** (email OTP, passkeys, database sessions)         |
| CMS        | **WordPress** (headless) via **Apollo GraphQL** client           |
| Payments   | **Stripe** (checkout + webhooks)                                 |
| Styling    | **Tailwind CSS** + **shadcn/ui** (New York style, CSS variables) |
| Email      | **AWS SES** + **React Email**                                    |
| Monitoring | **Sentry**                                                       |
| Validation | **Zod** (env vars via `@t3-oss/env-nextjs`, tRPC inputs)         |
| Deployment | **EC2** (standalone Next.js behind Apache, see `deploy/`)         |

---

## Repository Structure

```
├── prisma/
│   └── schema.prisma              # Database schema (MySQL)
├── public/                        # Static assets, favicons
├── src/
│   ├── env.mjs                    # Environment variable validation (t3-env)
│   ├── instrumentation.ts         # Sentry instrumentation
│   ├── app/                       # App Router (ONLY for API routes)
│   │   └── api/
│   │       ├── payment/stripeWebhook/  # Stripe webhook handler
│   │       └── proxy/                  # Proxy endpoint
│   ├── components/
│   │   ├── atoms/                 # Reusable atomic components (Accordion, InputField, Modal, etc.)
│   │   ├── common/                # Shared composite components (AwayGameForm, MemberCard, StripeWidget)
│   │   ├── admin/                 # Admin-specific components (tables, member management)
│   │   ├── emails/                # React Email templates
│   │   ├── layouts/               # Layout components (Layout, AdminLayout, Navigation)
│   │   └── ui/                    # shadcn/ui primitives (button, card, dialog, form, etc.)
│   ├── hooks/                     # Custom React hooks
│   ├── lib/
│   │   └── utils.ts               # shadcn utility (cn function)
│   ├── pages/                     # Next.js Pages Router (all site routes)
│   │   ├── _app.tsx               # App entry point
│   │   ├── api/
│   │   │   ├── auth/[...all].ts       # Better Auth API route
│   │   │   └── trpc/[trpc].ts         # tRPC API route
│   │   ├── admin/                 # Admin panel (events, members)
│   │   ├── bli-medlem/            # Membership signup
│   │   ├── loggain.tsx, skapakonto.tsx, konto.tsx   # Account: sign in (email code), sign up, profile (passkeys, delete account)
│   │   ├── mina-bussresor.tsx, mina-medlemskap.tsx   # Account: the user's bookings and memberships
│   │   ├── bortaguiden/           # Away game guides (WordPress content)
│   │   ├── bortaresor/            # Away game trip bookings
│   │   ├── kronikor/              # Chronicles (WordPress content)
│   │   ├── medlem/                # Member portal (token-based access)
│   │   ├── nyheter/               # News (WordPress content)
│   │   ├── omoss/                 # About us pages
│   │   └── sasongforsasong/       # Season-by-season (WordPress content)
│   ├── server/
│   │   ├── api/
│   │   │   ├── root.ts            # tRPC root router
│   │   │   ├── trpc.ts            # tRPC context, middleware, procedures
│   │   │   └── routers/           # tRPC routers (admin, member, public, etc.)
│   │   ├── auth.ts                # Better Auth configuration
│   │   ├── db.ts                  # Prisma client singleton
│   │   ├── stripe.ts              # Stripe **client**
│   │   ├── ses.ts                 # AWS SES email client
│   │   ├── utils/                 # Server-side helpers (payment, email, admin queries)
│   │   └── wpGraphql/             # WordPress GraphQL queries (.gql files)
│   ├── styles/
│   │   └── globals.css            # Global styles + CSS variables
│   ├── types/
│   │   └── wordpresstypes/graphql.ts  # Auto-generated GraphQL types
│   └── utils/                     # Client/shared utilities
│       ├── api.ts                 # tRPC client setup (createTRPCNext)
│       ├── authClient.ts          # Better Auth browser client
│       ├── constants.ts           # Shared constants
│       ├── createSSRHelper.ts     # SSR helper for tRPC prefetching
│       ├── featureFlags.ts        # Feature flags from env vars
│       ├── zodSchemas.ts          # Shared Zod validation schemas
│       └── stripeHelpers.ts       # Client-side Stripe utilities
├── scripts/accounts/, scripts/rewind/  # One-off rollout scripts, run with `pnpm script <file>` (tsx)
├── scripts/push/                  # Push notification icon generation
├── deploy/wordpress/              # WordPress must-use plugin that calls the app on post and membership publish (vss-push.php)
├── codegen.ts                     # GraphQL Codegen configuration
├── apollo.config.js               # Apollo client configuration
├── components.json                # shadcn/ui configuration
└── docker-compose.yaml            # Local MariaDB database
```

---

## Key Architecture Decisions

### Routing: Pages Router (primary) + App Router (API only)

All pages and site routes use the **Pages Router** (`src/pages/`). The App Router (`src/app/`) is used **only** for the Stripe webhook endpoint and a proxy route. Do NOT create new pages in `src/app/`.

### tRPC Routers

All backend logic goes through tRPC routers in `src/server/api/routers/`. The root router in `root.ts` combines:

| Router          | Purpose                                       |
| --------------- | --------------------------------------------- |
| `public`        | Unauthenticated queries (start page, events)  |
| `wordpress`     | WordPress content fetching via Apollo GraphQL |
| `member`        | Member-facing operations (token-based)        |
| `memberPayment` | Membership payment flows (Stripe)             |
| `eventPayment`  | Event/trip payment flows (Stripe)             |
| `user`          | Authenticated user operations                 |
| `admin`         | Admin-only operations (requires `Role.ADMIN`) |
| `cron`          | Cron job endpoints (key-authenticated)        |
| `notifications` | Push notification devices and preferences     |

### Procedure Types

Defined in `src/server/api/trpc.ts`:

- **`publicProcedure`** — No auth required
- **`protectedProcedure`** — Requires logged-in session
- **`adminProcedure`** — Requires `Role.ADMIN`
- **`cronProcedure`** — Requires matching `CRON_KEY`
- **`membershipProcedure`** — Only available when memberships feature flag is enabled
- **`userProcedure`** — Requires logged-in user

### WordPress Integration

WordPress is used as a headless CMS for editorial content. The Apollo GraphQL client (`src/server/utils/apolloClient.ts`) connects to the WordPress GraphQL endpoint. GraphQL queries live in `src/server/wpGraphql/*.gql` and types are auto-generated to `src/types/wordpresstypes/graphql.ts` via `graphql-codegen`.

To regenerate WordPress types after changing `.gql` files:

```bash
pnpm compile
```

### Accounts

Login is by email code (Better Auth `emailOTP`); the email also links to `/loggain#email=…&kod=…` (in the fragment, so the code never reaches server logs, analytics or Sentry), which auto-submits only in the browser that asked for the code. Passkeys are added on `/konto` and need a fresh session. Better Auth trusts `BETTER_AUTH_URL`'s origin and `WEBSITE_URL`; the passkey origin and the sign-in link use `BETTER_AUTH_URL`. Codes are limited per email (5 sends, 15 failed sign-ins an hour, in memory; `resetEmailLimits()` runs before each test) on top of the per-IP limit, and are emailed in the background (tests wait with `loginCode(email)` / `settleLoginCodes()` from `test/helpers/auth.ts`). Env vars: `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `PASSKEY_RP_ID`. Account routes: `/loggain`, `/skapakonto`, `/konto`, `/mina-bussresor`, `/mina-medlemskap`, `/aret-som-gatt` (the rewind). With `ENABLE_LOGIN` off only admins can sign in: only they are sent codes, and no other user can start a session. `AccountBanner` (in `Layout`) asks signed-out visitors to sign in (when accounts are advertised) and points signed-in users to the newest open rewind; each banner stays dismissed in that browser (`localStorage`, per rewind for the rewind one). Rollout steps: "User accounts rollout" in `deploy/README.md`.

### Feature Flags

Feature flags are controlled via `NEXT_PUBLIC_*` environment variables and accessed through `src/utils/featureFlags.ts`:

- `ENABLE_MEMBERSHIPS` — Membership signup/management
- `ENABLE_LOGIN` — User login functionality
- `ENABLE_ACCOUNT_LINKS` — Whether the nav and confirmation emails point people to sign in/up (defaults on; only `"false"` turns it off). Off with login on, accounts work only for those given `/skapakonto` or `/loggain`
- `ENABLE_AWAYGAMES` — Away game trip bookings
- `ENABLE_ANALYTICS` — Google Analytics
- `ENABLE_REWIND` — "Året som gått", the yearly rewind (needs `ENABLE_LOGIN`; admins see it even when off)
- `ENABLE_NOTIFICATIONS` — Web push notifications (`/notiser`, the nav link, the banners, the post-booking prompt; admins see `/notiser` even when off)

### Push notifications

Web push (VAPID). `PushDevice` is one browser that turned notifications on (`endpointHash` is unique; `userId` is whoever is signed in there, cleared on sign-out and account deletion; one boolean per topic: `awayGames`, `news`, `chronicles`, `announcements`, `myTrips`). `PushMessage` is one notification sent to an audience, and its unique `onceKey` is the once-only guard for automatic pushes (NULL for `ADMIN` and `TEST`). Code in `src/server/utils/push/` (`sendPush` in `send.ts`), router `notifications`, pages `/notiser` (users) and `/admin/notiser` (admins: compose, test to self, history). Installing: on iPhone push works only in the app on the home screen, so `/notiser` shows illustrated steps there (`IosInstallSteps`; in a social app's built-in browser, to open Safari first), and the installed app offers notifications once when it opens without them (`InstalledAppPrompt` in `_app`). Where the browser sends `beforeinstallprompt` (Chrome, Edge, Samsung Internet), `useInstallPrompt` (`src/utils/installPrompt.ts`) gives an "Installera appen" button on `/notiser` and in the phone menu. Env vars: `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `NEXT_PUBLIC_VAPID_PUBLIC_KEY`. Without the private key nothing is sent.

Triggers and once-keys:
- New trip (`new-trip:<eventId>`) and extra bus (`extra-bus:<busId>`, not within an hour of the announcement): after `cron.syncEvents`, by comparing trips before and after the sync (`tripAnnouncements.ts`).
- Few seats left (`few-seats:<eventId>:<number of buses>`) and cancellation reminder (`cancel-reminder:<eventId>`): `cron.sendTripNotifications` every 10 minutes, none at night in Stockholm (`tripReminders.ts`).
- News and chronicles (`post:<WordPress post ID>`): WordPress calls `cron.notifyWordpressPost` on publish; it sends only if the post's ACF field "Skicka notis" (`sendNotification` in WPGraphQL; empty means off) is ticked and the post is under a day old.
- New membership (`new-membership:<wordpressId>`, the WPGraphQL ID the three rows share; topic `announcements`, links to `/bli-medlem`), once it is on sale (`/bli-medlem` shows a membership from its `startDate`): after `cron.syncMemberships`, which WordPress calls when a membership is published, for each `wordpressId` the sync added that is already on sale; and from `cron.sendTripNotifications` for one whose `startDate` passed in the last day, so one published ahead of its season is announced when its sale opens, not at night (`membershipAnnouncements.ts`). Not on the first sync into an empty table, not for a membership that has already ended, and not with `ENABLE_MEMBERSHIPS` off.

WordPress side: the must-use plugin `deploy/wordpress/vss-push.php` (hooks only; active when `wp-config.php` defines `VSS_PUSH_ENABLED`, `VSS_APP_URL`, `VSS_CRON_KEY`). The ACF field is added in ACF itself, not in code. Rollout steps: "Push notifications rollout" in `deploy/README.md`. Tests mock the push service (`test/mocks/pushService.ts`) and wait for background sends with `settlePushes()` from `test/helpers/push.ts`.

### Rewind ("Året som gått")

A signed-in user's away trips per football year or bandy season (`/aret-som-gatt`). Code in `src/server/utils/rewind/` and `src/components/rewind/`. Sirius results are fetched from TheSportsDB (football) and scraped from Profixio (bandy) into `SiriusMatch` by `cron.syncSiriusMatches`; `SiriusMatch.team` (`MEN`/`WOMEN`, from each competition's config) keeps the women's team apart: its results are their own lists, and the match stats and cards are the men's team's for now. `VastraEvent.siriusMatch`/`sport` link a trip to its match (by opponent `teamKey`, worked out from the team names by `matchOpponent`, and kickoff within 36 h of departure, the men's match first; a trip keeps a match already played; admins fix the rest on `/admin/rewind`, which sets `matchLinkedManually`). A match its source stops listing gets `missingFromSourceSince` instead of being deleted, and is left out of linking and the season's stats. The WordPress event sync never touches these columns. Seasons, Profixio IDs and when each rewind opens (`REWINDS`) live in `src/server/utils/rewind/config.ts`; one-way distances from Uppsala and each city's coordinates (for the map) in `distances.ts`, team abbreviations in `teams.ts`. The cards are match tickets (`Ticket.tsx`, styles and animations in `rewind.module.css`); `RewindDeck` spins the ticket from one card to the next. The ticket is laid out at 340×560 (`TICKET_W`/`TICKET_H`) and scaled to fit the screen, so a card that fits once fits on every phone. The share image is `src/app/api/rewind/share-image/route.tsx` (`next/og`). Tests mock both sources (`test/mocks/theSportsDb.ts`, `test/mocks/profixio.ts`).

### SSR Data Prefetching

Use `createSSRHelper` from `src/utils/createSSRHelper.ts` to prefetch tRPC data in `getServerSideProps` / `getStaticProps`. This creates a server-side tRPC caller with the full context.

---

## Path Aliases

Configured in `tsconfig.json`:

- `~/*` → `./src/*`
- `~/atoms/*` → `./src/components/atoms/*`

Always use `~/` imports for project files.

---

## Database

- **MySQL** (MariaDB) running via Docker Compose locally
- Prisma schema: `prisma/schema.prisma`; the connection URL is set in `prisma.config.ts`
- Prisma 7 connects through the MariaDB driver adapter (`@prisma/adapter-mariadb`) in `src/server/db.ts`
- Prisma uses `relationMode = "prisma"` (no foreign key constraints at DB level)
- The client is generated to `src/generated/prisma` (gitignored). Import from `~/generated/prisma/client` in server code, and from `~/generated/prisma/browser` in anything a page or component can import (enums and model types). Importing `client` there pulls server-only code into the browser bundle and breaks `next build`.
- Key models: `User`, `Member`, `Membership`, `VastraEvent`, `Bus`, `Participant`, `ParticipantTransfer`, `StripePayment`, `StripeRefund`, `FotballGame`, `TicketSalesRecord`, `SiriusMatch`, `PushDevice`, `PushMessage`
- `User` is Better Auth's table (`name`, `emailVerified`, plus `firstName`, `lastName`, `phone`, `role`), with `Session`, `Account`, `Verification` and `Passkey` beside it. `StripePayment.payerEmail` (event and membership payments) and `StripePayment.membershipId` (membership payments) decide who sees a booking or a family membership. The `userId` columns on `Participant`, `StripePayment` and `StripeRefund` have no relation.
- Each WordPress membership (a season) is three `Membership` rows (`FAMILY`, `REGULAR`, `YOUTH`) sharing a `wordpressId`. Honorary membership is one hand-made `HONORARY` row that never ends (production's ends in 2970): after each `cron.syncMemberships` it takes the newest season's card (`imageUrl`, `textureUrl`; `updateHonoraryMemberships` in `src/server/utils/cron.ts`). Nothing is sent to its members. On `/admin/members` honorary members count in every season's view, as Heders even if they also paid for it (`memberList.ts`).
- After schema changes: `pnpm prisma db push` (dev) or `pnpm prisma migrate dev`
- Generate client: `pnpm prisma generate` (runs automatically on `postinstall`)

---

## Coding Guidelines

### General

- Use **TypeScript** strictly. No `any` types unless unavoidable.
- Validate all inputs with **Zod** schemas in tRPC procedures.
- Use the `~/` path alias for all imports.
- Environment variables must be declared in `src/env.mjs` with Zod validation.

### Components

- **shadcn/ui** components live in `src/components/ui/`. Do not modify them directly unless necessary; customize via Tailwind classes or wrapper components.
- Custom reusable components go in `src/components/atoms/` (simple) or `src/components/common/` (composite).
- Admin-specific components go in `src/components/admin/`.
- Use **Tailwind CSS** for all styling. Follow the existing CSS variable system for theming.
- Use `cn()` from `~/lib/utils` for conditional class merging.

### Server / API

- New tRPC procedures go in the appropriate router under `src/server/api/routers/`.
- Use the correct procedure type (`publicProcedure`, `adminProcedure`, etc.) based on auth requirements.
- Server-side helpers and business logic go in `src/server/utils/`.
- The tRPC context provides: `prisma`, `stripe`, `session`, `apolloClient`, `cronKey`.

### WordPress / GraphQL

- Add new GraphQL queries as `.gql` files in `src/server/wpGraphql/`.
- Run `pnpm compile` to regenerate TypeScript types.
- Use the `apolloClient` from the tRPC context to execute queries in routers.

### Payments

- Stripe checkout and payment intents are handled in `eventPayment` and `memberPayment` routers.
- Stripe webhooks are handled in `src/app/api/payment/stripeWebhook/route.ts` (App Router).
- Payment status tracking uses the `StripePayment` and `StripeRefund` models.
- Member price on trips comes from each passenger's email, not the form. A current membership (`endDate` not passed) gives member price to one seat per trip (`memberPriceFlags` in `src/server/utils/member/memberPrice.ts`). The form looks emails up with `eventPayment.membershipStatus` (100 an hour per IP, `null` over the limit); with the trip it also says whether the membership already holds a member seat there (`usedOnTrip`). Admins adding a passenger still tick it by hand.

### Forms

- Use **react-hook-form** with **@hookform/resolvers** (Zod) for form validation.
- Shared Zod schemas live in `src/utils/zodSchemas.ts`.

---

## Commands

| Command                | Purpose                                  |
| ---------------------- | ---------------------------------------- |
| `pnpm dev`             | Start development server                 |
| `pnpm build`           | Production build                         |
| `pnpm lint`            | Run ESLint                               |
| `pnpm test`            | Integration tests (Vitest, needs Docker) |
| `pnpm compile`         | Generate GraphQL types from `.gql` files |
| `pnpm watch`           | Watch mode for GraphQL codegen           |
| `pnpm dev:email`       | Preview email templates on port 3001     |
| `pnpm script <file>`   | Run a one-off script (`scripts/accounts/normalise-emails.ts`, `backfill-payer-emails.ts`, `scripts/rewind/backfill-sirius-matches.ts`; see `deploy/README.md`) |
| `pnpm prisma studio`   | Open Prisma Studio (database GUI)        |
| `pnpm prisma db push`  | Push schema changes to database          |
| `pnpm prisma generate` | Regenerate Prisma client                 |

---

## Testing

Integration tests live in `test/` and run with `pnpm test`. They use Vitest, a MariaDB started by Testcontainers, and MSW for Stripe and SES. See the "Integration tests" section in `README.md`.

- Call routers through `publicCaller()` / `userCaller()` / `adminCaller()` from `test/helpers/caller.ts`, and seed data with `test/helpers/factories.ts`.
- Drive Stripe with `fakeStripe` from `test/mocks/stripe.ts`. It sends signed webhooks to the real route. Never call the webhook handlers directly.
- Assert on the database through `prisma` from `test/helpers/db.ts`.
- Write a known, unfixed bug as `itKnownBug(...)` describing the intended behaviour. When you fix it, change it to `it(...)`.
- Book at member price with the email of `createCurrentMember()`. `publicCaller({ ip })` gives a caller an IP for per-IP limits.

---

## Locale

The application locale is **Swedish** (`sv-SE`). All date formatting uses `date-fns` with the Swedish locale set globally in `_app.tsx`. Routes and UI text are in Swedish.
