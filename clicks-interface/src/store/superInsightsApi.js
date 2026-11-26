import { apiSlice } from "./apiSlice";

/**
 * Head office analytics. Every answer has one entry per country, with money
 * in the country's own currency and in US dollars, and group totals in
 * dollars. Head office only: the server refuses everyone else.
 */
const withQuery = (url, params = {}) => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") search.set(key, value);
  }
  const qs = search.toString();
  return qs ? `${url}?${qs}` : url;
};

export const superInsightsApi = apiSlice.injectEndpoints({
  endpoints: (builder) => ({
    getSuperOverview: builder.query({
      query: (params) => ({ url: withQuery("/super/insights/overview", params), method: "GET" }),
      providesTags: ["Comparison"],
    }),
    getSuperOperations: builder.query({
      query: (params) => ({ url: withQuery("/super/insights/operations", params), method: "GET" }),
      providesTags: ["Comparison"],
    }),
    getSuperCustomers: builder.query({
      query: (params) => ({ url: withQuery("/super/insights/customers", params), method: "GET" }),
      providesTags: ["Comparison"],
    }),
    getSuperLiveMap: builder.query({
      query: (params) => ({ url: withQuery("/super/insights/map/live", params), method: "GET" }),
    }),
    getSuperHeatMap: builder.query({
      query: (params) => ({ url: withQuery("/super/insights/map/heat", params), method: "GET" }),
    }),
    getSuperFinancials: builder.query({
      query: (params) => ({ url: withQuery("/super/insights/financials", params), method: "GET" }),
      providesTags: ["Comparison", "Country"],
    }),
    getSuperFinanceTrend: builder.query({
      query: (params) => ({ url: withQuery("/super/insights/financials/trend", params), method: "GET" }),
      providesTags: ["Comparison", "Country"],
    }),
    getSuperAlerts: builder.query({
      query: (params) => ({ url: withQuery("/super/insights/alerts", params), method: "GET" }),
      providesTags: ["Country"],
    }),
    getSuperStaleJobs: builder.query({
      query: (params) => ({ url: withQuery("/super/insights/stale-jobs", params), method: "GET" }),
      providesTags: ["Comparison"],
    }),
    getSuperCashChase: builder.query({
      query: (params) => ({ url: withQuery("/super/insights/cash-chase", params), method: "GET" }),
      providesTags: ["Comparison"],
    }),
    getSuperLaunch: builder.query({
      query: (params) => ({ url: withQuery("/super/insights/launch", params), method: "GET" }),
      providesTags: ["Country"],
    }),
  }),
});

export const {
  useGetSuperOverviewQuery,
  useGetSuperOperationsQuery,
  useGetSuperCustomersQuery,
  useGetSuperLiveMapQuery,
  useGetSuperHeatMapQuery,
  useGetSuperFinancialsQuery,
  useGetSuperFinanceTrendQuery,
  useGetSuperAlertsQuery,
  useGetSuperStaleJobsQuery,
  useGetSuperCashChaseQuery,
  useGetSuperLaunchQuery,
} = superInsightsApi;

export { withQuery };
