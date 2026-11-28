const mongoose = require("mongoose");

/**
 * What head office keeps for the whole group, in one row: the monthly budget
 * in US dollars and who gets the daily summary by email. It belongs to no
 * country, so it carries no country scope.
 */
const HeadOfficeSettingSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, default: "group" },
    /** What the group is expected to do each month, in US dollars. */
    budget: {
      monthlyRevenueUsd: { type: Number, default: null, min: 0 },
      monthlyProfitUsd: { type: Number, default: null },
      monthlyJobs: { type: Number, default: null, min: 0 },
    },
    /** The daily summary: yesterday in every country, by email. */
    digest: {
      enabled: { type: Boolean, default: false },
      to: { type: [String], default: [] },
      /** The hour it goes out, by Qatar's clock (0 to 23). */
      hour: { type: Number, default: 7, min: 0, max: 23 },
      /** The Qatar day it last went out for: one instance sends, once a day. */
      lastSentDay: { type: String, default: null },
      lastSentAt: { type: Date, default: null },
      lastError: { type: String, default: "" },
      /** Also email an urgent alert when it first appears (once a day per alert). */
      urgentToo: { type: Boolean, default: true },
      /** Urgent alerts already emailed: "2026-11-27|QA|sos_waiting". */
      urgentSent: { type: [String], default: [] },
    },
    /**
     * Where a phone is pointing the wall screen (the "telescope"), kept in the
     * row with key "wall". The wall follows it while it is fresh.
     */
    wallAim: {
      country: { type: String, default: null },
      lat: { type: Number, default: null },
      lng: { type: Number, default: null },
      km: { type: Number, default: null },
      at: { type: Date, default: null },
      by_name: { type: String, default: "" },
    },
    updated_by_name: { type: String, default: "" },
  },
  { timestamps: true }
);

module.exports = mongoose.model("HeadOfficeSetting", HeadOfficeSettingSchema);
