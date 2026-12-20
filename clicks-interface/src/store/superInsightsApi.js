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
    // One country's own dashboard counts for today, exactly as its admins see
    // them: jobs finished today and money taken today, by that country's clock.
    getCountryToday: builder.query({
      query: (code) => ({ url: "/dashboard/summary", method: "GET", headers: { "x-country": code } }),
    }),
    getSuperLaunch: builder.query({
      query: (params) => ({ url: withQuery("/super/insights/launch", params), method: "GET" }),
      providesTags: ["Country"],
    }),
    getSuperCare: builder.query({
      query: (params) => ({ url: withQuery("/super/insights/care", params || {}), method: "GET" }),
      providesTags: ["Comparison"],
    }),
    getSuperHealth: builder.query({
      query: (params) => ({ url: withQuery("/super/insights/health", params || {}), method: "GET" }),
      providesTags: ["Country"],
    }),
    getSuperOddities: builder.query({
      query: (params) => ({ url: withQuery("/super/insights/oddities", params || {}), method: "GET" }),
      providesTags: ["Comparison"],
    }),
    getSuperZones: builder.query({
      query: (params) => ({ url: withQuery("/super/insights/zones", params || {}), method: "GET" }),
      providesTags: ["Comparison"],
    }),
    getSuperWorkforce: builder.query({
      query: (params) => ({ url: withQuery("/super/insights/workforce", params || {}), method: "GET" }),
      providesTags: ["Comparison"],
    }),
    getSuperDispatchers: builder.query({
      query: (params) => ({ url: withQuery("/super/insights/dispatchers", params || {}), method: "GET" }),
      providesTags: ["Comparison"],
    }),
    getSuperBusiness: builder.query({
      query: (params) => ({ url: withQuery("/super/insights/business", params || {}), method: "GET" }),
      providesTags: ["Comparison"],
    }),
    getSuperWinBack: builder.query({
      query: (params) => ({ url: withQuery("/super/insights/win-back", params || {}), method: "GET" }),
      providesTags: ["Comparison"],
    }),
    getSuperTasks: builder.query({
      query: (params) => ({ url: withQuery("/super/tasks", params || {}), method: "GET" }),
      providesTags: ["Country"],
    }),
    getSuperNotes: builder.query({
      query: (params) => ({ url: withQuery("/super/notes", params || {}), method: "GET" }),
      providesTags: ["Country"],
    }),
    getStaleCount: builder.query({
      query: ({ code, days }) => ({ url: withQuery(`/super/countries/${code}/stale-jobs`, { days }), method: "GET" }),
      providesTags: ["Comparison"],
    }),
    closeStaleJobs: builder.mutation({
      query: ({ code, ...body }) => ({ url: `/super/countries/${code}/stale-jobs/close`, method: "POST", body }),
      invalidatesTags: ["Comparison"],
    }),
    setAccountActive: builder.mutation({
      query: ({ id, on }) => ({ url: `/super/people/${id}/active`, method: "POST", body: { on } }),
      invalidatesTags: ["Country"],
    }),
    repeatCosts: builder.mutation({
      query: (body) => ({ url: "/super/costs/repeat", method: "POST", body }),
      invalidatesTags: ["Comparison"],
    }),
    createTask: builder.mutation({
      query: (body) => ({ url: "/super/tasks", method: "POST", body }),
      invalidatesTags: ["Country"],
    }),
    updateTask: builder.mutation({
      query: ({ id, ...body }) => ({ url: `/super/tasks/${id}`, method: "PATCH", body }),
      invalidatesTags: ["Country"],
    }),
    removeTask: builder.mutation({
      query: (id) => ({ url: `/super/tasks/${id}`, method: "DELETE" }),
      invalidatesTags: ["Country"],
    }),
    createNote: builder.mutation({
      query: (body) => ({ url: "/super/notes", method: "POST", body }),
      invalidatesTags: ["Country"],
    }),
    removeNote: builder.mutation({
      query: (id) => ({ url: `/super/notes/${id}`, method: "DELETE" }),
      invalidatesTags: ["Country"],
    }),
    getSuperPrices: builder.query({
      query: (params) => ({ url: withQuery("/super/insights/prices", params), method: "GET" }),
      providesTags: ["Comparison"],
    }),
    getSuperMarketing: builder.query({
      query: (params) => ({ url: withQuery("/super/insights/marketing", params), method: "GET" }),
      providesTags: ["Comparison"],
    }),
    getSuperSettings: builder.query({
      query: () => ({ url: "/super/settings", method: "GET" }),
      providesTags: ["Country"],
    }),
    setBudget: builder.mutation({
      query: (body) => ({ url: "/super/settings/budget", method: "PUT", body }),
      invalidatesTags: ["Country", "Comparison"],
    }),
    setDigest: builder.mutation({
      query: (body) => ({ url: "/super/settings/digest", method: "PUT", body }),
      invalidatesTags: ["Country"],
    }),
    sendDigestNow: builder.mutation({
      query: () => ({ url: "/super/settings/digest/send-now", method: "POST" }),
      invalidatesTags: ["Country"],
    }),
    getSuperAnnouncements: builder.query({
      query: () => ({ url: "/super/announcements", method: "GET" }),
      providesTags: ["Country"],
    }),
    createAnnouncement: builder.mutation({
      query: (body) => ({ url: "/super/announcements", method: "POST", body }),
      invalidatesTags: ["Country"],
    }),
    endAnnouncement: builder.mutation({
      query: (id) => ({ url: `/super/announcements/${id}`, method: "DELETE" }),
      invalidatesTags: ["Country"],
    }),
    // What head office has told the caller's country (the country admin's strip).
    getAnnouncements: builder.query({
      query: () => ({ url: "/announcements", method: "GET" }),
    }),
    getSuperSensitive: builder.query({
      query: (params) => ({ url: withQuery("/super/insights/sensitive", params), method: "GET" }),
      providesTags: ["Country", "Comparison"],
    }),
    getSuperShiftCover: builder.query({
      query: (params) => ({ url: withQuery("/super/insights/shift-cover", params), method: "GET" }),
      providesTags: ["Comparison"],
    }),
    getSuperLeague: builder.query({
      query: (params) => ({ url: withQuery("/super/insights/league", params), method: "GET" }),
      providesTags: ["Comparison"],
    }),
    askNewPassword: builder.mutation({
      query: ({ id, on = true }) => ({ url: `/super/people/${id}/new-password`, method: "POST", body: { on } }),
      invalidatesTags: ["Country"],
    }),
    askSetUpAccounts: builder.mutation({
      query: () => ({ url: "/super/people/new-password/set-up-accounts", method: "POST" }),
      invalidatesTags: ["Country"],
    }),
    resetTwoStep: builder.mutation({
      query: (id) => ({ url: `/super/people/${id}/two-step/reset`, method: "POST" }),
      invalidatesTags: ["Country"],
    }),
    getTwoStep: builder.query({
      query: () => ({ url: "/auth/two-step", method: "GET" }),
      providesTags: ["Country"],
    }),
    startTwoStep: builder.mutation({
      query: () => ({ url: "/auth/two-step/start", method: "POST" }),
    }),
    confirmTwoStep: builder.mutation({
      query: (code) => ({ url: "/auth/two-step/confirm", method: "POST", body: { code } }),
      invalidatesTags: ["Country"],
    }),
    turnOffTwoStep: builder.mutation({
      query: (code) => ({ url: "/auth/two-step/off", method: "POST", body: { code } }),
      invalidatesTags: ["Country"],
    }),
    getSuperSearch: builder.query({
      query: (params) => ({ url: withQuery("/super/search", params), method: "GET" }),
      keepUnusedDataFor: 30,
    }),
    getSuperAccess: builder.query({
      query: () => ({ url: "/super/access", method: "GET" }),
      providesTags: ["Country"],
    }),
    // Staff logins of all three kinds (admin site, finance, HR), each with
    // the countries it works in and its role in each.
    getSuperPeople: builder.query({
      query: (params) => ({ url: withQuery("/super/people", params || {}), method: "GET" }),
      providesTags: ["Country", "Admin", "FinanceUser", "HrUser"],
    }),
    createSuperPerson: builder.mutation({
      query: (body) => ({ url: "/super/people", method: "POST", body }),
      invalidatesTags: ["Country", "Admin", "FinanceUser", "HrUser"],
    }),
    setPersonAccess: builder.mutation({
      query: ({ kind, id, ...body }) => ({ url: `/super/people/${kind}/${id}/access`, method: "PUT", body }),
      invalidatesTags: ["Country", "Admin", "FinanceUser", "HrUser"],
    }),
    setPersonActive: builder.mutation({
      query: ({ kind, id, active }) => ({ url: `/super/people/${kind}/${id}/active`, method: "POST", body: { active } }),
      invalidatesTags: ["Country", "Admin", "FinanceUser", "HrUser"],
    }),
    setPersonPassword: builder.mutation({
      query: ({ kind, id, password }) => ({ url: `/super/people/${kind}/${id}/password`, method: "POST", body: { password } }),
      invalidatesTags: ["Country"],
    }),
    // A head office person's phones (QTree HQ, the head office app).
    getPersonDevices: builder.query({
      query: (id) => ({ url: `/super/people/${id}/devices`, method: "GET" }),
      providesTags: ["Country"],
    }),
    removePersonDevice: builder.mutation({
      query: ({ id, deviceId }) => ({ url: `/super/people/${id}/devices/${deviceId}`, method: "DELETE" }),
      invalidatesTags: ["Country"],
    }),
    getSuperCosts: builder.query({
      query: (params) => ({ url: withQuery("/super/costs", params), method: "GET" }),
      providesTags: ["Comparison"],
    }),
    addSuperCost: builder.mutation({
      query: ({ code, ...body }) => ({ url: `/super/countries/${code}/costs`, method: "POST", body }),
      invalidatesTags: ["Comparison"],
    }),
    removeSuperCost: builder.mutation({
      query: (id) => ({ url: `/super/costs/${id}`, method: "DELETE" }),
      invalidatesTags: ["Comparison"],
    }),
    // The wall screen's own layers: the year by month and by kind of work,
    // the jobs on the road now, five-star words, milestones.
    getSuperWall: builder.query({
      query: (params) => ({ url: withQuery("/super/insights/wall", params), method: "GET" }),
    }),
    // Its live part only, light enough to ask for every few seconds.
    getSuperWallLive: builder.query({
      query: (params) => ({ url: withQuery("/super/insights/wall/live", params), method: "GET" }),
    }),
    // The phone "telescope": where a phone is pointing the wall.
    getWallAim: builder.query({
      query: () => ({ url: "/super/wall/aim", method: "GET" }),
    }),
    setWallAim: builder.mutation({
      query: (body) => ({ url: "/super/wall/aim", method: "POST", body }),
    }),
  }),
});

