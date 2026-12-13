/**
 * One person's day, where HR or the office check-in recorded something.
 *
 * Technicians need no rows: their day is read from the time they were online
 * in the app. A row exists for them only when HR marks the day (an absence
 * HR confirmed, a correction). Office staff get a row from the check-in
 * button, or from HR.
 */
const mongoose = require("mongoose");

const ATTENDANCE_MARKS = ["present", "late", "absent", "excused"];

const HrAttendanceDaySchema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: "HrEmployee", required: true },
    day: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    checkIn: { type: Date, default: null },
    checkOut: { type: Date, default: null },
    /** What HR decided for the day; empty when HR has not marked it. */
    mark: { type: String, enum: ["", ...ATTENDANCE_MARKS], default: "" },
    note: { type: String, default: "" },
    markedBy: { type: String, default: "" },
  },
  { timestamps: true }
);

HrAttendanceDaySchema.index({ employee: 1, day: 1 }, { unique: true });
HrAttendanceDaySchema.index({ countryCode: 1, day: 1 });

// The market this row belongs to. Inside a market every query only sees that
// market's rows, and a new row is given that market.
HrAttendanceDaySchema.add({ countryCode: { type: String, index: true } });
HrAttendanceDaySchema.plugin(require("./plugins/countryScope"), { stamp: true });

module.exports = mongoose.model("HrAttendanceDay", HrAttendanceDaySchema);
module.exports.ATTENDANCE_MARKS = ATTENDANCE_MARKS;
