import { type IncomingHttpHeaders } from "node:http";

const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

/**
 * The visitor's IP address. Behind the local Apache proxy it is the last X-Forwarded-For entry,
 * the one Apache appended; earlier entries come from the client and can be made up.
 */
export const clientIp = (req: {
  headers: IncomingHttpHeaders;
  socket: { remoteAddress?: string };
}): string | null => {
  const remote = req.socket.remoteAddress;
  const forwarded = req.headers["x-forwarded-for"];
  const header = Array.isArray(forwarded) ? forwarded.join(",") : forwarded;
  if (remote && LOOPBACK.has(remote) && header) {
    const last = header.split(",").at(-1)?.trim();
    if (last) return last;
  }
  return remote ?? null;
};
