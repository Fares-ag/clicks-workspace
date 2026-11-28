import { apiSlice } from "./apiSlice";

export const sosApi = apiSlice.injectEndpoints({
  endpoints: (builder) => ({
    getSOSRequests: builder.query({
      query: ({ page = 1, limit = 20, search = "", status, sort } = {}) => {
        let url = `/sos?page=${page}&limit=${limit}`;
        if (search) url += `&search=${encodeURIComponent(search)}`;
        if (status) url += `&status=${encodeURIComponent(status)}`;
        if (sort) url += `&sort=${encodeURIComponent(sort)}`;
        return { url, method: "GET" };
      },
      providesTags: ["SOS"],
      keepUnusedDataFor: 180,
    }),
    getSOSById: builder.query({
      query: (id) => ({ url: `/sos/${id}`, method: "GET" }),
      providesTags: ["SOS"],
    }),
    claimSOS: builder.mutation({
      query: (id) => ({
        url: `/sos/${id}/claim`,
        method: "POST",
        body: {},
      }),
      invalidatesTags: ["SOS", "NavBadges"],
    }),
    claimNextSOS: builder.mutation({
      query: () => ({
        url: `/sos/claim-next`,
        method: "POST",
        body: {},
      }),
      invalidatesTags: ["SOS", "NavBadges"],
    }),
    // "Still on it": sent every minute while the job form is open. Refreshes
    // nothing, so it never makes other pages reload.
    renewSOSClaim: builder.mutation({
      query: (id) => ({
        url: `/sos/${id}/claim/renew`,
        method: "POST",
        body: {},
      }),
    }),
    // Hand a claimed SOS back to the queue.
    releaseSOS: builder.mutation({
      query: (id) => ({
        url: `/sos/${id}/release`,
        method: "POST",
        body: {},
      }),
      invalidatesTags: ["SOS", "NavBadges", "Notifications"],
    }),
    // Not a job (prank, duplicate, solved on the phone). The customer sees the reason.
    closeSOS: builder.mutation({
      query: ({ id, reason }) => ({
        url: `/sos/${id}/close`,
        method: "POST",
        body: { reason },
      }),
      invalidatesTags: ["SOS", "NavBadges", "Notifications"],
    }),
    // Turn the SOS into a booking for later.
    scheduleSOS: builder.mutation({
      query: ({ id, service_type, scheduled_for, customer_vehicle_id }) => ({
        url: `/sos/${id}/schedule`,
        method: "POST",
        body: { service_type, scheduled_for, customer_vehicle_id },
      }),
      invalidatesTags: ["SOS", "ServiceRequest", "NavBadges", "Notifications"],
    }),
    // Admins only: take over a claim held by a dispatcher who is away.
    takeoverSOS: builder.mutation({
      query: (id) => ({
        url: `/sos/${id}/takeover`,
        method: "POST",
        body: {},
      }),
      invalidatesTags: ["SOS", "NavBadges"],
    }),
  }),
});

export const {
  useGetSOSRequestsQuery,
  useGetSOSByIdQuery,
  useLazyGetSOSByIdQuery,
  useClaimSOSMutation,
  useClaimNextSOSMutation,
  useRenewSOSClaimMutation,
  useReleaseSOSMutation,
  useCloseSOSMutation,
  useScheduleSOSMutation,
  useTakeoverSOSMutation,
} = sosApi;

/** One line a dispatcher can act on, for an SOS action the server refused. */
export function sosErrorMessage(err, fallback = "Something went wrong with this SOS") {
  const data = err?.data || {};
  switch (data.code) {
    case "SOS_ALREADY_CLAIMED":
      return data.claimed_by?.name
        ? `${data.claimed_by.name} is already working on this SOS.`
        : "Another dispatcher is already working on this SOS.";
    case "SOS_NOT_CLAIMED":
      return "You no longer hold this SOS. It went back to the queue.";
    case "SOS_ALREADY_HANDLED":
      return "A job already exists for this SOS.";
    case "SOS_UNAVAILABLE":
    case "SOS_NOT_CLOSABLE":
      return "This SOS is closed and can no longer be worked on.";
    case "SOS_QUEUE_EMPTY":
      return "No unclaimed pending SOS.";
    case "SOS_NOT_FOUND":
      return "This SOS no longer exists.";
    default:
      return data.error || data.message || fallback;
  }
}
