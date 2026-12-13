/**
 * A staff file: one per person who works for Sanad RSA in a country,
 * technicians and office staff alike.
 *
 * A technician's file is linked to their Technician account and an office
 * person's to their Admin or FinanceUser account, so the file follows the
 * login without holding a second copy of it. Pay is not here: see
 * HrCompensation. Bank details are here but never read by default.
 */
const mongoose = require("mongoose");

const { ObjectId } = mongoose.Schema.Types;
const EMPLOYEE_KINDS = ["technician", "office"];
const EMPLOYEE_STATUSES = ["active", "leaving", "left"];

const CheckSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    label: { type: String, required: true },
    done: { type: Boolean, default: false },
    doneAt: { type: Date, default: null },
    doneBy: { type: String, default: "" },
  },
  { _id: false }
);

const HrEmployeeSchema = new mongoose.Schema(
  {
    /** QA-0001: given once, never reused. */
    staffNo: { type: String, required: true, trim: true },
    kind: { type: String, enum: EMPLOYEE_KINDS, required: true },
    technician: { type: ObjectId, ref: "Technician", default: null },
    admin: { type: ObjectId, ref: "Admin", default: null },
    financeUser: { type: ObjectId, ref: "FinanceUser", default: null },

    name: { type: String, required: true, trim: true },
    nameAr: { type: String, default: "", trim: true },
    nationality: { type: String, default: "", trim: true },
    dateOfBirth: { type: Date, default: null },
    phone: { type: String, default: "", trim: true },
    email: { type: String, default: "", trim: true, lowercase: true },
    emergencyContact: {
      name: { type: String, default: "" },
      phone: { type: String, default: "" },
      relation: { type: String, default: "" },
    },

    jobTitle: { type: String, default: "", trim: true },
    jobTitleAr: { type: String, default: "", trim: true },
    team: { type: String, default: "", trim: true },
    manager: { type: ObjectId, ref: "HrEmployee", default: null },
    startDate: { type: Date, default: null },
    contractType: { type: String, enum: ["unlimited", "fixed", "part_time"], default: "unlimited" },
    contractEnd: { type: Date, default: null },
    probationEnd: { type: Date, default: null },
    shift: { type: String, default: "", trim: true },

    status: { type: String, enum: EMPLOYEE_STATUSES, default: "active" },
    lastWorkingDay: { type: Date, default: null },
    leavingReason: { type: String, default: "" },
    leavingChecklist: { type: [CheckSchema], default: [] },
    leftAt: { type: Date, default: null },

    /** Annual leave carried in when the file was opened, in days. */
    leaveOpening: {
      days: { type: Number, default: 0 },
      /** Leave is earned from this day; the start date when empty. */
      asOf: { type: Date, default: null },
    },

    /**
     * Where a fact on the file came from, when it was taken from a document
     * read off its scan: field name (nationality, dateOfBirth...) to the
     * document. Typing the field again removes its entry.
     */
    sources: {
      type: Map,
      of: new mongoose.Schema(
        {
          type: { type: String, default: "" },
          document: { type: ObjectId, ref: "HrDocument", default: null },
          at: { type: Date, default: null },
        },
        { _id: false }
      ),
      default: () => new Map(),
    },
    /**
     * Differences between the file and its documents that HR has looked at
     * and left as they are. `sig` is the values compared: a difference that
     * changes shows again.
     */
    looked: {
      type: [
        new mongoose.Schema(
          {
            key: { type: String, required: true },
            sig: { type: String, default: "" },
            note: { type: String, default: "" },
            by: { type: String, default: "" },
            at: { type: Date, default: Date.now },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    /** The decision on the probation that ended on `end`: passed, or extended (to the new probationEnd). */
    probation: {
      outcome: { type: String, enum: ["", "passed", "extended"], default: "" },
      end: { type: Date, default: null },
      note: { type: String, default: "" },
      by: { type: String, default: "" },
      at: { type: Date, default: null },
    },

    /** Where the salary is paid. Manager only; never read by default. */
    bank: {
      name: { type: String, default: "", select: false },
      iban: { type: String, default: "", select: false },
    },
    notes: { type: String, default: "" },
  },
  { timestamps: true }
);

HrEmployeeSchema.index({ countryCode: 1, staffNo: 1 }, { unique: true });
HrEmployeeSchema.index({ technician: 1 }, { unique: true, partialFilterExpression: { technician: { $type: "objectId" } } });
HrEmployeeSchema.index({ admin: 1 }, { unique: true, partialFilterExpression: { admin: { $type: "objectId" } } });
HrEmployeeSchema.index({ financeUser: 1 }, { unique: true, partialFilterExpression: { financeUser: { $type: "objectId" } } });
HrEmployeeSchema.index({ countryCode: 1, status: 1, kind: 1 });

// The market this row belongs to. Inside a market every query only sees that
// market's rows, and a new row is given that market.
HrEmployeeSchema.add({ countryCode: { type: String, index: true } });
HrEmployeeSchema.plugin(require("./plugins/countryScope"), { stamp: true });

module.exports = mongoose.model("HrEmployee", HrEmployeeSchema);
module.exports.EMPLOYEE_KINDS = EMPLOYEE_KINDS;
module.exports.EMPLOYEE_STATUSES = EMPLOYEE_STATUSES;
