import { apiSlice } from "./apiSlice";

function toQuery(params = {}) {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value == null || value === "") return;
    search.set(key, String(value));
  });
  const qs = search.toString();
  return qs ? `?${qs}` : "";
}

// Answers stay in memory for five minutes after a tab is left, so going back
// to a tab (or to the page) shows it at once instead of asking again.
const KEEP_SECONDS = 300;

export const dataAnalysisApi = apiSlice.injectEndpoints({
  endpoints: (builder) => ({
    // Everything the Overview shows, in one request.
    // The saved reading of the country's lost leads, counted for the period.
    getAnalysisLostLeads: builder.query({
      query: (params) => ({ url: `/data-analysis/lost-leads${toQuery(params)}` }),
      providesTags: ["DataAnalysis"],
      keepUnusedDataFor: KEEP_SECONDS,
    }),
    getAnalysisDashboard: builder.query({
      query: (params) => ({ url: `/data-analysis/dashboard${toQuery(params)}` }),
      providesTags: ["DataAnalysis"],
      keepUnusedDataFor: KEEP_SECONDS,
    }),
    getAnalysisOverview: builder.query({
      query: (params) => ({ url: `/data-analysis/overview${toQuery(params)}` }),
      providesTags: ["DataAnalysis"],
      keepUnusedDataFor: KEEP_SECONDS,
    }),
    getAnalysisIssues: builder.query({
      query: (params) => ({ url: `/data-analysis/issues${toQuery(params)}` }),
      providesTags: ["DataAnalysis"],
      keepUnusedDataFor: KEEP_SECONDS,
    }),
    getAnalysisVehicles: builder.query({
      query: (params) => ({ url: `/data-analysis/vehicles${toQuery(params)}` }),
      providesTags: ["DataAnalysis"],
      keepUnusedDataFor: KEEP_SECONDS,
    }),
    getAnalysisCustomers: builder.query({
      query: (params) => ({ url: `/data-analysis/customers${toQuery(params)}` }),
      providesTags: ["DataAnalysis"],
      keepUnusedDataFor: KEEP_SECONDS,
    }),
    getAnalysisServices: builder.query({
      query: (params) => ({ url: `/data-analysis/services${toQuery(params)}` }),
      providesTags: ["DataAnalysis"],
      keepUnusedDataFor: KEEP_SECONDS,
    }),
    getAnalysisSources: builder.query({
      query: (params) => ({ url: `/data-analysis/sources${toQuery(params)}` }),
      providesTags: ["DataAnalysis"],
      keepUnusedDataFor: KEEP_SECONDS,
    }),
    getAnalysisTime: builder.query({
      query: (params) => ({ url: `/data-analysis/time${toQuery(params)}` }),
      providesTags: ["DataAnalysis"],
      keepUnusedDataFor: KEEP_SECONDS,
    }),
    getAnalysisLocations: builder.query({
      query: (params) => ({ url: `/data-analysis/locations${toQuery(params)}` }),
      providesTags: ["DataAnalysis"],
      keepUnusedDataFor: KEEP_SECONDS,
    }),
    getAnalysisCrosstabs: builder.query({
      query: (params) => ({ url: `/data-analysis/crosstabs${toQuery(params)}` }),
      providesTags: ["DataAnalysis"],
      keepUnusedDataFor: KEEP_SECONDS,
    }),
    getAnalysisJobs: builder.query({
      query: (params) => ({ url: `/data-analysis/jobs${toQuery(params)}` }),
      providesTags: ["DataAnalysis"],
      keepUnusedDataFor: KEEP_SECONDS,
    }),
    getAnalysisCatalogs: builder.query({
      query: () => ({ url: "/data-analysis/catalogs" }),
      providesTags: ["DataAnalysis"],
      keepUnusedDataFor: KEEP_SECONDS,
    }),
    getAnalysisQuality: builder.query({
      query: (params) => ({ url: `/data-analysis/quality${toQuery(params)}` }),
      providesTags: ["DataAnalysis"],
      keepUnusedDataFor: KEEP_SECONDS,
    }),
    previewAnalysisQuality: builder.mutation({
      query: (body) => ({
        url: "/data-analysis/quality/preview",
        method: "POST",
        body,
      }),
    }),
    applyAnalysisQuality: builder.mutation({
      query: (body) => ({
        url: "/data-analysis/quality/apply",
        method: "POST",
        body,
      }),
      invalidatesTags: ["DataAnalysis", "Job", "Lead"],
    }),
    addAnalysisAlias: builder.mutation({
      query: (body) => ({
        url: "/data-analysis/quality/aliases",
        method: "POST",
        body,
      }),
      invalidatesTags: ["DataAnalysis"],
    }),
    exportAnalysis: builder.query({
      query: (params) => ({
        url: `/data-analysis/export${toQuery(params)}`,
        responseHandler: (response) => response.text(),
      }),
    }),
  }),
});

export const {
  useGetAnalysisDashboardQuery,
  useGetAnalysisOverviewQuery,
  useGetAnalysisIssuesQuery,
  useGetAnalysisVehiclesQuery,
  useGetAnalysisCustomersQuery,
  useGetAnalysisServicesQuery,
  useGetAnalysisSourcesQuery,
  useGetAnalysisTimeQuery,
  useGetAnalysisLocationsQuery,
  useGetAnalysisCrosstabsQuery,
  useGetAnalysisJobsQuery,
  useGetAnalysisLostLeadsQuery,
  useGetAnalysisCatalogsQuery,
  useGetAnalysisQualityQuery,
  usePreviewAnalysisQualityMutation,
  useApplyAnalysisQualityMutation,
  useAddAnalysisAliasMutation,
  useLazyExportAnalysisQuery,
} = dataAnalysisApi;
