# Västra Sidan

The website for **Västra Sidan**, a Swedish football supporters association. It's a full-stack Next.js app handling memberships, away-game trip bookings, news/chronicles sourced from WordPress, and an admin panel for managing members and events. The site and all its content are in **Swedish**.

## Tech stack

| Layer      | Technology                                               |
| ---------- | --------------------------------------------------------- |
| Framework  | [Next.js](https://nextjs.org) 16 (Pages Router)            |
| Language   | TypeScript (strict mode)                                   |
| API        | [tRPC](https://trpc.io) v11 + [TanStack Query](https://tanstack.com/query)                          |
| Database   | MySQL (MariaDB) via [Prisma](https://prisma.io) ORM                        |
| Auth       | [Better Auth](https://www.better-auth.com) (email codes, passkeys, database sessions) |
| Styling    | [Tailwind CSS](https://tailwindcss.com) + [shadcn/ui](https://ui.shadcn.com) (Radix primitives) |
| Forms      | react-hook-form + Zod validation                            |
| 3D/graphics| react-three-fiber, drei, rapier                             |
| Validation | Zod, with env vars validated via `@t3-oss/env-nextjs`      |
| Deployment | EC2 (Next.js standalone behind Apache), moving off Vercel  |

This project started from the [T3 Stack](https://create.t3.gg/) scaffold and has since grown well beyond it.

## Integrations

- **WordPress (headless CMS)** — editorial content (news, chronicles, away-game guides, season history) is fetched from a WordPress GraphQL endpoint via [Apollo Client](https://www.apollographql.com/docs/react). GraphQL documents live in `src/server/wpGraphql/*.gql`, with types generated into `src/types/wordpresstypes/graphql.ts` via [GraphQL Code Generator](https://the-guild.dev/graphql/codegen).
- **Stripe** — handles checkout and payments for memberships and away-game trips, including webhook-driven payment/refund tracking (`StripePayment`, `StripeRefund` models).
- **AWS SES** — transactional email delivery, with templates authored using [React Email](https://react.email).
- **Sentry** — error monitoring and performance tracing (client, server, and edge configs).
- **Google Analytics** — optional, toggled via a feature flag.

## Feature flags

Several features are gated behind `NEXT_PUBLIC_*` environment flags (see `src/utils/featureFlags.ts`):

- `NEXT_PUBLIC_ENABLE_MEMBERSHIPS` — membership signup/management
- `NEXT_PUBLIC_ENABLE_LOGIN` — user login
- `NEXT_PUBLIC_ENABLE_ACCOUNT_LINKS` — set to `false` to hide "Logga in"/"Skapa konto" and the emails' account link while login stays on, so only people given `/skapakonto` or `/loggain` find accounts (defaults to shown)
- `NEXT_PUBLIC_ENABLE_AWAYGAMES` — away-game trip bookings
- `NEXT_PUBLIC_ENABLE_ANALYTICS` — Google Analytics
- `NEXT_PUBLIC_ENABLE_REWIND` — "Året som gått", the yearly rewind of a user's away trips (needs login)

## Getting started

### Prerequisites

- Node.js and [pnpm](https://pnpm.io)
- [Docker](https://www.docker.com) (for the local MySQL database)

### 1. Install dependencies

```bash
pnpm install
```

This also runs `prisma generate` automatically via the `postinstall` hook.

pnpm only runs install scripts for dependencies listed in `pnpm.onlyBuiltDependencies` in `package.json`. If a new dependency needs its install script, add it there.

### 2. Configure environment variables

Copy `.env.example` to `.env` and fill in the values. The full schema (and which variables are required) is defined in `src/env.mjs`; at minimum you'll need credentials/keys for:

- Prisma (`DATABASE_URL`)
- Better Auth (`BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `PASSKEY_RP_ID`; `PASSKEY_RP_ID` is the site's domain, `localhost` in development). `WEBSITE_URL` is the only trusted origin, so it must be the URL you open the site on
- WordPress (`WORDPRESS_API_KEY`, `NEXT_PUBLIC_WORDPRESS_URL`)
- Stripe (`STRIPE_API_KEY`, `STRIPE_WEBHOOK_SECRET`, `NEXT_PUBLIC_STRIPE_API_KEY`)
- AWS SES (`AWS_CLIENT_ID`, `AWS_CLIENT_SECRET`, `ENABLE_AWS_SES_EMAILS`)
- Misc (`CRON_KEY`, `CANCELLATION_URL`, `MEMBERSHIP_URL`, `API_URL`, `BOOKING_EMAIL`, `WEBSITE_URL`)

Set `SKIP_ENV_VALIDATION=true` if you need to build without all variables present (e.g. for Docker builds).

### 3. Start the local database

```bash
docker-compose up -d
```

This starts a MariaDB container matching the `DATABASE_URL` expected in development.

### 4. Push the database schema

```bash
pnpm prisma db push
```

### 5. Run the dev server

```bash
pnpm dev
```

The app will be available at [http://localhost:3000](http://localhost:3000).

## Other useful commands

| Command                | Purpose                                               |
| ---------------------- | ----------------------------------------------------- |
| `pnpm build`           | Production build                                      |
| `pnpm lint`            | Run ESLint                                            |
| `pnpm test`            | Run the integration tests (needs Docker)              |
| `pnpm compile`         | Generate TypeScript types from WordPress `.gql` files |
| `pnpm watch`           | Watch mode for GraphQL codegen                        |
| `pnpm dev:email`       | Preview React Email templates on port 3001            |
| `pnpm prisma studio`   | Open Prisma Studio (database GUI)                     |
| `pnpm prisma generate` | Regenerate the Prisma client                          |

## Integration tests

The membership, event booking and Stripe flows are covered by integration tests in `test/`, run with [Vitest](https://vitest.dev):

```bash
pnpm test
```

Docker must be running. Each run:

- starts a throwaway MariaDB with [Testcontainers](https://testcontainers.com) (same image as `docker-compose.yaml`), pushes the Prisma schema and empties every table between tests;
- calls the tRPC routers directly (`test/helpers/caller.ts`) as an anonymous visitor, a user or an admin;
- intercepts all outgoing HTTP with [MSW](https://mswjs.io): a small stateful fake of the Stripe API (`test/mocks/stripe.ts`) and AWS SES (`test/mocks/ses.ts`). Any request that isn't mocked fails the test.

The tests play the Stripe side with `fakeStripe` (`succeedPayment`, `failPayment`, `settleCharge`, `completeRefund`, `refundFromDashboard`, `redeliver`). These deliver signed webhook events to the real route in `src/app/api/payment/stripeWebhook`, so the whole flow from booking through payment, cancellation and refund runs as it does in production.

Only `.env.test` is loaded, never `.env`, and the suite refuses to run against a non-local database.

Tests named `[known bug] …` (`itKnownBug`) describe the intended behaviour of bugs we haven't fixed yet. They're expected to fail: once a bug is fixed, Vitest reports the test as unexpectedly passing, and it should be turned into a normal `it`. Run `KNOWN_BUGS=show pnpm test` to see why each one fails.

## Deployment

The app is moving from [Vercel](https://vercel.com) to the EC2 box that already hosts MySQL and WordPress. It runs there as a Next.js standalone server behind Apache. See [`deploy/README.md`](./deploy/README.md) for how to deploy, roll back and operate it.

## More details

For a deeper look at the architecture, repository structure, and coding conventions, see [`AGENTS.md`](./AGENTS.md).
