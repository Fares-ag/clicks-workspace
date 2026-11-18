import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DOTS_MIN_ZOOM,
  HEAT_RADIUS_MAX_PX,
  HEAT_RADIUS_MIN_PX,
  HEAT_RAMP,
  estimateHeatPeak,
  heatKernelRadiusPx,
  heatLegendGradient,
  heatRampPixels,
  hotspotLabel,
  jobsInView,
  worldPixel,
} from "./heatScale.js";

describe("heat colours", () => {
  it("runs from see-through blue to nearly solid red", () => {
    const px = heatRampPixels();
    assert.equal(px.length, 256 * 4);
    assert.equal(px[3], 0); // nothing drawn where there are no jobs
    const top = [...px.slice(255 * 4, 256 * 4)];
    assert.ok(top[0] > top[2] * 3, "the top of the scale is red");
    assert.ok(top[3] > 220, "and close to solid");
    for (let i = 1; i < 256; i++) {
      assert.ok(px[i * 4 + 3] >= px[(i - 1) * 4 + 3], "opacity never drops as jobs increase");
    }
  });

  it("the legend uses the same stops as the layer", () => {
    const css = heatLegendGradient();
    assert.ok(css.startsWith("linear-gradient(90deg, "));
    const last = HEAT_RAMP[HEAT_RAMP.length - 1];
    assert.ok(css.endsWith(`rgb(${last[1]}, ${last[2]}, ${last[3]}) 100%)`));
  });
});

describe("how far a group of jobs spreads", () => {
  it("never shrinks below a readable blob", () => {
    for (let zoom = 8; zoom <= 18; zoom++) {
      for (const grid of [0.015, 0.008, 0.004, 0.0012, 0.0005]) {
        const r = heatKernelRadiusPx(grid, zoom);
        assert.ok(r >= HEAT_RADIUS_MIN_PX && r <= HEAT_RADIUS_MAX_PX, `zoom ${zoom} grid ${grid}`);
      }
    }
  });

  it("grows when zooming in on data loaded for a wider view", () => {
    // Zoom 11 data (0.004 degree squares) still on screen at zoom 14.
    assert.ok(heatKernelRadiusPx(0.004, 14) > heatKernelRadiusPx(0.004, 12));
    assert.ok(heatKernelRadiusPx(0.004, 12) > heatKernelRadiusPx(0.004, 11) - 0.001);
  });

  it("covers the neighbouring square at every zoom the server groups for", () => {
    const pairs = [[8, 0.015], [9, 0.008], [10, 0.008], [11, 0.004], [12, 0.004], [13, 0.0012], [14, 0.0012], [15, 0.0005], [16, 0.0005]];
    for (const [zoom, grid] of pairs) {
      const cellPx = grid * ((256 * 2 ** zoom) / 360);
      assert.ok(heatKernelRadiusPx(grid, zoom) >= cellPx * 1.5, `zoom ${zoom}`);
    }
  });
});

describe("the busiest spot", () => {
  const doha = { lat: 25.286, lng: 51.531 };

  // The estimate samples on a grid, so it can read up to about a tenth low.
  it("is the weight of a lone group", () => {
    const peak = estimateHeatPeak([{ ...doha, weight: 40 }], 11, 30);
    assert.ok(peak > 34 && peak <= 40, String(peak));
  });

  it("adds groups that sit on top of each other", () => {
    const peak = estimateHeatPeak(
      [{ ...doha, weight: 10 }, { ...doha, weight: 5 }, { lat: 25.0, lng: 51.2, weight: 3 }],
      11,
      30
    );
    assert.ok(peak > 12.7 && peak <= 15, String(peak));
  });

  it("does not add groups that are far apart", () => {
    const peak = estimateHeatPeak(
      [{ ...doha, weight: 10 }, { lat: 25.17, lng: 51.6, weight: 9 }],
      11,
      30
    );
    assert.ok(peak <= 10, String(peak));
  });

  it("drops as the same jobs spread out when zooming in", () => {
    const near = [];
    for (let i = 0; i < 20; i++) near.push({ lat: 25.286 + i * 0.0006, lng: 51.531, weight: 1 });
    const wide = estimateHeatPeak(near, 11, 30);
    const close = estimateHeatPeak(near, 15, 30);
    assert.ok(wide > close * 3, `${wide} vs ${close}`);
  });

  it("is never zero, so nothing is divided by it", () => {
    assert.equal(estimateHeatPeak([], 11, 30), 1);
    assert.equal(estimateHeatPeak(null, 11, 30), 1);
  });
});

describe("small helpers", () => {
  it("counts the jobs behind the heat", () => {
    assert.equal(jobsInView([{ weight: 3 }, { weight: 4 }, {}]), 8);
    assert.equal(jobsInView(undefined), 0);
  });

  it("names a busy area, or numbers it", () => {
    assert.equal(hotspotLabel({ name: " Al Sadd " }, 0), "Al Sadd");
    assert.equal(hotspotLabel({ name: null }, 2), "Area 3");
  });

  it("places Doha east and south of the map's origin", () => {
    const p = worldPixel(25.286, 51.531, 11);
    assert.ok(p.x > 0 && p.y > 0);
    assert.ok(worldPixel(25.286, 51.6, 11).x > p.x);
    assert.ok(worldPixel(25.4, 51.531, 11).y < p.y);
  });

  it("single jobs show from street level", () => {
    assert.ok(DOTS_MIN_ZOOM >= 14);
  });
});
