import { apiSlice } from "./apiSlice";
import { refreshFromMe } from "./authSlice";

// `tagTypes` lives on the root apiSlice; enhanceEndpoints is the supported way to
// register an extra tag from an injecting module (it pushes onto the same array
// the middleware reads, so "Vendors" is known before any request runs).
const financeApi = apiSlice.enhanceEndpoints({
  addTagTypes: ["Vendors", "Purchases", "Technicians", "Settlements", "Cashbox"],
});

// Settlements: one "LIST" tag for the list (and next-number defaults), one per
// settlement for the detail page. Every write refreshes both.
const settlementListTag = { type: "Settlements", id: "LIST" };
const settlementTags = (id) => [settlementListTag, { type: "Settlements", id }];

// Finance history is a sibling resource of the job, so it rides the existing
// "Job" tag type under a namespaced id instead of adding another tag type.
const historyTag = (id) => ({ type: "Job", id: `history-${id}` });

const argId = (arg) =>
  arg && typeof arg === "object" ? arg.id ?? arg._id : arg;

export const portalApi = financeApi.injectEndpoints({
  endpoints: (builder) => ({
    login: builder.mutation({
      query: (body) => ({
        url: "/finance/auth/login",
        method: "POST",
        body,
      }),
    }),
    me: builder.query({
      query: () => "/finance/me",
      providesTags: ["Me"],
      // The country (name, currency, clock), the list of countries and the
      // role there, as the server has them now, are kept with the sign-in.
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled;
          dispatch(refreshFromMe(data));
        } catch {
          /* the page shows its own error */
        }
      },
    }),
    dashboard: builder.query({
      query: () => "/finance/dashboard",
      providesTags: ["Dashboard"],
    }),
    // `filters` is the object built by pages/Jobs/jobFilters.js: only the
    // filters that are set, already under their API names.
    listJobs: builder.query({
      query: ({ page = 1, limit = 20, ...filters } = {}) => ({
        url: "/finance/jobs",
        params: { page, limit, ...filters },
      }),
      providesTags: ["Jobs"],
    }),
    // Totals for everything the filters match, not just the page on screen.
    jobsSummary: builder.query({
      query: (filters = {}) => ({ url: "/finance/jobs/summary", params: filters }),
      providesTags: ["Jobs"],
    }),
    // Previous / next job in the filtered list the auditor came from.
    jobNeighbours: builder.query({
      query: ({ id, ...filters }) => ({
        url: `/finance/jobs/${id}/neighbours`,
        params: filters,
      }),
      providesTags: ["Jobs"],
    }),
    listTechnicians: builder.query({
      query: () => "/finance/technicians",
      providesTags: ["Technicians"],
    }),
    // Sources and their sub sources, for the jobs list's filters.
    listSources: builder.query({
      query: () => "/finance/sources",
      keepUnusedDataFor: 600,
    }),
    getJob: builder.query({
      query: (id) => `/finance/jobs/${id}`,
      providesTags: (_r, _e, id) => [{ type: "Job", id }],
    }),
    getJobHistory: builder.query({
      query: (arg) => `/finance/jobs/${argId(arg)}/history`,
      providesTags: (_r, _e, arg) => [historyTag(argId(arg))],
    }),
    updateFinance: builder.mutation({
      query: ({ id, ...body }) => ({
        url: `/finance/jobs/${id}/finance`,
        method: "PATCH",
        body,
      }),
      invalidatesTags: (_r, _e, { id }) => [
        "Jobs",
        "Dashboard",
        { type: "Job", id },
        historyTag(id),
      ],
    }),
    auditJob: builder.mutation({
      query: ({ id, ...body }) => ({
        url: `/finance/jobs/${id}/audit`,
        method: "POST",
        body,
      }),
      invalidatesTags: (_r, _e, { id }) => [
        "Jobs",
        "Dashboard",
        { type: "Job", id },
        historyTag(id),
      ],
    }),
    reauditJob: builder.mutation({
      query: ({ id, ...body }) => ({
        url: `/finance/jobs/${id}/reaudit`,
        method: "POST",
        body,
      }),
      invalidatesTags: (_r, _e, { id }) => [
        "Jobs",
        "Dashboard",
        { type: "Job", id },
        historyTag(id),
      ],
    }),
    // Finance corrects the Job ID the technician typed (9 Dec 2026).
    updateJobReference: builder.mutation({
      query: ({ id, jobReference }) => ({
        url: `/finance/jobs/${id}/job-reference`,
        method: "PATCH",
        body: { job_reference: jobReference },
      }),
      invalidatesTags: (_r, _e, { id }) => [
        "Jobs",
        { type: "Job", id },
        historyTag(id),
      ],
    }),
    flagJobIssue: builder.mutation({
      query: ({ id, type, note }) => ({
        url: `/finance/jobs/${id}/issues`,
        method: "POST",
        body: { type, note },
      }),
      invalidatesTags: (_r, _e, { id }) => [
        "Jobs",
        { type: "Job", id },
        historyTag(id),
      ],
    }),
    clearJobIssue: builder.mutation({
      query: ({ id, issueId, note }) => ({
        url: `/finance/jobs/${id}/issues/${issueId}/clear`,
        method: "POST",
        body: note ? { note } : {},
      }),
      invalidatesTags: (_r, _e, { id }) => [
        "Jobs",
        { type: "Job", id },
        historyTag(id),
      ],
    }),
    listVendors: builder.query({
      query: ({ search = "", isActive } = {}) => ({
        url: "/finance/vendors",
        params: {
          ...(search ? { search } : {}),
          ...(isActive === undefined || isActive === null || isActive === ""
            ? {}
            : { isActive }),
        },
      }),
      providesTags: ["Vendors"],
    }),
    createVendor: builder.mutation({
      query: (body) => ({
        url: "/finance/vendors",
        method: "POST",
        body,
      }),
      invalidatesTags: ["Vendors"],
    }),
    updateVendor: builder.mutation({
      query: ({ id, ...body }) => ({
        url: `/finance/vendors/${id}`,
        method: "PATCH",
        body,
      }),
      // A renamed vendor is echoed inside every job's cost rows, so the cached
      // job detail has to be refetched too.
      invalidatesTags: ["Vendors", "Job"],
    }),
    deleteVendor: builder.mutation({
      query: (arg) => ({
        url: `/finance/vendors/${argId(arg)}`,
        method: "DELETE",
      }),
      invalidatesTags: ["Vendors", "Job", "Purchases"],
    }),
    listPurchases: builder.query({
      query: ({
        page = 1,
        limit = 20,
        search = "",
        vendor_id,
        job_id,
        from,
        to,
      } = {}) => ({
        url: "/finance/purchases",
        params: {
          page,
          limit,
          ...(search ? { search } : {}),
          ...(vendor_id ? { vendor_id } : {}),
          ...(job_id ? { job_id } : {}),
          ...(from ? { from } : {}),
          ...(to ? { to } : {}),
        },
      }),
      providesTags: ["Purchases"],
    }),
    vendorPurchaseSummary: builder.query({
      query: ({ vendor_id, from, to } = {}) => ({
        url: "/finance/purchases/summary",
        params: {
          ...(vendor_id ? { vendor_id } : {}),
          ...(from ? { from } : {}),
          ...(to ? { to } : {}),
        },
      }),
      providesTags: ["Purchases"],
    }),
    createJobPurchase: builder.mutation({
      query: ({ jobId, ...body }) => ({
        url: `/finance/jobs/${jobId}/purchases`,
        method: "POST",
        body,
      }),
      invalidatesTags: ["Purchases", "Jobs", "Dashboard", "Job"],
    }),
    updatePurchase: builder.mutation({
      query: ({ id, ...body }) => ({
        url: `/finance/purchases/${id}`,
        method: "PATCH",
        body,
      }),
      invalidatesTags: ["Purchases", "Jobs", "Dashboard", "Job"],
    }),
    voidPurchase: builder.mutation({
      query: (arg) => ({
        url: `/finance/purchases/${argId(arg)}`,
        method: "DELETE",
      }),
      invalidatesTags: ["Purchases", "Jobs", "Dashboard", "Job"],
    }),
    listSettlements: builder.query({
      query: ({ page = 1, limit = 20, technician_id, status, search = "" } = {}) => ({
        url: "/finance/settlements",
        params: {
          page,
          limit,
          ...(technician_id ? { technician_id } : {}),
          ...(status ? { status } : {}),
          ...(search ? { search } : {}),
        },
      }),
      providesTags: [settlementListTag],
    }),
    getNextSettlementDefaults: builder.query({
      query: (technicianId) => ({
        url: "/finance/settlements/next",
        params: { technician_id: technicianId },
      }),
      providesTags: [settlementListTag],
    }),
    // Cash box: collected from technicians, deposited to the bank, in hand.
    // Tagged with the settlements list too, because closing a settlement is
    // what brings cash in.
    getCashbox: builder.query({
      query: () => "/finance/cashbox",
      providesTags: [settlementListTag, "Cashbox"],
    }),
    createCashMovement: builder.mutation({
      query: (body) => ({ url: "/finance/cashbox/movements", method: "POST", body }),
      invalidatesTags: ["Cashbox"],
    }),
    voidCashMovement: builder.mutation({
      query: (id) => ({ url: `/finance/cashbox/movements/${id}`, method: "DELETE" }),
      invalidatesTags: ["Cashbox"],
    }),
    getMonthlyReport: builder.query({
      query: (month) => ({ url: "/finance/reports/monthly", params: { month } }),
      providesTags: [settlementListTag, "Cashbox", "Jobs"],
    }),
    // The receipt for a job's inspection fee (a card payment apart from the bill).
    downloadInspectionFeeReceipt: builder.query({
      query: (jobId) => ({
        url: `/finance/jobs/${jobId}/inspection-fee/receipt`,
        cache: "no-cache",
        responseHandler: (response) => (response.ok ? response.blob() : response.json()),
      }),
    }),
    // Cash a technician still has to hand in, and what was received from them.
    getTechnicianCashSummary: builder.query({
      query: (params) => ({ url: "/finance/settlements/technician-summary", params }),
      providesTags: [settlementListTag],
    }),
    getSettlement: builder.query({
      query: (id) => `/finance/settlements/${id}`,
      providesTags: (_r, _e, id) => [{ type: "Settlements", id }],
    }),
    // Always fetched fresh on demand: which jobs are free to add changes
    // whenever any settlement is saved.
    getSettlementJobCandidates: builder.query({
      query: ({ id, from, to, any_date, search, limit }) => ({
        url: `/finance/settlements/${id}/job-candidates`,
        params: {
          ...(any_date ? { any_date: "true" } : {}),
          ...(!any_date && from ? { from } : {}),
          ...(!any_date && to ? { to } : {}),
          ...(search ? { search } : {}),
          ...(limit ? { limit } : {}),
        },
      }),
      keepUnusedDataFor: 0,
    }),
    createSettlement: builder.mutation({
      query: (body) => ({
        url: "/finance/settlements",
        method: "POST",
        body,
      }),
      invalidatesTags: [settlementListTag],
    }),
    updateSettlement: builder.mutation({
      query: ({ id, ...body }) => ({
        url: `/finance/settlements/${id}`,
        method: "PATCH",
        body,
      }),
      invalidatesTags: (_r, _e, { id }) => settlementTags(id),
    }),
    closeSettlement: builder.mutation({
      query: ({ id, ...body }) => ({
        url: `/finance/settlements/${id}/close`,
        method: "POST",
        body,
      }),
      invalidatesTags: (_r, _e, { id }) => settlementTags(id),
    }),
    reopenSettlement: builder.mutation({
      query: ({ id, ...body }) => ({
        url: `/finance/settlements/${id}/reopen`,
        method: "POST",
        body,
      }),
      invalidatesTags: (_r, _e, { id }) => settlementTags(id),
    }),
    deleteSettlement: builder.mutation({
      query: (arg) => ({
        url: `/finance/settlements/${argId(arg)}`,
        method: "DELETE",
      }),
      invalidatesTags: [settlementListTag],
    }),
  }),
});

