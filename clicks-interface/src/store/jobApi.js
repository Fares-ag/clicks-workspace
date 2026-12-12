import { apiSlice } from "./apiSlice";

function buildJobListQueryParams({
  search = "",
  status,
  technician,
  businessPortal,
  completedToday,
  dateFrom,
  dateTo,
  timeFrom,
  timeTo,
  paymentStatus,
  jobType,
  source,
  jobOrigin,
  garage,
  kpi,
  page,
  limit,
}) {
  const params = new URLSearchParams();
  if (page != null) params.set("page", String(page));
  if (limit != null) params.set("limit", String(limit));
  params.set("search", search || "");
  if (kpi) params.set("kpi", kpi);
  if (status) params.set("status", status);
  if (garage) params.set("garage", garage);
  if (technician) params.set("technician", technician);
  if (businessPortal) params.set("businessPortal", "true");
  if (completedToday) params.set("completedToday", "1");
  if (dateFrom) params.set("dateFrom", dateFrom);
  if (dateTo) params.set("dateTo", dateTo);
  if (timeFrom) params.set("timeFrom", timeFrom);
  if (timeTo) params.set("timeTo", timeTo);
  if (paymentStatus) params.set("paymentStatus", paymentStatus);
  if (jobType) params.set("jobType", jobType);
  if (source) params.set("source", source);
  if (jobOrigin) params.set("jobOrigin", jobOrigin);
  return params;
}

