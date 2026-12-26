const mongoose = require("mongoose");
const { ALL_JOB_TYPES } = require("../constants/jobTypes");

const JobSchema = new mongoose.Schema(
  {
    /**
     * The market this row belongs to (see models/Country.js).
     * The default only keeps old code paths working: every new row sets it.
     * Rows from before markets existed have no value and are read as "QA".
     */
    countryCode: { type: String, default: "QA", index: true },
    /** Copied from the market when the job is created, so a later change to the
     *  market never alters what an old job or its receipt says. */
    currency: { type: String, default: "QAR" },
    legalName: { type: String, default: "" },
    // Technician-entered Job ID (typed in before completing the job). This is
    // the job's display name everywhere (finance, admin, business portal, both
    // apps); legacy rows are blank and clients fall back to "#" + last 6 of _id.
    job_reference: { type: String, default: "", trim: true, maxlength: 64, index: true },
    clientName: { type: String, required: true },
    clientMobileNumber: { type: String, required: true },
    clientEmail: { type: String, default: "" },
    customer_id: { type: mongoose.Schema.Types.ObjectId, ref: "Customer" },
    customer_vehicle_id: { type: mongoose.Schema.Types.ObjectId, ref: "CustomerVehicle" },
    // Vehicle snapshot (same fields collected on admin Add Job)
    vehicleMake: { type: String, default: "" },
    vehicleModel: { type: String, default: "" },
    vehicleYear: { type: Number, default: null },
    licensePlate: { type: String, default: "" },
    vinNumber: { type: String, default: "" },
    issue: { type: String, required: true },
    location: { type: String, required: true },
    // Parsed GeoJSON Point from location string — [longitude, latitude]
    // Only set when both type and coordinates are present (no partial default).
    locationCoordinates: {
      type: {
        type: String,
        enum: ["Point"],
      },
      coordinates: {
        type: [Number],
      },
    },
    dateTime: { type: Date, required: true },
    jobType: {
      type: String,
      enum: ALL_JOB_TYPES,
      required: true
    },
    assignedTechnician: { type: mongoose.Schema.Types.ObjectId, ref: "Technician" },
    price: { type: Number, min: 0 },
    source: { type: mongoose.Schema.Types.ObjectId, ref: "Source", required: true },
    subSource: { type: String, default: "" },
    // Partner acquisition attribution (set when job credits a Partner)
    partner_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Partner",
      default: null,
    },
    // Job Status Flow: pending → assigned → accepted → en_route → arrived → in_progress → completed
    // Hold branch: accepted|en_route|arrived|in_progress → on_hold → (resume restores prior status)
    // Terminals: completed | cancelled
    job_status: {
      type: String,
      enum: ["pending", "assigned", "accepted", "en_route", "arrived", "in_progress", "on_hold", "completed", "cancelled"],
      default: "pending"
    },
    // Separate Payment Status: unpaid → paid → (partially_)refunded
    payment_status: {
      type: String,
      enum: ["unpaid", "paid", "partially_refunded", "refunded"],
      default: "unpaid"
    },
    // Timestamps for job flow tracking
    assigned_at: { type: Date },
    accepted_at: { type: Date },
    en_route_at: { type: Date },
    arrived_at: { type: Date },
    started_at: { type: Date },
    completed_at: { type: Date },
    // Where the technician's phone was when they tapped Start Job and when
    // they completed the job (owner, 27 Nov 2026). A job can start in one
    // place and be finished in another: started in Doha, taken to a garage,
    // delivered and completed in Al Khor. `area` is the name of the area
    // around the point, filled in shortly after; it may stay empty.
    started_location: {
      type: new mongoose.Schema(
        {
          latitude: { type: Number, required: true },
          longitude: { type: Number, required: true },
          area: { type: String, default: "" },
          at: { type: Date, default: Date.now },
        },
        { _id: false }
      ),
      default: undefined,
    },
    completed_location: {
      type: new mongoose.Schema(
        {
          latitude: { type: Number, required: true },
          longitude: { type: Number, required: true },
          area: { type: String, default: "" },
          at: { type: Date, default: Date.now },
        },
        { _id: false }
      ),
      default: undefined,
    },
    paid_at: { type: Date },
    // Cancellation audit — admin UI (JobDetails "Cancellation Reason") reads these.
    // Without the declarations strict mode silently dropped every write.
    cancelled_at: { type: Date, default: null },
    cancellation_reason: { type: String, default: "" },
    cancelled_by: {
      type: String,
      enum: ["admin", "technician", "customer"],
      default: undefined,
    },
    cancel_fee_due: { type: Boolean, default: false },
    // Refund decision recorded when a PAID job is cancelled (scenario 51).
    // The Refund itself is created by the WS-D refunds service.
    cancellation_refund: {
      decision: {
        type: String,
        enum: ["full", "partial", "none"],
        default: undefined,
      },
      amount: { type: Number, default: null, min: 0 },
      reason: { type: String, default: "", maxlength: 1000 },
      decided_by: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Admin",
        default: null,
      },
      decided_at: { type: Date, default: null },
      // The refund case opened for this decision (refunds.requestRefund), or
      // why opening it failed so finance can finish it by hand.
      refund_id: { type: mongoose.Schema.Types.ObjectId, ref: "Refund", default: null },
      request_error: { type: String, default: null, maxlength: 500 },
      request_error_code: { type: String, default: null },
    },
    // Free-text address typed by dispatch. For SOS jobs the coordinates come
    // from the customer's GPS pin and this is a label only (scenario 34).
    location_label: { type: String, default: "", maxlength: 500 },
    // The customer's or caller's note for the technician ("Basement B2, slot
    // 45, gate code 1234"): from a booking, or typed by dispatch.
    customer_note: { type: String, default: "", maxlength: 500 },
    garage: {
      phase: {
        type: String,
        enum: ["at_garage", "returning"],
        default: undefined,
      },
      name: { type: String, default: "", maxlength: 200 },
      reason: { type: String, default: "", maxlength: 2000 },
      expected_ready_at: { type: Date, default: null },
      sent_at: { type: Date, default: null },
      ready_at: { type: Date, default: null },
    },
    // On-hold audit — resume restores status_before_hold; hold_reason is kept after resume.
    status_before_hold: { type: String, default: null },
    on_hold_at: { type: Date, default: null },
    hold_reason: { type: String, maxlength: 2000, default: "" },
    scheduled_return_at: { type: Date, default: null },
    held_by: {
      type: String,
      enum: ["admin", "technician"],
      default: undefined,
    },
    resumed_at: { type: Date, default: null },
    // Technician-initiated hold request — job stays active until admin approves.
    hold_request: {
      status: {
        type: String,
        enum: ["pending", "approved", "rejected", null],
        default: undefined,
      },
      reason: { type: String, maxlength: 2000, default: "" },
      requested_at: { type: Date, default: null },
      requested_by: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Technician",
        default: null,
      },
      decided_at: { type: Date, default: null },
      decided_by: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Admin",
        default: null,
      },
      decision_note: { type: String, maxlength: 2000, default: "" },
    },
    task_description: { type: String },
    rejection_reasons: [{ type: String }],
    rejection_description: { type: String, maxlength: 500 },
    // membership: fully covered by a plan; waived: nothing collected by decision.
    // pay_later: completed, customer will pay after the visit.
    payment_method: {
      type: String,
      enum: ["card", "wallet", "cash", "fawran", "membership", "waived", "pay_later"],
    },
    /** Amount actually collected when the job was marked paid. */
    paid_amount: { type: Number, default: null },
    refunded_amount: { type: Number, default: 0, min: 0 },
    /** PaymentAttempt whose capture paid this job (card). */
    paid_attempt_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PaymentAttempt",
      default: null,
    },
    /** Finance/admin reference for payments confirmed outside the provider. */
    payment_reference: { type: String, default: "" },
    paid_by: {
      type: { type: String, default: undefined },
      id: { type: mongoose.Schema.Types.ObjectId, default: undefined },
    },
    /** True while a card checkout is pending: repairs and price are frozen. */
    price_locked: { type: Boolean, default: false },
    /** Short per-job checkout mutex (createSession). */
    payment_lock_until: { type: Date, default: null },
    payment_flags: {
      amount_mismatch: { type: Boolean, default: false },
      duplicate_capture: { type: Boolean, default: false },
    },
    deleted_at: { type: Date, default: null },
    deleted_by: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", default: null },
    skipcash: {
      payment_id: { type: String, default: "" },
      pay_url: { type: String, default: "" },
      transaction_id: { type: String, default: "" },
      status_id: { type: Number, default: null },
      visa_id: { type: String, default: "" },
      amount: { type: String, default: "" },
      created_at: { type: Date, default: null },
    },
    membership: {
      cover: {
        type: String,
        enum: ["none", "included", "discounted"],
        default: "none",
      },
      discountPercent: { type: Number, default: 0, min: 0, max: 100 },
      included: { type: Boolean, default: false },
      subscription_id: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "CustomerSubscription",
        default: null,
      },
      consumedAt: { type: Date, default: null },
      /** Quota held for this job at creation (see reserveMembershipQuota). */
      reserved_at: { type: Date, default: null },
      reserved_key: { type: String, default: "" },
      released_at: { type: Date, default: null },
      /** When the covered visit takes place, and its Qatar day number. */
      visit_at: { type: Date, default: null },
      visit_day: { type: Number, default: null },
      /** Set when the customer cancelled too late and the visit counted as used. */
      forfeited_at: { type: Date, default: null },
    },
    /**
     * The SOS inspection fee (services/inspectionFee.js). "due": the job is
     * held (pending, no technician) until the customer pays. "none": this job
     * never had one.
     */
    inspection_fee: {
      status: {
        type: String,
        enum: ["none", "due", "paid", "waived", "expired", "refunded"],
        default: "none",
      },
      amount: { type: Number, default: 0, min: 0 },
      /** The technician dispatch chose; assigned when the fee is settled. */
      technician_id: { type: mongoose.Schema.Types.ObjectId, ref: "Technician", default: null },
      requested_at: { type: Date, default: null },
      due_until: { type: Date, default: null },
      paid_at: { type: Date, default: null },
      attempt_id: { type: mongoose.Schema.Types.ObjectId, ref: "PaymentAttempt", default: null },
      expired_at: { type: Date, default: null },
      waived_at: { type: Date, default: null },
      waived_by: { type: mongoose.Schema.Types.ObjectId, default: null },
      waived_reason: { type: String, default: "" },
      /** Not paid by card: the fee is a line on the bill instead. */
      collect_on_site: { type: Boolean, default: false },
      on_site_line_at: { type: Date, default: null },
      refund_id: { type: mongoose.Schema.Types.ObjectId, ref: "Refund", default: null },
      refunded_at: { type: Date, default: null },
    },
    rating: { type: Number, min: 1, max: 5 },
    rating_description: { type: String, maxlength: 500, default: "" },
    /** First rating; the customer may edit it for 24 h after this (scenario 76). */
    rated_at: { type: Date, default: null },
    rating_edited_at: { type: Date, default: null },
    /** The app asked for a rating on resume — it asks once, never again. */
    rating_prompted_at: { type: Date, default: null },
    sos_request_id: { type: mongoose.Schema.Types.ObjectId, ref: "SOSRequest" },
    service_request_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ServiceRequest",
    },
    lead_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Lead",
      default: null,
    },
    // Business portal — set when the job was submitted via a business portal
    business_id: { type: mongoose.Schema.Types.ObjectId, ref: "Business" },
    businessName: { type: String },
    /**
     * Insurer cover (services/insurerCover.js): set when the car is on an
     * insurer's covered list at the time the job is made. `covered` says the
     * insurer pays for this visit; false with a `reason` when the car is the
     * insurer's but this visit is not covered (limit used, service not in
     * the contract).
     */
    insurer: {
      insurer_id: { type: mongoose.Schema.Types.ObjectId, ref: "Insurer", default: null },
      insurerName: { type: String, default: "" },
      /** The number the insurer and dispatch quote for this case ("SAN-00012"). */
      caseNumber: { type: String, default: "", trim: true },
      covered_vehicle_id: { type: mongoose.Schema.Types.ObjectId, ref: "CoveredVehicle", default: null },
      // The plate as the insurer wrote it on its list (a job's own plate loses its spaces).
      plate: { type: String, default: "" },
      covered: { type: Boolean, default: false },
      reason: { type: String, default: "" },
      policyNumber: { type: String, default: "", trim: true },
      claimNumber: { type: String, default: "", trim: true, maxlength: 80 },
      checked_at: { type: Date, default: null },
      /** The insurer's staff member who opened the case on their portal. */
      opened_by: { type: mongoose.Schema.Types.ObjectId, ref: "InsurerUser", default: null },
      /** When the insurer (or its customer) asked: arrival is measured from here. */
      requested_at: { type: Date, default: null },
      /** Why the case arrived after the contract's promise, typed by Sanad's office; on the insurer's monthly report. */
      late_reason: { type: String, default: "", trim: true, maxlength: 200 },
      /**
       * A dealership's car is towed to the dealership's own service centre
       * (services/dealerCover.js): which one, and when its After-sales team
       * received the car, had it ready and gave it back. An insurer's towed
       * car goes to one of the insurer's garages, picked by its tow rules
       * (services/towRules.js). Only on such jobs.
       */
      towDestination: {
        type: new mongoose.Schema(
          {
            branch_id: { type: mongoose.Schema.Types.ObjectId, ref: "DealerBranch", default: null },
            name: { type: String, default: "", maxlength: 160 },
            address: { type: String, default: "", maxlength: 400 },
            location: { lat: { type: Number, default: null }, lng: { type: Number, default: null } },
            distance_km: { type: Number, default: null },
            received_at: { type: Date, default: null },
            ready_at: { type: Date, default: null },
            returned_at: { type: Date, default: null },
            /**
             * An insurer's garage (services/towRules.js): its kind, how the
             * place was chosen ("rule", "nearest", "office", "driver") and
             * the rule that chose it.
             */
            kind: { type: String, default: "", maxlength: 20 },
            chosen_by: { type: String, default: "", maxlength: 20 },
            rule: {
              id: { type: String, default: "" },
              name: { type: String, default: "", maxlength: 120 },
            },
            /** Every change of place after the first, with its reason; the insurer sees them. */
            changes: {
              type: [
                new mongoose.Schema(
                  {
                    from_name: { type: String, default: "", maxlength: 160 },
                    to_name: { type: String, default: "", maxlength: 160 },
                    reason: { type: String, default: "", maxlength: 300 },
                    by: { type: String, default: "", maxlength: 20 },
                    by_name: { type: String, default: "", maxlength: 120 },
                    at: { type: Date, default: null },
                  },
                  { _id: false }
                ),
              ],
              default: undefined,
            },
            /** The open hire car and the booked return of this car (services/dealerCars.js). */
            hire_id: { type: mongoose.Schema.Types.ObjectId, ref: "HireCar", default: null },
            return_id: { type: mongoose.Schema.Types.ObjectId, ref: "DealerCarMove", default: null },
            /** The owner does not need a hire car. */
            hireSkipped: {
              type: new mongoose.Schema(
                { at: { type: Date, default: null }, by_name: { type: String, default: "", maxlength: 120 } },
                { _id: false }
              ),
              default: undefined,
            },
            /** When the dealership's service team was told the car is coming. */
            advised_at: { type: Date, default: null },
            /**
             * The repair order the dealership's service advisor opened for
             * the car (the Won back report counts these).
             */
            repairOrder: {
              type: new mongoose.Schema(
                {
                  number: { type: String, default: "", maxlength: 60 },
                  value: { type: Number, default: 0, min: 0 },
                  kind: { type: String, enum: ["paid", "warranty", "goodwill"], default: "paid" },
                  /** The owner had not visited for a year or more. */
                  lapsed: { type: Boolean, default: false },
                  opened_at: { type: Date, default: null },
                  by: { type: mongoose.Schema.Types.ObjectId, ref: "InsurerUser", default: null },
                  by_name: { type: String, default: "", maxlength: 120 },
                },
                { _id: false }
              ),
              default: undefined,
            },
          },
          { _id: false }
        ),
        default: undefined,
      },
    },
    /**
     * A car a Sanad driver moves for a dealership (services/dealerCars.js):
     * a repaired car back to its owner, or a hire car out. Not a breakdown,
     * so it is never the dealership's case and never uses a covered visit.
     */
    dealerMove: {
      insurer_id: { type: mongoose.Schema.Types.ObjectId, ref: "Insurer", default: null },
      insurerName: { type: String, default: "" },
      move_id: { type: mongoose.Schema.Types.ObjectId, ref: "DealerCarMove", default: null },
      kind: { type: String, default: "", maxlength: 20 },
      caseNumber: { type: String, default: "" },
    },
    /**
     * A technician advised the car's owner to visit the workshop (POST
     * /api/jobs/:id/visit-advised). Sent back to the dealership whose car it
     * is; its After-sales team calls the owner and records how it went.
     */
    workshopVisitAdvised: {
      type: new mongoose.Schema(
        {
          note: { type: String, default: "", maxlength: 1000 },
          at: { type: Date, default: null },
          by_technician: { type: mongoose.Schema.Types.ObjectId, ref: "Technician", default: null },
          status: { type: String, enum: ["new", "called", "booked", "not_needed"], default: "new" },
          status_note: { type: String, default: "", maxlength: 500 },
          status_at: { type: Date, default: null },
          status_by: { type: mongoose.Schema.Types.ObjectId, ref: "InsurerUser", default: null },
        },
        { _id: false }
      ),
      default: undefined,
    },
    created_by_business_user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "BusinessUser",
      default: null,
    },
    // Snapshot of business commission settings at job creation (optional)
    businessCutType: { type: String, enum: ["revenue", "profit"] },
    businessCutPercent: { type: Number, min: 0, max: 100 },
    // Technician-app created jobs (parallel to business portal)
    created_by_technician: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Technician",
      default: null,
    },
    createdByTechnicianName: { type: String, default: "" },
    // Soft-launch completion extras (filenames until media upload exists)
    completion_notes: { type: String, maxlength: 2000, default: "" },
    completion_photos: [{ type: String }],
    /**
     * Photos the technician takes as proof of the job (services/jobProof.js):
     * one or more on arrival and at the end. `url` is a blob URL, or an inline
     * data: URL where there is no blob storage, so the list is left out of
     * every read unless asked for (`.select("+job_photos")` or its sub-paths).
     */
    job_photos: {
      type: [
        new mongoose.Schema(
          {
            stage: { type: String, enum: ["arrival", "end"], required: true },
            url: { type: String, required: true },
            mimetype: { type: String, default: "image/jpeg" },
            taken_at: { type: Date, default: null },
            lat: { type: Number, default: null },
            lng: { type: Number, default: null },
            uploaded_at: { type: Date, default: Date.now },
            by_technician: { type: mongoose.Schema.Types.ObjectId, ref: "Technician", default: null },
          },
          { _id: true }
        ),
      ],
      default: undefined,
      select: false,
    },
    // Customer e-signature before job close
    customerSignatureUrl: { type: String, default: "" },
    customerSignedAt: { type: Date, default: null },
    customerSignatureInvalidatedAt: { type: Date, default: null },
    // Legacy system job id (historical Excel import) — left unset on normal jobs.
    // Uniqueness comes from the partial index below; no path-level index here,
    // otherwise mongoose declares two conflicting {legacy_id:1} indexes.
    legacy_id: { type: Number },
    // Technician name from legacy export when no matching Technician record exists
    legacyTechnicianName: { type: String, default: "" },
    // Finance portal audit (completed jobs only)
    finance_status: {
      type: String,
      enum: ["pending", "audited"],
      default: "pending",
    },
    finance_revenue: { type: Number, default: null },
    finance_cost_total: { type: Number, default: null },
    finance_net_profit: { type: Number, default: null },
    finance_extra_costs: [
      {
        label: { type: String, default: "" },
        amount: { type: Number, default: 0 },
        // Optional supplier this cost row is attributed to (finance portal)
        vendor_id: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "Vendor",
          default: null,
        },
        // Invoice / receipt number for a cost with no vendor record.
        receipt_ref: { type: String, default: "" },
        // A discount already taken off `amount`, kept so it can be shown.
        discount: { type: Number, default: 0 },
      },
    ],
    finance_notes: { type: String, default: "", maxlength: 2000 },
    // Where the job's papers stand (models/JobPapers.js keeps them; this copy
    // is what the lists filter on). "" while nothing was sent.
    papers_status: {
      type: String,
      enum: ["", "open", "submitted", "sent_back", "accepted"],
      default: "",
    },
    finance_audited_by: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "FinanceUser",
      default: null,
    },
    finance_audited_at: { type: Date, default: null },
    // Re-audit trail — an already-audited job can be edited again through the
    // separate re-audit endpoint, which always requires a reason.
    finance_reaudit_count: { type: Number, default: 0 },
    finance_last_reaudit_reason: { type: String, default: "", maxlength: 1000 },
    finance_last_reaudited_at: { type: Date, default: null },
    finance_last_reaudited_by: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "FinanceUser",
      default: null,
    },
    // Open issues raised by finance (missing paper invoice, etc.). Cleared when resolved.
    finance_open_issues: [
      {
        type: {
          type: String,
          enum: [
            "missing_manual_invoice",
            "receipt_price_mismatch",
            "missing_vendor_paper",
            "settlement_cash_mismatch",
            "other",
          ],
          required: true,
        },
        note: { type: String, default: "", maxlength: 500 },
        raised_at: { type: Date, default: Date.now },
        raised_by: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "FinanceUser",
          required: true,
        },
      },
    ],
    // Normalized search digests — set by pre-save hook and write paths (admin jobs prefix search)
    search_phone: { type: String, default: "", index: true },
    search_name: { type: String, default: "", index: true },
    reassignment_history: [
      {
        from_technician: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "Technician",
        },
        to_technician: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "Technician",
        },
        reassigned_at: { type: Date, default: Date.now },
        reason: { type: String, default: "" },
        reason_note: { type: String, default: "", maxlength: 500 },
        reassigned_by: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "Admin",
          default: null,
        },
        /** The step the job was at when it was taken from the technician
         *  (assigned, accepted, en_route, arrived). Empty before 12 Dec 2026. */
        from_status: { type: String, default: "" },
        /** The dispatcher confirmed taking it from a technician who was
         *  already on the way or at the customer. */
        on_the_way_confirmed: { type: Boolean, default: false },
      },
    ],
  },
  { timestamps: true }
);

