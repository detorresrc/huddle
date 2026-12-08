import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("./db", () => ({ db: {} }));
vi.mock("./invitations", () => ({ findOpenInvitation: async () => null }));

const { inviteFromPath } = await import("./signup-policy");

describe("inviteFromPath", () => {
  it("reads team invite links and email invitations", () => {
    expect(inviteFromPath("/join/Q2w4uEYCBMaGKj7shesk4w")).toEqual({ kind: "code", value: "Q2w4uEYCBMaGKj7shesk4w" });
    expect(inviteFromPath("/invite/abcdefghijklmnopqrstuvwx")).toEqual({ kind: "token", value: "abcdefghijklmnopqrstuvwx" });
    expect(inviteFromPath("https://meet.example.com/join/Q2w4uEYCBMaGKj7shesk4w")).toEqual({ kind: "code", value: "Q2w4uEYCBMaGKj7shesk4w" });
  });

  it("ignores anything else", () => {
    expect(inviteFromPath("/teams")).toBeNull();
    expect(inviteFromPath("/join/short")).toBeNull();
    expect(inviteFromPath("/join/abc/../../admin")).toBeNull();
    expect(inviteFromPath("/join/has spaces in it")).toBeNull();
    expect(inviteFromPath(undefined)).toBeNull();
  });
});
