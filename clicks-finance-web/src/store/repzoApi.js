import { apiSlice } from "./apiSlice";

// Repzo keeps the books. The server sends it each audited job (an invoice and
// its payment), each refund (a credit note), and packages and inspection fees
// paid by card. These calls only show what went and let finance send a failed
// one again or say it was handled by hand.
const withTags = apiSlice.enhanceEndpoints({ addTagTypes: ["Repzo"] });

const listTag = { type: "Repzo", id: "LIST" };
const statusTag = { type: "Repzo", id: "STATUS" };

export const repzoApi = withTags.injectEndpoints({
  endpoints: (builder) => ({
    getRepzoStatus: builder.query({
      query: () => "/finance/repzo/status",
      providesTags: [statusTag],
    }),
    listRepzoItems: builder.query({
      query: ({ status, q, page = 1, limit = 25 } = {}) => ({
        url: "/finance/repzo/items",
        params: { page, limit, ...(status ? { status } : {}), ...(q ? { q } : {}) },
      }),
      providesTags: [listTag],
    }),
    getJobRepzoItems: builder.query({
      query: (jobId) => `/finance/repzo/jobs/${jobId}`,
      providesTags: (result, error, jobId) => [{ type: "Repzo", id: `JOB-${jobId}` }, listTag],
    }),
    checkRepzo: builder.mutation({
      query: () => ({ url: "/finance/repzo/check", method: "POST" }),
    }),
    runRepzoNow: builder.mutation({
      query: () => ({ url: "/finance/repzo/run", method: "POST" }),
      invalidatesTags: [listTag, statusTag],
    }),
    retryRepzoItem: builder.mutation({
      query: (id) => ({ url: `/finance/repzo/items/${id}/retry`, method: "POST" }),
      invalidatesTags: [listTag, statusTag],
    }),
    markRepzoItemHandled: builder.mutation({
      query: ({ id, note }) => ({
        url: `/finance/repzo/items/${id}/handled`,
        method: "POST",
        body: { note },
      }),
      invalidatesTags: [listTag, statusTag],
    }),
    clearRepzoItemChanged: builder.mutation({
      query: (id) => ({ url: `/finance/repzo/items/${id}/clear-changed`, method: "POST" }),
      invalidatesTags: [listTag, statusTag],
    }),
  }),
});

export const {
  useGetRepzoStatusQuery,
  useListRepzoItemsQuery,
  useGetJobRepzoItemsQuery,
  useCheckRepzoMutation,
  useRunRepzoNowMutation,
  useRetryRepzoItemMutation,
  useMarkRepzoItemHandledMutation,
  useClearRepzoItemChangedMutation,
} = repzoApi;
