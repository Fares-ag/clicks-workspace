/**
 * One country's HR settings: the company details printed on every HR
 * document, who signs them, the leave rules, the public holidays and the
 * payroll rules. One row per country, made with the defaults on first read.
 *
 * Nothing about the company is written in the code: the legal name,
 * registration number, address, bank and signatory are typed in here.
 */
const mongoose = require("mongoose");

const HrSettingsSchema = new mongoose.Schema(
  {
    company: {
      legalName: { type: String, default: "" },
      legalNameAr: { type: String, default: "" },
      registrationNo: { type: String, default: "" },
      addressLines: { type: [String], default: [] },
      email: { type: String, default: "" },
      website: { type: String, default: "" },
      phone: { type: String, default: "" },
      /** The short name in the footer of every document. */
      footerName: { type: String, default: "" },
    },
    signatory: {
      name: { type: String, default: "" },
      title: { type: String, default: "" },
    },
    leave: {
      annualDays: { type: Number, default: 21 },
      annualDaysAfter5Years: { type: Number, default: 28 },
      sickAfterMonths: { type: Number, default: 3 },
      sickFullPayDays: { type: Number, default: 14 },
      sickHalfPayDays: { type: Number, default: 28 },
    },
    /** 0 Sunday ... 6 Saturday. */
    weeklyDaysOff: { type: [Number], default: [5] },
    holidays: {
      type: [new mongoose.Schema({ day: String, name: String }, { _id: false })],
      default: [],
    },
    reminderDays: { type: [Number], default: [60, 30, 7, 0] },
    payroll: {
      /** Share of a technician's audited gross profit paid as commission. */
      commissionPercent: { type: Number, default: 0 },
      dayDivisor: { type: Number, default: 30 },
      maxDeductionPercent: { type: Number, default: 50 },
      maxLoanPercent: { type: Number, default: 10 },
      endOfServiceDaysPerYear: { type: Number, default: 21 },
      /** For the bank salary file. */
      employerId: { type: String, default: "" },
      payerId: { type: String, default: "" },
      payerBankCode: { type: String, default: "" },
      payerIban: { type: String, default: "" },
    },
    /** Each changes another app. All are off until HR switches them on. */
    switches: {
      blockOnLeave: { type: Boolean, default: false },
      blockExpiredDocuments: { type: Boolean, default: false },
      expiredGraceDays: { type: Number, default: 7 },
      officeCheckIn: { type: Boolean, default: false },
    },
    /**
     * Reading the details off an uploaded scan sends the scan to an outside
     * reading service. Off until an HR manager switches it on.
     */
    documentReading: {
      on: { type: Boolean, default: false },
      switchedBy: { type: String, default: "" },
      switchedAt: { type: Date, default: null },
    },
  },
  { timestamps: true }
);

HrSettingsSchema.index({ countryCode: 1 }, { unique: true });

// The market this row belongs to. Inside a market every query only sees that
// market's rows, and a new row is given that market.
// One row per country: the unique index below is the only one on it.
HrSettingsSchema.add({ countryCode: { type: String } });
HrSettingsSchema.plugin(require("./plugins/countryScope"), { stamp: true });

module.exports = mongoose.model("HrSettings", HrSettingsSchema);
