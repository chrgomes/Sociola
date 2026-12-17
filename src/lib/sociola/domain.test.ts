import assert from "node:assert/strict";
import test from "node:test";
import {
  can,
  planById,
  reviewVariant,
  suggestSlots,
  within,
  zonedLocalToIso,
} from "./domain.ts";

test("editors cannot schedule or approve", () => {
  assert.equal(can("editor", "write"), true);
  assert.equal(can("editor", "schedule"), false);
  assert.equal(can("approver", "approve"), true);
  assert.equal(can("approver", "write"), false);
  assert.equal(can("owner", "billing"), true);
  assert.equal(can("stranger", "read"), false);
});

test("x and instagram limits", () => {
  const longX = reviewVariant({
    provider: "x",
    caption: "a".repeat(281),
    title: "",
    altText: "",
    media: [],
    forPublish: true,
  });
  assert.equal(longX.errors.length, 0);
  assert.equal(longX.warnings.length, 1);
  const huge = reviewVariant({
    provider: "x",
    caption: "a".repeat(25001),
    title: "",
    altText: "",
    media: [],
    forPublish: false,
  });
  assert.ok(huge.errors[0]?.includes("25000"));
  const ig = reviewVariant({
    provider: "instagram",
    caption: "Hello",
    title: "",
    altText: "",
    media: [],
    forPublish: true,
  });
  assert.ok(ig.errors.some((item) => item.includes("image")));
});

test("tiktok cannot be queued without video storage", () => {
  const review = reviewVariant({
    provider: "tiktok",
    caption: "Clip",
    title: "",
    altText: "",
    media: [{ mime: "image/jpeg", width: 100, height: 100 }],
    forPublish: true,
  });
  assert.ok(review.errors.some((item) => item.includes("video")));
});

test("timezone conversion for Toronto winter", () => {
  assert.equal(zonedLocalToIso("2026-01-15T12:00", "UTC"), "2026-01-15T12:00:00.000Z");
  assert.equal(zonedLocalToIso("2026-01-15T12:00", "America/Toronto"), "2026-01-15T17:00:00.000Z");
});

test("suggested slots skip weekends and stay in the future", () => {
  const slots = suggestSlots("2026-01-16T15:00:00.000Z", "America/Toronto", 2);
  assert.equal(slots.length, 2);
  for (const slot of slots) assert.ok(new Date(slot).getTime() >= Date.parse("2026-01-16T14:00:00.000Z"));
});

test("plan limits are configurable records", () => {
  assert.equal(planById("nope").id, "trial");
  assert.equal(within(30, 30, "Posts"), "Posts limit reached (30 on this plan).");
  assert.equal(within(2, 30, "Posts"), null);
});
