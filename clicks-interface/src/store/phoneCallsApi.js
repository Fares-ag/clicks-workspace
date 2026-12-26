import { apiSlice } from "./apiSlice";

/** The office phone system: who is calling, missed calls, and recordings. */
export const phoneCallsApi = apiSlice.injectEndpoints({
  endpoints: (builder) => ({
    getLiveCall: builder.query({
      query: () => ({ url: "/phone-calls/live", method: "GET" }),
      keepUnusedDataFor: 0,
    }),
    getMissedCalls: builder.query({
      query: () => ({ url: "/phone-calls/missed", method: "GET" }),
      // A new lead or job for a caller takes them off the list.
      providesTags: ["Lead", "Job", "PhoneCall"],
      keepUnusedDataFor: 15,
    }),
    clearMissedCall: builder.mutation({
      query: (phone) => ({ url: "/phone-calls/missed/clear", method: "POST", body: { phone } }),
      invalidatesTags: ["PhoneCall"],
    }),
    getCustomerCalls: builder.query({
      query: ({ kind, id }) => ({ url: `/phone-calls/${kind}/${id}`, method: "GET" }),
      providesTags: ["PhoneCall"],
      keepUnusedDataFor: 15,
    }),
    // A mutation, so the audio is never kept in the store: only the address
    // of the browser's own temporary copy, which the player lets go of.
    playRecording: builder.mutation({
      query: ({ kind, id, callId }) => ({
        url: `/phone-calls/${kind}/${id}/${encodeURIComponent(callId)}/recording`,
        method: "GET",
        responseHandler: async (response) =>
          response.ok ? URL.createObjectURL(await response.blob()) : response.json(),
      }),
    }),
  }),
});

export const {
  useGetLiveCallQuery,
  useGetMissedCallsQuery,
  useClearMissedCallMutation,
  useGetCustomerCallsQuery,
  usePlayRecordingMutation,
} = phoneCallsApi;