export const {
  useGetCountryTodayQuery,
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
  useGetSuperCareQuery,
  useGetSuperHealthQuery,
  useGetSuperOdditiesQuery,
  useGetSuperZonesQuery,
  useGetSuperWorkforceQuery,
  useGetSuperDispatchersQuery,
  useGetSuperBusinessQuery,
  useGetSuperWinBackQuery,
  useGetSuperTasksQuery,
  useGetSuperNotesQuery,
  useGetStaleCountQuery,
  useCloseStaleJobsMutation,
  useSetAccountActiveMutation,
  useRepeatCostsMutation,
  useCreateTaskMutation,
  useUpdateTaskMutation,
  useRemoveTaskMutation,
  useCreateNoteMutation,
  useRemoveNoteMutation,
  useGetSuperPricesQuery,
  useGetSuperMarketingQuery,
  useGetSuperSettingsQuery,
  useSetBudgetMutation,
  useSetDigestMutation,
  useSendDigestNowMutation,
  useGetSuperAnnouncementsQuery,
  useCreateAnnouncementMutation,
  useEndAnnouncementMutation,
  useGetAnnouncementsQuery,
  useGetSuperSensitiveQuery,
  useGetSuperShiftCoverQuery,
  useGetSuperLeagueQuery,
  useAskNewPasswordMutation,
  useAskSetUpAccountsMutation,
  useResetTwoStepMutation,
  useGetTwoStepQuery,
  useStartTwoStepMutation,
  useConfirmTwoStepMutation,
  useTurnOffTwoStepMutation,
  useGetSuperSearchQuery,
  useGetSuperAccessQuery,
  useGetSuperPeopleQuery,
  useCreateSuperPersonMutation,
  useSetPersonAccessMutation,
  useSetPersonActiveMutation,
  useSetPersonPasswordMutation,
  useGetPersonDevicesQuery,
  useRemovePersonDeviceMutation,
  useGetSuperCostsQuery,
  useAddSuperCostMutation,
  useRemoveSuperCostMutation,
  useGetSuperWallQuery,
  useGetSuperWallLiveQuery,
  useGetWallAimQuery,
  useSetWallAimMutation,
} = superInsightsApi;

export { withQuery };
