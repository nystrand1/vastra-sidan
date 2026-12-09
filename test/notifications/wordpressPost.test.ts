import { captureMessage } from "@sentry/nextjs";
import { subDays } from "date-fns";
import { HttpResponse } from "msw";
import { graphql } from "msw/graphql";
import { describe, expect, it } from "vitest";
import { apolloClient } from "~/server/utils/apolloClient";
import { cronCaller, publicCaller } from "../helpers/caller";
import { prisma } from "../helpers/db";
import { createPushDevice } from "../helpers/factories";
import { settlePushes } from "../helpers/push";
import { getPushRequests } from "../mocks/pushService";
import { getRevalidatedPaths } from "../mocks/revalidate";
import { server } from "../mocks/server";

const gmt = (date: Date) => date.toISOString().replace(/\.\d{3}Z$/, "");

const wordpress = graphql.link("http://wordpress.test/graphql");

type Fields = {
  title?: string;
  text?: string;
  sendNotification?: boolean | null;
};

const post = ({
  id = 5,
  slug = "ett-inlagg",
  status = "publish",
  dateGmt = gmt(new Date()),
  ...fields
}: Fields & { id?: number; slug?: string; status?: string; dateGmt?: string } = {}) => ({
  databaseId: id,
  slug,
  status,
  dateGmt,
  fields: {
    title: "Rubriken",
    text: "<p>Texten i inlägget</p>",
    sendNotification: true,
    ...fields
  }
});

type Post = ReturnType<typeof post>;

const wordpressReturns = (type: "news" | "chronicle", found: Post | null) =>
  server.use(
    type === "news"
      ? wordpress.query("GetNewsPostForPush", () =>
          HttpResponse.json({
            data: {
              newsPost: found && {
                __typename: "NewsPost",
                databaseId: found.databaseId,
                slug: found.slug,
                status: found.status,
                dateGmt: found.dateGmt,
                newsContent: { __typename: "NewsContent", ...found.fields }
              }
            }
          })
        )
      : wordpress.query("GetChronicleForPush", () =>
          HttpResponse.json({
            data: {
              chronicle: found && {
                __typename: "Chronicle",
                databaseId: found.databaseId,
                slug: found.slug,
                status: found.status,
                dateGmt: found.dateGmt,
                chronicleFields: { __typename: "ChronicleFields", ...found.fields }
              }
            }
          })
        )
  );

const notify = async (type: "news" | "chronicle", found: Post | null, postId = 5) => {
  wordpressReturns(type, found);
  const result = await cronCaller({ wordpress: apolloClient }).cron.notifyWordpressPost({
    postId,
    type
  });
  await settlePushes();
  return result;
};

const messages = () => prisma.pushMessage.findMany();

describe("announcing WordPress posts", () => {
  it("announces a newly published news post once", async () => {
    await createPushDevice();
    expect(await notify("news", post())).toBe("sent");
    expect(await notify("news", post())).toBe("skipped");

    expect(await messages()).toMatchObject([
      {
        kind: "NEWS",
        onceKey: "post:5",
        audience: "Nyheter",
        title: "Nyhet: Rubriken",
        body: "Texten i inlägget"
      }
    ]);
    const [message] = await messages();
    expect(message!.url).toContain("/nyheter/ett-inlagg");
    expect(getRevalidatedPaths()).toEqual(
      expect.arrayContaining(["/", "/nyheter", "/nyheter/ett-inlagg"])
    );
  });

  it("announces a chronicle to those following Krönikor", async () => {
    await createPushDevice({ topics: { chronicles: false } });
    const on = await createPushDevice({ topics: { chronicles: true } });

    expect(await notify("chronicle", post({ slug: "en-kronika" }))).toBe("sent");

    const [message] = await messages();
    expect(message).toMatchObject({
      kind: "CHRONICLE",
      audience: "Krönikor",
      title: "Ny krönika: Rubriken"
    });
    expect(message!.url).toContain("/kronikor/en-kronika");
    expect(getPushRequests().map((r) => r.endpoint)).toEqual([on.endpoint]);
    expect(getRevalidatedPaths()).toEqual(
      expect.arrayContaining(["/kronikor", "/kronikor/en-kronika"])
    );
  });

  it("skips posts with Skicka notis unticked, drafts and missing posts", async () => {
    await createPushDevice();
    expect(await notify("news", post({ sendNotification: false }))).toBe("skipped");
    expect(await notify("news", post({ status: "draft" }))).toBe("skipped");
    expect(await notify("news", null)).toBe("skipped");
    expect(await messages()).toEqual([]);
  });

  it("treats a post without the field as unticked", async () => {
    await createPushDevice();
    expect(await notify("news", post({ sendNotification: null }))).toBe("skipped");
    expect(await messages()).toEqual([]);
  });

  it("never announces an old post when it is edited", async () => {
    await createPushDevice();
    const old = post({ dateGmt: gmt(subDays(new Date(), 2)) });
    expect(await notify("news", old)).toBe("skipped");
    expect(await messages()).toEqual([]);
  });

  it("skips a post whose date already has an offset", async () => {
    await createPushDevice();
    expect(await notify("news", post({ dateGmt: "2026-12-08T10:00:00+00:00" }))).toBe("skipped");
    expect(await messages()).toEqual([]);
    expect(getPushRequests()).toEqual([]);
  });

  it("decodes entities in the title", async () => {
    await createPushDevice();
    expect(await notify("news", post({ title: "A &#8211; B" }))).toBe("sent");
    expect((await messages())[0]!.title).toBe("Nyhet: A – B");
  });

  it("reports GraphQL errors and skips", async () => {
    await createPushDevice();
    server.use(
      wordpress.query("GetNewsPostForPush", () =>
        HttpResponse.json({ data: null, errors: [{ message: "Kaboom" }] })
      )
    );
    const result = await cronCaller({ wordpress: apolloClient }).cron.notifyWordpressPost({
      postId: 5,
      type: "news"
    });
    expect(result).toBe("skipped");
    expect(captureMessage).toHaveBeenCalledTimes(1);
    expect(captureMessage).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ extra: expect.objectContaining({ postId: 5, type: "news" }) })
    );
  });

  it("only the cron key can call it", async () => {
    await expect(
      publicCaller().cron.notifyWordpressPost({ postId: 5, type: "news" })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
});
