import { afterEach, describe, expect, it, vi } from "vitest";

import {
  CAPTURED_EMAIL_LIMIT,
  CaptureEmailProvider,
  NullEmailProvider,
  ResendEmailProvider,
  clearCapturedEmails,
  createEmailProvider,
  getCapturedEmails,
  resolveEmailProviderMode,
} from "@/server/communications/email-provider";

afterEach(() => {
  clearCapturedEmails();
  vi.restoreAllMocks();
});

describe("capture email transport", () => {
  it("never touches the network and records the message", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const provider = new CaptureEmailProvider();
    const result = await provider.send({
      to: "pat@example.com",
      subject: "Hello",
      textBody: "Body",
      replyTo: "proposal+abc12345@example.test",
      idempotencyKey: "key-1",
    });
    expect(result).toEqual({ status: "SENT", provider: "capture", providerMessageId: "capture:key-1" });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(getCapturedEmails()).toHaveLength(1);
    expect(getCapturedEmails()[0]).toMatchObject({ to: "pat@example.com", replyTo: "proposal+abc12345@example.test" });
  });

  it("keeps a bounded ring buffer", async () => {
    const provider = new CaptureEmailProvider();
    for (let index = 0; index < CAPTURED_EMAIL_LIMIT + 5; index += 1) {
      await provider.send({ to: "a@example.com", subject: "s", textBody: "t", idempotencyKey: `k${index}` });
    }
    const captured = getCapturedEmails();
    expect(captured).toHaveLength(CAPTURED_EMAIL_LIMIT);
    expect(captured[0]?.idempotencyKey).toBe("k5");
  });

  it("resolves EMAIL_PROVIDER=capture and forces capture with the synthetic flag", () => {
    expect(resolveEmailProviderMode({ EMAIL_PROVIDER: "capture" })).toBe("capture");
    expect(resolveEmailProviderMode({ EMAIL_PROVIDER: "console", MAGICCRM_SYNTHETIC_EMAIL_CAPTURE: "1" })).toBe(
      "capture",
    );
    expect(
      resolveEmailProviderMode({
        EMAIL_PROVIDER: "resend",
        RESEND_API_KEY: "re_test",
        EMAIL_FROM: "a@example.com",
        MAGICCRM_SYNTHETIC_EMAIL_CAPTURE: "1",
      }),
    ).toBe("capture");
    expect(createEmailProvider({ MAGICCRM_SYNTHETIC_EMAIL_CAPTURE: "1" })).toBeInstanceOf(CaptureEmailProvider);
  });

  it("never falls through to Resend from capture or none", () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const creds = { RESEND_API_KEY: "re_test", EMAIL_FROM: "a@example.com" };
    expect(createEmailProvider({ ...creds, EMAIL_PROVIDER: "capture" }, fetchImpl)).toBeInstanceOf(CaptureEmailProvider);
    expect(createEmailProvider({ ...creds, EMAIL_PROVIDER: "none" }, fetchImpl)).toBeInstanceOf(NullEmailProvider);
    expect(createEmailProvider({ ...creds }, fetchImpl)).toBeInstanceOf(NullEmailProvider);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("passes replyTo to Resend only when present", async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const fetchImpl = vi.fn<typeof fetch>(async (_url, init) => {
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return new Response(JSON.stringify({ id: "msg_1" }), { status: 200 });
    });
    const provider = new ResendEmailProvider("re_test", "from@example.com", fetchImpl);
    await provider.send({ to: "a@example.com", subject: "s", textBody: "t", idempotencyKey: "k1" });
    await provider.send({
      to: "a@example.com",
      subject: "s",
      textBody: "t",
      idempotencyKey: "k2",
      replyTo: "reply@example.com",
    });
    expect(bodies[0]).not.toHaveProperty("reply_to");
    expect(bodies[1]).toMatchObject({ reply_to: "reply@example.com" });
  });
});
