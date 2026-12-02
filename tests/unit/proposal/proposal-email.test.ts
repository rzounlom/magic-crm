import { describe, expect, it } from "vitest";

import { CUSTOMER_PROPOSAL_FORBIDDEN_KEYS } from "@/modules/proposals/customer-contract";
import {
  PROPOSAL_EMAIL_LINK_PLACEHOLDER,
  buildProposalDeliveryEmail,
  buildProposalEmployeeResponseEmail,
  escapeEmailHtml,
  sanitizeEmailSubject,
} from "@/server/services/proposal/proposal-email";

import { makeExperience } from "./delivery-fixtures";

describe("proposal delivery email", () => {
  it("escapes employee-authored introduction, titles, and greeting", () => {
    const experience = makeExperience([
      { optionId: "o1", revisionId: "r1", title: `<img src=x onerror="alert(1)">` },
    ]);
    experience.event.customerGreetingName = "<b>Pat</b>";
    const email = buildProposalDeliveryEmail({
      experience,
      subject: "Your proposal",
      introduction: `Hello <script>alert("x")</script>\n\nSee you & soon`,
      accessUrl: "https://app.example.com/proposal/token123",
      replyTo: null,
    });
    expect(email.html).not.toContain("<script>");
    expect(email.html).not.toContain(`<img src=x`);
    expect(email.html).toContain("&lt;script&gt;");
    expect(email.html).toContain("&lt;b&gt;Pat&lt;/b&gt;");
    expect(email.html).toContain("See you &amp; soon");
    expect(email.text).toContain("View your proposal: https://app.example.com/proposal/token123");
  });

  it("renders a placeholder instead of a link for previews and rejects non-http links", () => {
    const experience = makeExperience([{ optionId: "o1", revisionId: "r1" }]);
    const preview = buildProposalDeliveryEmail({
      experience,
      subject: "s",
      introduction: null,
      accessUrl: null,
      replyTo: null,
    });
    expect(preview.html).toContain(escapeEmailHtml(PROPOSAL_EMAIL_LINK_PLACEHOLDER));
    expect(preview.html).not.toContain("<a href");
    const unsafe = buildProposalDeliveryEmail({
      experience,
      subject: "s",
      introduction: null,
      accessUrl: "javascript:alert(1)",
      replyTo: null,
    });
    expect(unsafe.html).not.toContain("javascript:");
  });

  it("never includes internal-only fields", () => {
    const experience = makeExperience([{ optionId: "o1", revisionId: "r1" }]);
    const email = buildProposalDeliveryEmail({
      experience,
      subject: "s",
      introduction: null,
      accessUrl: null,
      replyTo: null,
    });
    for (const key of CUSTOMER_PROPOSAL_FORBIDDEN_KEYS) {
      expect(email.html).not.toContain(key);
      expect(email.text).not.toContain(key);
    }
  });

  it("strips header-injection characters from subjects", () => {
    expect(sanitizeEmailSubject("Hello\r\nBcc: victim@example.com")).toBe("Hello Bcc: victim@example.com");
    expect(sanitizeEmailSubject("x".repeat(300))).toHaveLength(200);
  });

  it("escapes employee responses", () => {
    const email = buildProposalEmployeeResponseEmail({
      businessName: "Test & Co",
      customerGreetingName: "Pat",
      message: "<a href='x'>click</a>",
      accessUrl: null,
    });
    expect(email.html).not.toContain("<a href='x'>");
    expect(email.html).toContain("Test &amp; Co");
  });
});
