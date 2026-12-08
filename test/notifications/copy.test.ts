import { describe, expect, it } from "vitest";
import { excerpt, newMembershipCopy, newsCopy } from "~/server/utils/push/copy";

describe("push copy from WordPress text", () => {
  it("decodes HTML entities", () => {
    expect(
      excerpt("<p>Ett &#8211; tv&aring; &#8221;citat&#8221;&#8230; och&nbsp;mer &amp; mer</p>")
    ).toBe("Ett – två ”citat”… och mer & mer");
  });

  it("counts decoded characters when cutting", () => {
    // 40 x "&amp;" is 199 characters encoded but only 79 decoded
    const text = Array.from({ length: 40 }, () => "&amp;").join(" ");
    expect(excerpt(text, 100)).toBe(text.replaceAll("&amp;", "&"));
  });

  it("decodes the title", () => {
    expect(newsCopy({ title: "A &#8211; B", text: "x" }).title).toBe("Nyhet: A – B");
  });

  it("names the new membership", () => {
    expect(newMembershipCopy({ name: "Medlemskap 2027" })).toEqual({
      title: "Medlemskap 2027 är här!",
      body: "Bli medlem eller förnya ditt medlemskap nu!"
    });
    expect(newMembershipCopy({ name: "Medlemskap 2027 &#8211; Familj" }).title).toBe(
      "Medlemskap 2027 – Familj är här!"
    );
  });
});