export const {
  useLoginMutation,
  useMeQuery,
  useDashboardQuery,
  useListJobsQuery,
  useJobsSummaryQuery,
  useJobNeighboursQuery,
  useListTechniciansQuery,
  useListSourcesQuery,
  useGetJobQuery,
  useGetJobHistoryQuery,
  useUpdateFinanceMutation,
  useAuditJobMutation,
  useReauditJobMutation,
  useFlagJobIssueMutation,
  useClearJobIssueMutation,
  useUpdateJobReferenceMutation,
  useListVendorsQuery,
  useCreateVendorMutation,
  useUpdateVendorMutation,
  useDeleteVendorMutation,
  useListPurchasesQuery,
  useVendorPurchaseSummaryQuery,
  useCreateJobPurchaseMutation,
  useUpdatePurchaseMutation,
  useVoidPurchaseMutation,
  useListSettlementsQuery,
  useGetNextSettlementDefaultsQuery,
  useGetTechnicianCashSummaryQuery,
  useGetCashboxQuery,
  useCreateCashMovementMutation,
  useVoidCashMovementMutation,
  useGetMonthlyReportQuery,
  useLazyDownloadInspectionFeeReceiptQuery,
  useGetSettlementQuery,
  useGetSettlementJobCandidatesQuery,
  useLazyGetSettlementJobCandidatesQuery,
  useCreateSettlementMutation,
  useUpdateSettlementMutation,
  useCloseSettlementMutation,
  useReopenSettlementMutation,
  useDeleteSettlementMutation,
} = portalApi;
