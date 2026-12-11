import type * as Sentry from "@sentry/nextjs";
import { captureException, captureMessage } from "@sentry/nextjs";
import { afterAll, afterEach, beforeAll, beforeEach, expect, vi } from "vitest";
import { resetEmailLimits } from "~/server/utils/accounts/emailLimits";
import { resetPushTestLimits } from "~/server/utils/push/testLimits";
import { settleLoginCodes } from "../helpers/auth";
import { settleCancellations } from "../helpers/cancellation";
import { prisma, resetDatabase } from "../helpers/db";
import { settlePushes } from "../helpers/push";
import { resetPushService } from "../mocks/pushService";
import { resetRevalidatedPaths } from "../mocks/revalidate";
import { resetSentEmails } from "../mocks/ses";
import { server } from "../mocks/server";
import { resetFakeStripe } from "../mocks/stripe";

// Mocked here, before anything imports the app, so tests can check what was reported to Sentry.
vi.mock("@sentry/nextjs", async (importOriginal) => ({
  ...(await importOriginal<typeof Sentry>()),
  captureException: vi.fn(),
  captureMessage: vi.fn()
}));

beforeAll(() => {
  // Any request we haven't mocked (Stripe, SES, WordPress, ...) fails the test.
  server.listen({ onUnhandledFrame: "error" });
});

beforeEach(async () => {
  await resetDatabase();
  resetFakeStripe();
  resetSentEmails();
  resetPushService();
  resetRevalidatedPaths();
  resetEmailLimits();
  resetPushTestLimits();
  vi.mocked(captureException).mockClear();
  vi.mocked(captureMessage).mockClear();
});

afterEach(async () => {
  // Sign-in codes are sent in the background: let them finish inside the test that asked
  await settleLoginCodes();
  // Refunds after cancelling a bus run in the background: let them finish inside their test
  await settleCancellations();
  await settlePushes();
  server.resetHandlers();
  // StripeRefund is append-only: the app may add rows, but never change them
  const changed = await prisma.stripeRefund.findMany({
    select: { id: true, status: true, createdAt: true, updatedAt: true }
  });
  expect(changed.filter((r) => r.updatedAt.getTime() !== r.createdAt.getTime())).toEqual([]);
});

afterAll(async () => {
  server.close();
  await prisma.$disconnect();
});