const { computeJobSearchFields } = require("../utils/searchFields");

JobSchema.pre("save", function jobSearchFieldsPreSave(next) {
  const fields = computeJobSearchFields(this);
  this.search_phone = fields.search_phone;
  this.search_name = fields.search_name;
  next();
});

// admin getJobs unfiltered: Job.find({}).sort({ createdAt: -1 })
JobSchema.index({ createdAt: -1 });
// dashboard revenue paid_at window: { job_status ∈ COMPLETED, paid_at: range }
JobSchema.index({ job_status: 1, paid_at: -1 });
// dashboard revenue completed_at fallback: { job_status ∈ COMPLETED, paid_at absent, completed_at: range }
JobSchema.index({ job_status: 1, completed_at: -1 });
// tech-api getCustomerJobs: Job.find({ customer_id }).sort({ dateTime: -1 })
JobSchema.index({ customer_id: 1, dateTime: -1 });
// admin jobs prefix search on businessName
JobSchema.index({ businessName: 1 });
// business portal conditional polling freshness probe
JobSchema.index({ business_id: 1, updatedAt: -1 });
// insurer cover: visits a covered car has used in its cover period
JobSchema.index(
  { "insurer.covered_vehicle_id": 1, createdAt: -1 },
  { partialFilterExpression: { "insurer.covered_vehicle_id": { $type: "objectId" } } }
);
// insurer portal: an insurer's cases, newest first, and its open ones
JobSchema.index(
  { "insurer.insurer_id": 1, createdAt: -1 },
  { partialFilterExpression: { "insurer.insurer_id": { $type: "objectId" } } }
);
// dealership portal: cars towed to its service centres, and workshop visits advised
JobSchema.index(
  { "insurer.insurer_id": 1, "insurer.towDestination.branch_id": 1, createdAt: -1 },
  { partialFilterExpression: { "insurer.towDestination.branch_id": { $type: "objectId" } } }
);
JobSchema.index(
  { "insurer.insurer_id": 1, "workshopVisitAdvised.at": -1 },
  { partialFilterExpression: { "workshopVisitAdvised.at": { $type: "date" } } }
);

