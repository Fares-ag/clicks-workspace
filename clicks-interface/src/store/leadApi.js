import { apiSlice } from "./apiSlice";

function buildLeadListQueryParams({
  page,
  limit,
  search = "",
  status,
  open,
  businessPortal,
  dateFrom,
  dateTo,
  timeFrom,
  timeTo,
  serviceType,
  source,
  leadOrigin,
  timing,
  kpi,
} = {}) {
  const params = new URLSearchParams();
  if (page != null) params.set("page", String(page));
  if (limit != null) params.set("limit", String(limit));
  if (search) params.set("search", search);
  if (status) params.set("status", status);
  if (open) params.set("open", "1");
  if (businessPortal) params.set("businessPortal", "1");
  if (dateFrom) params.set("dateFrom", dateFrom);
  if (dateTo) params.set("dateTo", dateTo);
  if (timeFrom) params.set("timeFrom", timeFrom);
  if (timeTo) params.set("timeTo", timeTo);
  if (serviceType) params.set("serviceType", serviceType);
  if (source) params.set("source", source);
  if (leadOrigin) params.set("leadOrigin", leadOrigin);
  if (timing) params.set("timing", timing);
  if (kpi) params.set("kpi", kpi);
  return params;
}

export const leadApi = apiSlice.injectEndpoints({
  endpoints: (builder) => ({
    getLeadStats: builder.query({
      query: (args = {}) => ({
        url: `/leads/stats?${buildLeadListQueryParams(args).toString()}`,
        method: "GET",
      }),
      providesTags: ["Lead"],
      keepUnusedDataFor: 60,
    }),
    getLeads: builder.query({
      query: (args = {}) => {
        const params = buildLeadListQueryParams({
          page: args.page ?? 1,
          limit: args.limit ?? 20,
          ...args,
        });
        return { url: `/leads?${params.toString()}`, method: "GET" };
      },
      providesTags: ["Lead"],
      keepUnusedDataFor: 180,
    }),
    getLeadById: builder.query({
      query: (id) => ({ url: `/leads/${id}`, method: "GET" }),
      providesTags: (_r, _e, id) => [{ type: "Lead", id }],
    }),
    getLeadByServiceRequest: builder.query({
      query: (serviceRequestId) => ({
        url: `/leads/by-service-request/${serviceRequestId}`,
        method: "GET",
      }),
      providesTags: ["Lead"],
    }),
    createLead: builder.mutation({
      query: (body) => ({ url: "/leads", method: "POST", body }),
      invalidatesTags: ["Lead"],
    }),
    updateLead: builder.mutation({
      query: ({ id, ...body }) => ({
        url: `/leads/${id}`,
        method: "PATCH",
        body,
      }),
      invalidatesTags: (_r, _e, { id }) => [{ type: "Lead", id }, "Lead"],
    }),
    convertLead: builder.mutation({
      query: ({ id, ...body }) => ({
        url: `/leads/${id}/convert`,
        method: "POST",
        body,
      }),
      invalidatesTags: ["Lead", "Job", "ServiceRequest"],
    }),
    markLeadLost: builder.mutation({
      query: ({ id, lost_reason }) => ({
        url: `/leads/${id}/lost`,
        method: "POST",
        body: { lost_reason },
      }),
      invalidatesTags: ["Lead"],
    }),
  }),
});

export const {
  useGetLeadStatsQuery,
  useGetLeadsQuery,
  useGetLeadByIdQuery,
  useGetLeadByServiceRequestQuery,
  useCreateLeadMutation,
  useUpdateLeadMutation,
  useConvertLeadMutation,
  useMarkLeadLostMutation,
} = leadApi;