export const jobApi = apiSlice.injectEndpoints({
  endpoints: (builder) => ({
    getJobStats: builder.query({
      query: (args = {}) => {
        const params = buildJobListQueryParams(args);
        return {
          url: `/jobs/stats?${params.toString()}`,
          method: "GET",
        };
      },
      providesTags: ["Job"],
      keepUnusedDataFor: 60,
    }),
    getJobs: builder.query({
      query: ({
        page = 1,
        limit = 10,
        search = "",
        status,
        technician,
        businessPortal,
        completedToday,
        dateFrom,
        dateTo,
        timeFrom,
        timeTo,
        paymentStatus,
        jobType,
        source,
        jobOrigin,
        garage,
        kpi,
      } = {}) => ({
        url: `/jobs?${buildJobListQueryParams({
          page,
          limit,
          search,
          status,
          technician,
          businessPortal,
          completedToday,
          dateFrom,
          dateTo,
          timeFrom,
          timeTo,
          paymentStatus,
          jobType,
          source,
          jobOrigin,
          garage,
          kpi,
        }).toString()}`,
        method: "GET",
      }),
      providesTags: ["Job"],
      keepUnusedDataFor: 180,
    }),
    createJob: builder.mutation({
      query: (body) => ({
        url: "/jobs",
        method: "POST",
        body
      }),
      invalidatesTags: ["Job"]
    }),
    // Where a typed place will put the technician's pin. Saves nothing.
    // With a job id: also lists other customers' recent jobs on exactly the
    // same point, so the job page can ask before saving one.
    resolveJobLocation: builder.mutation({
      query: (arg) => ({
        url: "/jobs/resolve-location",
        method: "POST",
        body: typeof arg === "string" ? { location: arg } : { location: arg?.location, job_id: arg?.jobId },
      }),
    }),
    // A job back from the garage: returns it to the technician.
    markGarageReady: builder.mutation({
      query: ({ id, ...body }) => ({
        url: `/jobs/${id}/garage/ready`,
        method: "POST",
        body,
      }),
      invalidatesTags: ["Job"],
    }),
    updateJob: builder.mutation({
      query: ({ id, ...body }) => ({
        url: `/jobs/${id}`,
        method: "PUT",
        body
      }),
      invalidatesTags: ["Job"]
    }),
    // SOS inspection fee: is it on (for the dispatch form), and the
    // dispatcher's "confirm without payment".
    getInspectionFeeSetting: builder.query({
      query: () => ({ url: "/jobs/inspection-fee/setting", method: "GET" }),
      keepUnusedDataFor: 300,
    }),
    waiveInspectionFee: builder.mutation({
      query: ({ id, reason, collect_on_site }) => ({
        url: `/jobs/${id}/inspection-fee/waive`,
        method: "POST",
        body: { reason, collect_on_site },
      }),
      invalidatesTags: ["Job"],
    }),
    reassignJob: builder.mutation({
      query: ({ id, technician_id, reason, reason_note, expected_technician_id, confirm_on_the_way }) => ({
        url: `/jobs/${id}/reassign`,
        method: "POST",
        body: {
          technician_id,
          reason,
          reason_note,
          // The technician the window showed, and the "yes, take it" for one
          // already on the way (the server checks both).
          ...(expected_technician_id ? { expected_technician_id } : {}),
          ...(confirm_on_the_way ? { confirm_on_the_way: true } : {}),
        },
      }),
      invalidatesTags: ["Job"],
    }),
    deleteJob: builder.mutation({
      query: (id) => ({
        url: `/jobs/${id}`,
        method: "DELETE"
      }),
      invalidatesTags: ["Job"]
    }),
    holdJob: builder.mutation({
      query: ({ id, reason, scheduled_return_at }) => ({
        url: `/jobs/${id}/hold`,
        method: "POST",
        body: { reason, scheduled_return_at },
      }),
      invalidatesTags: ["Job"],
    }),
    resumeJob: builder.mutation({
      query: (id) => ({
        url: `/jobs/${id}/resume`,
        method: "POST",
      }),
      invalidatesTags: ["Job"],
    }),
    // Shared cancel service. A paid job needs a refund decision
    // ({ refund: "full" | "partial" | "none", refund_amount?, refund_reason })
    // from a Super Admin / Admin; PUT /jobs/:id refuses status "cancelled".
    cancelJob: builder.mutation({
      query: ({ id, reason, refund, refund_amount, refund_reason }) => ({
        url: `/jobs/${id}/cancel`,
        method: "POST",
        body: {
          reason,
          ...(refund ? { refund, refund_reason } : {}),
          ...(refund === "partial" ? { refund_amount } : {}),
        },
      }),
      invalidatesTags: ["Job", "Refund"],
    }),
    // Audited mark paid / waive (full admin): reference for a payment,
    // reason for a waiver.
    markJobPaid: builder.mutation({
      query: ({ id, payment_method, reference, reason }) => ({
        url: `/jobs/${id}/mark-paid`,
        method: "POST",
        body: { payment_method, reference, reason },
      }),
      invalidatesTags: ["Job", "PaymentAttempt"],
    }),
    completeJob: builder.mutation({
      query: ({ id, completion_notes, job_reference }) => ({
        url: `/jobs/${id}/complete`,
        method: "POST",
        body: { completion_notes, job_reference },
      }),
      invalidatesTags: ["Job"],
    }),
    approveHoldRequest: builder.mutation({
      query: ({ id, scheduled_return_at }) => ({
        url: `/jobs/${id}/hold-request/approve`,
        method: "POST",
        body: { scheduled_return_at },
      }),
      invalidatesTags: ["Job"],
    }),
    rejectHoldRequest: builder.mutation({
      query: ({ id, note }) => ({
        url: `/jobs/${id}/hold-request/reject`,
        method: "POST",
        body: { note },
      }),
      invalidatesTags: ["Job"],
    }),
    getJobById: builder.query({
      query: (id) => ({
        url: `/jobs/${id}`,
        method: "GET"
      }),
      providesTags: ["Job"],
      keepUnusedDataFor: 180,
    }),
    getJobRepairs: builder.query({
      query: (jobId) => ({
        url: `/jobs/${jobId}/repairs`,
        method: "GET"
      }),
      providesTags: ["Repair"]
    }),
    getJobReceipt: builder.query({
      query: (jobId) => ({
        url: `/receipts/job/${jobId}`,
        method: "GET"
      })
    }),
    // The receipt for a job's inspection fee (paid by card, apart from the bill).
    downloadInspectionFeeReceipt: builder.query({
      query: (jobId) => ({
        url: `/receipts/job/${jobId}/inspection-fee/download`,
        method: "GET",
        cache: "no-cache",
        responseHandler: (response) => (response.ok ? response.blob() : response.json()),
      }),
    }),
    downloadJobReceipt: builder.query({
      query: (jobId) => ({
        url: `/receipts/job/${jobId}/download`,
        method: "GET",
        cache: "no-cache",
        // An error answer is JSON with the server's reason; reading it as a
        // file lost the reason ("Failed to download receipt" only).
        responseHandler: (response) =>
          response.ok ? response.blob() : response.json().catch(() => ({ message: response.statusText })),
      }),
    }),
    importJobs: builder.mutation({
      query: (formData) => ({
        url: "/jobs/import",
        method: "POST",
        body: formData,
      }),
      invalidatesTags: ["Job"],
    }),
    getJobHeatmap: builder.query({
      query: ({
        from,
        to,
        status,
        jobType,
        source,
        hourFrom,
        hourTo,
        north,
        south,
        east,
        west,
        zoom,
      } = {}) => {
        const params = new URLSearchParams();
        if (from) params.set("from", from);
        if (to) params.set("to", to);
        if (status) params.set("status", status);
        if (jobType) params.set("jobType", jobType);
        if (source) params.set("source", source);
        if (hourFrom != null) params.set("hourFrom", String(hourFrom));
        if (hourTo != null) params.set("hourTo", String(hourTo));
        if (north != null) params.set("north", String(north));
        if (south != null) params.set("south", String(south));
        if (east != null) params.set("east", String(east));
        if (west != null) params.set("west", String(west));
        if (zoom != null) params.set("zoom", String(zoom));
        const qs = params.toString();
        return {
          url: `/jobs/heatmap${qs ? `?${qs}` : ""}`,
          method: "GET",
        };
      },
      keepUnusedDataFor: 300,
      providesTags: [{ type: "Job", id: "HEATMAP" }],
    }),
    getJobsNearby: builder.query({
      query: ({
        lat,
        lng,
        radiusKm = 1,
        from,
        to,
        status,
        jobType,
        hourFrom,
        hourTo,
      } = {}) => {
        const params = new URLSearchParams();
        params.set("lat", String(lat));
        params.set("lng", String(lng));
        params.set("radiusKm", String(radiusKm));
        if (from) params.set("from", from);
        if (to) params.set("to", to);
        if (status) params.set("status", status);
        if (jobType) params.set("jobType", jobType);
        if (hourFrom != null) params.set("hourFrom", String(hourFrom));
        if (hourTo != null) params.set("hourTo", String(hourTo));
        return {
          url: `/jobs/nearby?${params.toString()}`,
          method: "GET",
        };
      },
    }),
  })
});

export const {
  useGetJobStatsQuery,
  useGetJobsQuery,
  useCreateJobMutation,
  useResolveJobLocationMutation,
  useMarkGarageReadyMutation,
  useUpdateJobMutation,
  useReassignJobMutation,
  useGetInspectionFeeSettingQuery,
  useWaiveInspectionFeeMutation,
  useHoldJobMutation,
  useResumeJobMutation,
  useCompleteJobMutation,
  useCancelJobMutation,
  useMarkJobPaidMutation,
  useApproveHoldRequestMutation,
  useRejectHoldRequestMutation,
  useDeleteJobMutation,
  useGetJobByIdQuery,
  useGetJobRepairsQuery,
  useGetJobReceiptQuery,
  useLazyGetJobReceiptQuery,
  useLazyDownloadJobReceiptQuery,
  useLazyDownloadInspectionFeeReceiptQuery,
  useImportJobsMutation,
  useGetJobHeatmapQuery,
  useLazyGetJobHeatmapQuery,
  useGetJobsNearbyQuery,
  useLazyGetJobsNearbyQuery,
} = jobApi;