JobSchema.index({ job_status: 1, assignedTechnician: 1, createdAt: -1 });
// tech session + dashboard counts: Job.find({ assignedTechnician, job_status })
JobSchema.index({ assignedTechnician: 1, job_status: 1 });
// tech-api GET /api/technicians/jobs:
//   { $or: [{ assignedTechnician }, { created_by_technician }] }.sort({ createdAt: -1 })
// An $or is served from indexes only when every branch has one; each of these
// two already holds its branch in list order (SORT_MERGE, no in-memory sort).
JobSchema.index({ assignedTechnician: 1, createdAt: -1 });
// Partial: only jobs a technician created (nearly every job stores null here).
// `$gt` the lowest ObjectId, not `$type: "objectId"`: MongoDB 7 does not match
// an equality on an ObjectId against a $type filter, and then the whole $or
// fell back to walking createdAt_-1 (checked with explain, 28 Nov 2026).
JobSchema.index(
  { created_by_technician: 1, createdAt: -1 },
  {
    partialFilterExpression: {
      created_by_technician: { $gt: new mongoose.Types.ObjectId("000000000000000000000000") },
    },
  }
);
// dashboard pending queue: Job.find({ job_status: "pending" }).sort({ dateTime: 1 })
JobSchema.index({ job_status: 1, dateTime: 1 });
JobSchema.index({ customer_id: 1, createdAt: -1 });
JobSchema.index({ business_id: 1, createdAt: -1 });
// Idempotency guard for the historical import. Explicitly named so it does not
// collide with the stale `legacy_id_1` index left by the old sparse declaration
// (same key + different options = IndexOptionsConflict, and the unique index
// would never build). Partial on $type:number so null/absent values are ignored.
JobSchema.index(
  { legacy_id: 1 },
  {
    unique: true,
    name: "legacy_id_unique",
    partialFilterExpression: { legacy_id: { $type: "number" } },
  }
);
JobSchema.index({ locationCoordinates: "2dsphere" });
JobSchema.index({ dateTime: -1, job_status: 1 });
JobSchema.index({ job_status: 1, finance_status: 1, completed_at: -1 });
// finance jobs list/export payment_method filter (+ completed_at range & sort)
JobSchema.index({ job_status: 1, payment_method: 1, completed_at: -1 });
JobSchema.index({ "skipcash.payment_id": 1 }, { sparse: true });
// finance jobs list/export vendor_id filter — multikey over the cost rows
JobSchema.index({ "finance_extra_costs.vendor_id": 1 });
JobSchema.index({ "garage.phase": 1, job_status: 1 });
// job_reference is indexed at the path level (index: true) — no schema-level
// declaration here, otherwise mongoose builds two identical job_reference_1.

// Inside a market, every query on this model only sees that market's rows.
JobSchema.plugin(require("./plugins/countryScope"));

module.exports = mongoose.model("Job", JobSchema);
