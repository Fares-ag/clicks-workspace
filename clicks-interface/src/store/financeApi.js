import { apiSlice } from "./apiSlice";

export const financeApi = apiSlice.injectEndpoints({
  endpoints: (builder) => ({
    getFinanceUsers: builder.query({
      query: () => ({
        url: "/finance-users",
        method: "GET",
      }),
      providesTags: ["FinanceUser"],
    }),
    createFinanceUser: builder.mutation({
      query: (body) => ({
        url: "/finance-users",
        method: "POST",
        body,
      }),
      invalidatesTags: ["FinanceUser"],
    }),
    updateFinanceUser: builder.mutation({
      query: ({ id, ...body }) => ({
        url: `/finance-users/${id}`,
        method: "PATCH",
        body,
      }),
      invalidatesTags: ["FinanceUser"],
    }),
    resetFinanceUserPassword: builder.mutation({
      query: ({ id, password }) => ({
        url: `/finance-users/${id}/reset-password`,
        method: "POST",
        body: { password },
      }),
    }),
    // Read-only admin view over the finance portal's numbers.
    getFinanceOverviewSummary: builder.query({
      query: ({ search = "", from, to } = {}) => {
        const params = new URLSearchParams();
        if (search) params.set("search", search);
        if (from) params.set("from", from);
        if (to) params.set("to", to);
        const qs = params.toString();
        return {
          url: qs ? `/finance-overview/summary?${qs}` : "/finance-overview/summary",
          method: "GET",
        };
      },
      providesTags: ["FinanceOverview"],
    }),
    getFinanceOverviewJobs: builder.query({
      query: ({
        status = "audited",
        page = 1,
        limit = 20,
        search = "",
        from,
        to,
      } = {}) => {
        const params = new URLSearchParams();
        params.set("status", status);
        params.set("page", String(page));
        params.set("limit", String(limit));
        if (search) params.set("search", search);
        if (from) params.set("from", from);
        if (to) params.set("to", to);
        return {
          url: `/finance-overview/jobs?${params.toString()}`,
          method: "GET",
        };
      },
      providesTags: ["FinanceOverview"],
    }),
    // Technicians' money requests: the list finance sees. Full admins can
    // also approve, refuse and mark them sent (owner, 3 Dec 2026).
    getAdminMoneyRequests: builder.query({
      // search, purpose, askedFrom/askedTo (day asked): filters on every tab
      // (20 Dec 2026); from/to (day sent) are no longer sent by the page.
      // method: how the money went (fawran also finds sent requests saved before 5 Dec 2026).
      query: ({
        status = "waiting",
        page = 1,
        limit = 20,
        search,
        purpose,
        from,
        to,
        askedFrom,
        askedTo,
        method,
      } = {}) => {
        const params = new URLSearchParams();
        params.set("status", status);
        params.set("page", String(page));
        params.set("limit", String(limit));
        if (search) params.set("search", search);
        if (purpose) params.set("purpose", purpose);
        if (from) params.set("sent_from", from);
        if (to) params.set("sent_to", to);
        if (askedFrom) params.set("asked_from", askedFrom);
        if (askedTo) params.set("asked_to", askedTo);
        if (method) params.set("transfer_method", method);
        return { url: `/finance-overview/money-requests?${params.toString()}`, method: "GET" };
      },
      providesTags: ["FinanceOverview"],
    }),
    getAdminMoneyRequestPhoto: builder.query({
      query: (id) => ({ url: `/finance-overview/money-requests/${id}/photo`, method: "GET" }),
      keepUnusedDataFor: 300,
    }),
    approveAdminMoneyRequest: builder.mutation({
      // The batch number is required to approve (owner, 9 Dec 2026).
      query: ({ id, amount, batchNumber, note }) => ({
        url: `/finance-overview/money-requests/${id}/approve`,
        method: "POST",
        body: { amount, batch_number: batchNumber, note },
      }),
      invalidatesTags: ["FinanceOverview", "NavBadges"],
    }),
    refuseAdminMoneyRequest: builder.mutation({
      query: ({ id, reason }) => ({
        url: `/finance-overview/money-requests/${id}/refuse`,
        method: "POST",
        body: { reason },
      }),
      invalidatesTags: ["FinanceOverview", "NavBadges"],
    }),
    markAdminMoneyRequestSent: builder.mutation({
      query: ({ id, amount, date, method }) => ({
        url: `/finance-overview/money-requests/${id}/sent`,
        method: "POST",
        body: { amount, date, ...(method ? { method } : {}) },
      }),
      invalidatesTags: ["FinanceOverview", "NavBadges"],
    }),
  }),
});

export const {
  useGetFinanceUsersQuery,
  useCreateFinanceUserMutation,
  useUpdateFinanceUserMutation,
  useResetFinanceUserPasswordMutation,
  useGetFinanceOverviewSummaryQuery,
  useGetFinanceOverviewJobsQuery,
  useGetAdminMoneyRequestsQuery,
  useLazyGetAdminMoneyRequestPhotoQuery,
  useApproveAdminMoneyRequestMutation,
  useRefuseAdminMoneyRequestMutation,
  useMarkAdminMoneyRequestSentMutation,
} = financeApi;
