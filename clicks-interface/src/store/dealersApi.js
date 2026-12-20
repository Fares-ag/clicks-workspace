import { apiSlice } from "./apiSlice";

/**
 * Dealerships (server: /api/insurers, kind "dealer"): the list, a new
 * dealership, and its cover plans and branches. Full admins only.
 */
export const dealersApi = apiSlice.enhanceEndpoints({ addTagTypes: ["DealerPlan", "DealerBranch"] }).injectEndpoints({
  endpoints: (builder) => ({
    getDealerships: builder.query({
      query: () => ({ url: "/insurers?kind=dealer", method: "GET" }),
      providesTags: ["Insurer"],
    }),
    createDealership: builder.mutation({
      query: (body) => ({ url: "/insurers", method: "POST", body: { ...body, kind: "dealer" } }),
      invalidatesTags: ["Insurer"],
    }),

    getDealerPlans: builder.query({
      query: (insurerId) => ({ url: `/insurers/${insurerId}/plans`, method: "GET" }),
      providesTags: ["DealerPlan"],
    }),
    createDealerPlan: builder.mutation({
      query: ({ insurerId, ...body }) => ({ url: `/insurers/${insurerId}/plans`, method: "POST", body }),
      invalidatesTags: ["DealerPlan"],
    }),
    updateDealerPlan: builder.mutation({
      query: ({ insurerId, planId, ...body }) => ({ url: `/insurers/${insurerId}/plans/${planId}`, method: "PATCH", body }),
      invalidatesTags: ["DealerPlan"],
    }),
    deleteDealerPlan: builder.mutation({
      query: ({ insurerId, planId }) => ({ url: `/insurers/${insurerId}/plans/${planId}`, method: "DELETE" }),
      invalidatesTags: ["DealerPlan"],
    }),

    getDealerBranches: builder.query({
      query: (insurerId) => ({ url: `/insurers/${insurerId}/branches`, method: "GET" }),
      providesTags: ["DealerBranch"],
    }),
    createDealerBranch: builder.mutation({
      query: ({ insurerId, ...body }) => ({ url: `/insurers/${insurerId}/branches`, method: "POST", body }),
      invalidatesTags: ["DealerBranch"],
    }),
    updateDealerBranch: builder.mutation({
      query: ({ insurerId, branchId, ...body }) => ({ url: `/insurers/${insurerId}/branches/${branchId}`, method: "PATCH", body }),
      invalidatesTags: ["DealerBranch"],
    }),
    deleteDealerBranch: builder.mutation({
      query: ({ insurerId, branchId }) => ({ url: `/insurers/${insurerId}/branches/${branchId}`, method: "DELETE" }),
      invalidatesTags: ["DealerBranch"],
    }),
  }),
});

export const {
  useGetDealershipsQuery,
  useCreateDealershipMutation,
  useGetDealerPlansQuery,
  useCreateDealerPlanMutation,
  useUpdateDealerPlanMutation,
  useDeleteDealerPlanMutation,
  useGetDealerBranchesQuery,
  useCreateDealerBranchMutation,
  useUpdateDealerBranchMutation,
  useDeleteDealerBranchMutation,
} = dealersApi;
