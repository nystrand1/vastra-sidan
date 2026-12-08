import { setupServer } from "msw/node";
import { profixioHandlers } from "./profixio";
import { pushServiceHandlers } from "./pushService";
import { revalidateHandlers } from "./revalidate";
import { sesHandlers } from "./ses";
import { stripeHandlers } from "./stripe";
import { theSportsDbHandlers } from "./theSportsDb";

export const server = setupServer(
  ...stripeHandlers,
  ...sesHandlers,
  ...revalidateHandlers,
  ...theSportsDbHandlers,
  ...profixioHandlers,
  ...pushServiceHandlers
);
