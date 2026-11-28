import { apiSlice } from "./apiSlice";

export const serviceRequestApi = apiSlice.injectEndpoints({
  endpoints: (builder) => ({
    getServiceRequests: builder.query({
      query: ({ page = 1, limit = 20, search = "", status, timing } = {}) => {
        let url = `/service-requests?page=${page}&limit=${limit}`;
        if (search) url += `&search=${encodeURIComponent(search)}`;
        if (status) url += `&status=${encodeURIComponent(status)}`;
        if (timing) url += `&timing=${encodeURIComponent(timing)}`;
        return { url, method: "GET" };
      },
      providesTags: ["ServiceRequest"],
      keepUnusedDataFor: 180,
    }),
    getServiceRequestById: builder.query({
      query: (id) => ({ url: `/service-requests/${id}`, method: "GET" }),
      providesTags: ["ServiceRequest"],
    }),
    // The booking without its photos: is it still open, and which lead has it.
    // Used by the booking popup (polled while it is on screen).
    getServiceRequestStatus: builder.query({
      query: (id) => ({ url: `/service-requests/${id}?photos=0`, method: "GET" }),
      providesTags: ["ServiceRequest"],
      keepUnusedDataFor: 30,
    }),
    openOfferLead: builder.mutation({
      query: (id) => ({
        url: `/service-requests/offers/${id}/open-lead`,
        method: "POST",
      }),
      invalidatesTags: ["ServiceRequest", "Lead"],
    }),
    // Staff cannot take the booking: closes it and tells the customer why.
    declineServiceRequest: builder.mutation({
      query: ({ id, reason }) => ({
        url: `/service-requests/${id}/decline`,
        method: "POST",
        body: { reason },
      }),
      invalidatesTags: ["ServiceRequest", "Lead"],
    }),
  }),
});

export const {
  useGetServiceRequestsQuery,
  useGetServiceRequestByIdQuery,
  useLazyGetServiceRequestByIdQuery,
  useGetServiceRequestStatusQuery,
  useLazyGetServiceRequestStatusQuery,
  useDeclineServiceRequestMutation,
  useOpenOfferLeadMutation,
} = serviceRequestApi;
