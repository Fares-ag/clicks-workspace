const mongoose = require("mongoose");

/**
 * Job papers, per country: whether technicians send photos of their papers in
 * the app, and from which day. No row means off. See docs/specs/job-papers.md.
 */
const JobPapersSettingSchema = new mongoose.Schema(
  {
    enabled: { type: Boolean, default: false },
    /** The first day papers are asked for, YYYY-MM-DD in the country's calendar. */
    start_day: { type: String, default: "" },
    /** Trial phase: technicians may also hand their papers in at the office. */
    office: { type: Boolean, default: true },
    /** Technicians may ask for a salary advance in the app. */
    salary_advance: { type: Boolean, default: false },
    updated_by: { type: String, default: "" },
    history: {
      type: [
        new mongoose.Schema(
          {
            at: { type: Date, default: Date.now },
            by: { type: String, default: "" },
            enabled: { type: Boolean, default: false },
            start_day: { type: String, default: "" },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
  },
  { timestamps: true }
);

JobPapersSettingSchema.add({ countryCode: { type: String } });
JobPapersSettingSchema.index({ countryCode: 1 }, { unique: true });
JobPapersSettingSchema.plugin(require("./plugins/countryScope"), { stamp: true });

module.exports = mongoose.model("JobPapersSetting", JobPapersSettingSchema);
