import { apiSlice } from "./apiSlice";

// Technician money requests: a technician asks from the app, finance approves,
// then marks the Fawran transfer as sent (which also adds two lines to the
// technician's open settlement and, for a job part, a cost on the job).
const withTags = apiSlice.enhanceEndpoints({ addTagTypes: ["MoneyRequests", "Settlements", "Papers"] });

const listTag = { type: "MoneyRequests", id: "LIST" };
const countsTag = { type: "MoneyRequests", id: "COUNTS" };

export const moneyRequestsApi = withTags.injectEndpoints({
  endpoints: (builder) => ({
    listMoneyRequests: builder.query({
      // Filters on every tab (5 Dec 2026): the day asked on all of them; the
      // day sent and the method on the Sent tab (9 Dec 2026: Sent has both days).
      query: ({
        status,
        page = 1,
        limit = 20,
        technicianId,
        search,
        purpose,
        askedFrom,
        askedTo,
        sentFrom,
        sentTo,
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
          ...(askedFrom ? { asked_from: askedFrom } : {}),
          ...(askedTo ? { asked_to: askedTo } : {}),
          ...(sentFrom ? { sent_from: sentFrom } : {}),
          ...(sentTo ? { sent_to: sentTo } : {}),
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
      // The batch number is required to approve (owner, 9 Dec 2026).
      query: ({ id, amount, batchNumber, note }) => ({
        url: `/finance/money-requests/${id}/approve`,
        method: "POST",
        body: { amount, batch_number: batchNumber, note },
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
      query: ({ id, amount, method, reference, date, missingBatteryIds }) => ({
        url: `/finance/money-requests/${id}/sent`,
        method: "POST",
        // The reference is optional (owner, 1 Dec): sent only when typed.
        body: {
          amount,
          date,
          method,
          ...(reference ? { reference } : {}),
          // Missing van batteries taken off this request.
          ...(missingBatteryIds?.length ? { missing_battery_ids: missingBatteryIds } : {}),
        },
      }),
      invalidatesTags: [listTag, countsTag, "Papers", "Settlements", "Jobs", "Job", "Dashboard"],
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
