import { describe, expect, it } from "vitest";
import { emailHtml } from "@/lib/email/html";

describe("the laid out version of an email", () => {
  it("turns blank lines into paragraphs and single breaks into lines", () => {
    const html = emailHtml("Hi Sam,\n\nOne\nTwo");
    expect(html).toContain(">Hi Sam,</p>");
    expect(html).toContain(">One<br>Two</p>");
  });

  it("links an address without the full stop after it", () => {
    const html = emailHtml("See https://example.edu/a?b=1&c=2.");
    expect(html).toContain('href="https://example.edu/a?b=1&amp;c=2"');
    expect(html).toContain("</a>.</p>");
  });

  it("never lets what a user wrote become markup", () => {
    const html = emailHtml('<img src=x onerror=alert(1)> https://a.edu/"onclick="x');
    expect(html).not.toContain("<img");
    expect(html).not.toContain('"onclick="');
    expect(html).toContain("&lt;img");
  });
});
