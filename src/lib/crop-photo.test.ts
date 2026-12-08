import { describe, expect, it } from "vitest";
import { centerSquareCrop, computeOutputSize } from "./crop-photo";

describe("computeOutputSize", () => {
  it("leaves a crop that already fits untouched", () => {
    expect(computeOutputSize(800, 600, 1600)).toEqual({ width: 800, height: 600 });
  });

  it("never upscales", () => {
    expect(computeOutputSize(200, 200, 1600)).toEqual({ width: 200, height: 200 });
  });

  it("downscales the longest side to maxDimension, preserving aspect ratio", () => {
    expect(computeOutputSize(3200, 1600, 1600)).toEqual({ width: 1600, height: 800 });
    expect(computeOutputSize(1600, 3200, 1600)).toEqual({ width: 800, height: 1600 });
  });

  it("handles a square crop", () => {
    expect(computeOutputSize(4000, 4000, 1600)).toEqual({ width: 1600, height: 1600 });
  });
});

describe("centerSquareCrop", () => {
  it("takes the middle of a landscape photo", () => {
    expect(centerSquareCrop(4000, 3000)).toEqual({ x: 500, y: 0, width: 3000, height: 3000 });
  });
  it("takes the middle of a portrait photo", () => {
    expect(centerSquareCrop(3000, 4000)).toEqual({ x: 0, y: 500, width: 3000, height: 3000 });
  });
  it("leaves a square photo alone", () => {
    expect(centerSquareCrop(1200, 1200)).toEqual({ x: 0, y: 0, width: 1200, height: 1200 });
  });
});
