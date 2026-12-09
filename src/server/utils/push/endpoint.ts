import { createHash } from "node:crypto";

/** What `PushDevice.endpointHash` holds: the endpoint is TEXT, which can't be uniquely indexed. */
export const hashEndpoint = (endpoint: string) =>
  createHash("sha256").update(endpoint).digest("hex");
