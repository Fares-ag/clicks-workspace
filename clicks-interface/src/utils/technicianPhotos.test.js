import test from "node:test";
import assert from "node:assert/strict";
import { dataUrlToBlob, toDisplayPhotos, technicianIdOf, forgetDisplayPhotos } from "./technicianPhotos.js";

const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const OTHER = `data:image/jpeg;base64,${"QUJD".repeat(50)}`;

function env() {
  const made = [];
  const revoked = [];
  return {
    made,
    revoked,
    createUrl: (blob) => {
      made.push(blob);
      return `blob:test/${made.length}`;
    },
    revokeUrl: (url) => revoked.push(url),
    later: (fn) => fn(),
  };
}

test("picture text becomes a Blob of the same bytes and kind", async () => {
  const blob = dataUrlToBlob(PNG);
  assert.equal(blob.type, "image/png");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  assert.equal(bytes.length, 70);
  assert.deepEqual([...bytes.slice(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
  assert.equal(dataUrlToBlob("https://x.test/a.jpg"), null);
  assert.equal(dataUrlToBlob(null), null);
});

test("each photo gets a short address; a link is left as it is; an empty one is left out", () => {
  forgetDisplayPhotos();
  const e = env();
  const shown = toDisplayPhotos({ a: PNG, b: "https://x.test/b.jpg", c: "", d: null }, e);
  assert.deepEqual(shown, { a: "blob:test/1", b: "https://x.test/b.jpg" });
  assert.equal(e.made.length, 1);
});

test("a photo that did not change keeps its address; a changed one gets a new address and the old is let go", () => {
  forgetDisplayPhotos();
  const e = env();
  toDisplayPhotos({ a: PNG, b: OTHER }, e);
  const again = toDisplayPhotos({ a: PNG, b: OTHER }, e);
  assert.deepEqual(again, { a: "blob:test/1", b: "blob:test/2" });
  assert.equal(e.made.length, 2);

  const changed = toDisplayPhotos({ a: OTHER, b: OTHER }, e);
  assert.deepEqual(changed, { a: "blob:test/3", b: "blob:test/2" });
  assert.deepEqual(e.revoked, ["blob:test/1"]);
});

test("text that cannot be read as a picture is shown as it came", () => {
  forgetDisplayPhotos();
  const e = env();
  const broken = "data:image/png;base64,%%%not-base64%%%";
  assert.deepEqual(toDisplayPhotos({ a: broken }, e), { a: broken });
});

test("a technician's id under any of its names", () => {
  assert.equal(technicianIdOf({ _id: "1" }), "1");
  assert.equal(technicianIdOf({ id: "2" }), "2");
  assert.equal(technicianIdOf({ technicianId: "3" }), "3");
  assert.equal(technicianIdOf("4"), "4");
  assert.equal(technicianIdOf(null), "");
});
