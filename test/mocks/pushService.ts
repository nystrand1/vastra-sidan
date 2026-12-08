import { http, HttpResponse } from "msw";

export interface PushRequest {
  endpoint: string;
  ttl: number;
  urgency: string | null;
  topic: string | null;
  vapid: boolean;
}

let pushRequests: PushRequest[] = [];
let statuses = new Map<string, number>();

export const resetPushService = () => {
  pushRequests = [];
  statuses = new Map();
};

/** Requests the app sent to the browsers' push services, in order. */
export const getPushRequests = () => pushRequests;

/** Makes the push service answer `status` for this endpoint (default 201). */
export const pushServiceResponds = (endpoint: string, status: number) => {
  statuses.set(endpoint, status);
};

const handle = http.post;
const record = async ({ request }: { request: Request }) => {
  pushRequests.push({
    endpoint: request.url,
    ttl: Number(request.headers.get("ttl")),
    urgency: request.headers.get("urgency"),
    topic: request.headers.get("topic"),
    vapid: (request.headers.get("authorization") ?? "").startsWith("vapid ")
  });
  return new HttpResponse(null, { status: statuses.get(request.url) ?? 201 });
};

export const pushServiceHandlers = [
  handle("https://fcm.googleapis.com/fcm/send/:token", record),
  handle("https://web.push.apple.com/:token", record)
];
