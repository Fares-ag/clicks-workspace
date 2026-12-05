import { apiSlice } from "./apiSlice";

// Technician money requests: a technician asks from the app, finance approves,
// then marks the Fawran transfer as sent (which also adds two lines to the
// technician's open settlement and, for a job part, a cost on the job).
const withTags = apiSlice.enhanceEndpoints({ addTagTypes: ["MoneyRequests", "Settlements"] });

const listTag = { type: "MoneyRequests", id: "LIST" };
const countsTag = { type: "MoneyRequests", id: "COUNTS" };

export const moneyRequestsApi = withTags.injectEndpoints({
  endpoints: (builder) => ({
    listMoneyRequests: builder.query({
      // Filters on every tab (5 Dec 2026). from/to are the day sent on the
      // Sent tab and the day asked on the others; method is the Sent tab's.
      query: ({
        status,
        page = 1,
        limit = 20,
        technicianId,
        search,
        purpose,
        from,
        to,
        dateField = "sent",
        method,
      } = {}) => ({
        url: "/finance/money-requests",
        params: {
          page,
          limit,
          ...(status ? { status } : {}),
          ...(technicianId ? { technician_id: technicianId } : {}),
          ...(search ? { search } : {}),
          ...(purpose ? { purpose } : {}),
          ...(from ? { [`${dateField}_from`]: from } : {}),
          ...(to ? { [`${dateField}_to`]: to } : {}),
          ...(method ? { transfer_method: method } : {}),
        },
      }),
      providesTags: [listTag],
    }),
    // Polled by the menu for its badge and the "new request" sound.
    getMoneyRequestCounts: builder.query({
      query: () => "/finance/money-requests/counts",
      providesTags: [countsTag],
    }),
    getMoneyRequestPhoto: builder.query({
      query: (id) => `/finance/money-requests/${id}/photo`,
      keepUnusedDataFor: 30,
    }),
    approveMoneyRequest: builder.mutation({
      query: ({ id, amount, note }) => ({
        url: `/finance/money-requests/${id}/approve`,
        method: "POST",
        body: { amount, note },
      }),
      invalidatesTags: [listTag, countsTag],
    }),
    refuseMoneyRequest: builder.mutation({
      query: ({ id, reason }) => ({
        url: `/finance/money-requests/${id}/refuse`,
        method: "POST",
        body: { reason },
      }),
      invalidatesTags: [listTag, countsTag],
    }),
    // Sent adds settlement lines and may add a job cost: those pages refresh too.
    markMoneyRequestSent: builder.mutation({
      query: ({ id, amount, method, reference, date }) => ({
        url: `/finance/money-requests/${id}/sent`,
        method: "POST",
        // The reference is optional (owner, 1 Dec): sent only when typed.
        body: { amount, date, method, ...(reference ? { reference } : {}) },
      }),
      invalidatesTags: [listTag, countsTag, "Settlements", "Jobs", "Job", "Dashboard"],
    }),
  }),
});

export const {
  useListMoneyRequestsQuery,
  useGetMoneyRequestCountsQuery,
  useLazyGetMoneyRequestPhotoQuery,
  useApproveMoneyRequestMutation,
  useRefuseMoneyRequestMutation,
  useMarkMoneyRequestSentMutation,
} = moneyRequestsApi;
