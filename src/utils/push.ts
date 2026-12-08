export const PUSH_TOPICS = ["awayGames", "news", "chronicles", "announcements", "myTrips"] as const;
export type PushTopic = (typeof PUSH_TOPICS)[number];

/** Topics an audience can be picked by; `myTrips` instead goes to a trip's travellers. */
export const BROADCAST_TOPICS = ["awayGames", "news", "chronicles", "announcements"] as const;
export type BroadcastTopic = (typeof BROADCAST_TOPICS)[number];

export type PushTopics = Record<PushTopic, boolean>;

export const TOPIC_LABELS: Record<PushTopic, { label: string; description?: string }> = {
  awayGames: { label: "Bortaresor", description: "nya resor, extrabussar, få platser kvar" },
  news: { label: "Nyheter" },
  chronicles: { label: "Krönikor" },
  announcements: { label: "Från föreningen" },
  myTrips: { label: "Mina resor", description: "påminnelser om resor du är bokad på" }
};

const isHost = (host: string, suffix: string) => host === suffix || host.endsWith(`.${suffix}`);

/**
 * Whether a push address is one of the browser vendors' push services. The server sends to whatever
 * address a client registers, so anything else (internal addresses, other ports) is refused.
 */
export const isAllowedPushEndpoint = (endpoint: string): boolean => {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.port !== "" || url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  return (
    host === "fcm.googleapis.com" ||
    host.endsWith(".push.apple.com") ||
    host === "push.apple.com" ||
    host.endsWith(".push.services.mozilla.com") ||
    host.endsWith(".notify.windows.com")
  );
};
