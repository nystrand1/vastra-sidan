import { captureMessage } from "@sentry/nextjs";
import { subHours } from "date-fns";
import type { PrismaClient } from "~/generated/prisma/client";
import type { apolloClient } from "~/server/utils/apolloClient";
import { revalidatePages } from "~/server/utils/revalidate";
import {
  GetChronicleForPushDocument,
  GetNewsPostForPushDocument
} from "~/types/wordpresstypes/graphql";
import { chronicleCopy, newsCopy } from "./copy";
import { sendPush } from "./send";

/** A post published longer ago than this is never announced, so editing an old post is silent. */
const MAX_AGE_HOURS = 24;

type PostType = "news" | "chronicle";

/**
 * Announces a WordPress post (called when it is published) to those following news or
 * chronicles. Returns "skipped" for a post that is missing, not published, older than a day,
 * or whose "Skicka notis" box isn't ticked: empty (`null`) means off, only an explicit tick
 * sends. Announcing the same post twice is harmless: the once-key is claimed by the first.
 */
export const notifyWordpressPost = async (
  prisma: PrismaClient,
  wordpress: typeof apolloClient,
  input: { postId: number; type: PostType },
  now = new Date()
): Promise<"sent" | "skipped"> => {
  const id = String(input.postId);
  const result =
    input.type === "news"
      ? await wordpress
          .query({ query: GetNewsPostForPushDocument, variables: { id } })
          .then(({ data, errors }) => ({
            errors,
            post: data?.newsPost && { ...data.newsPost, content: data.newsPost.newsContent }
          }))
      : await wordpress
          .query({ query: GetChronicleForPushDocument, variables: { id } })
          .then(({ data, errors }) => ({
            errors,
            post: data?.chronicle && {
              ...data.chronicle,
              content: data.chronicle.chronicleFields
            }
          }));
  if (result.errors?.length) {
    captureMessage(`WordPress returned errors for ${input.type} post ${id}`, {
      level: "error",
      extra: {
        postId: input.postId,
        type: input.type,
        errors: result.errors.map((error) => error.message)
      }
    });
    return "skipped";
  }
  const post = result.post;

  if (!post || post.status !== "publish") return "skipped";
  if (post.content?.sendNotification !== true) return "skipped";
  if (!post.dateGmt) return "skipped";
  // An unparsable date (say, one that already carries an offset) fails closed
  const published = new Date(`${post.dateGmt}Z`);
  if (Number.isNaN(published.getTime()) || published < subHours(now, MAX_AGE_HOURS)) {
    return "skipped";
  }

  const isNews = input.type === "news";
  const path = `${isNews ? "/nyheter" : "/kronikor"}/${post.slug}`;
  await revalidatePages(isNews ? ["/", "/nyheter", path] : ["/kronikor", path]);

  const copy = { title: post.content.title ?? "", text: post.content.text ?? "" };
  const sent = await sendPush(prisma, {
    kind: isNews ? "NEWS" : "CHRONICLE",
    onceKey: `post:${post.databaseId}`,
    audience: { type: "topic", topic: isNews ? "news" : "chronicles" },
    audienceLabel: isNews ? "Nyheter" : "Krönikor",
    path,
    ...(isNews ? newsCopy(copy) : chronicleCopy(copy))
  });
  return sent ? "sent" : "skipped";
};
