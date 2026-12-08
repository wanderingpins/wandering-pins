import { describe, expect, it } from "vitest";
import { requestedPhotoWidth, sizedPhotoSrc } from "./photo-src";

describe("requestedPhotoWidth", () => {
  const at = (qs: string) => requestedPhotoWidth(`https://www.wanderingpins.com/api/pins/1/photo${qs}`);

  it("is null when no width is asked for (original bytes)", () => {
    expect(at("")).toBeNull();
    expect(at("?v=abc")).toBeNull();
  });

  it("snaps up to the next allowed width", () => {
    expect(at("?w=160")).toBe(160);
    expect(at("?w=161")).toBe(320);
    expect(at("?w=300")).toBe(320);
    expect(at("?w=1")).toBe(160);
  });

  it("caps at the largest allowed width", () => {
    expect(at("?w=5000")).toBe(960);
  });

  it("ignores junk", () => {
    expect(at("?w=abc")).toBeNull();
    expect(at("?w=-5")).toBeNull();
    expect(at("?w=0")).toBeNull();
  });
});

describe("sizedPhotoSrc", () => {
  it("adds the version and width", () => {
    expect(sizedPhotoSrc("/api/pins/7/photo", 320, "ph_123")).toBe("/api/pins/7/photo?v=ph_123&w=320");
  });

  it("leaves the version out when unknown", () => {
    expect(sizedPhotoSrc("/api/holdings/h/photos/p", 160)).toBe("/api/holdings/h/photos/p?w=160");
    expect(sizedPhotoSrc("/api/holdings/h/photos/p", 160, null)).toBe("/api/holdings/h/photos/p?w=160");
  });

  it("keeps a query string the base already has", () => {
    expect(sizedPhotoSrc("/api/series/s/box-image?x=1", 640, 99)).toBe("/api/series/s/box-image?x=1&v=99&w=640");
  });
});
