import { apiSlice } from "./apiSlice";

// Packages technicians sold from their app, as the finance portal lists them
// (/api/finance-overview, full admins only). A full admin can confirm or
// refuse a Fawran transfer here too, with finance's own handlers.
const withTags = apiSlice.enhanceEndpoints({ addTagTypes: ["PackageSales"] });

export const packageSalesApi = withTags.injectEndpoints({
  endpoints: (builder) => ({
    getAdminPackageSales: builder.query({
      query: ({ month, technicianId, method, status, search } = {}) => ({
        url: "/finance-overview/package-sales",
        params: {
          ...(month ? { month } : {}),
          ...(technicianId ? { technician_id: technicianId } : {}),
          ...(method ? { method } : {}),
          ...(status ? { status } : {}),
          ...(search ? { q: search } : {}),
        },
      }),
      providesTags: ["PackageSales"],
    }),
    confirmAdminFawranSale: builder.mutation({
      query: ({ id, reference, note }) => ({
        url: `/finance-overview/package-sales/${id}/confirm-fawran`,
        method: "POST",
        body: { ...(reference ? { reference } : {}), ...(note ? { note } : {}) },
      }),
      invalidatesTags: ["PackageSales", "NavBadges", "CustomerMembership"],
    }),
    rejectAdminFawranSale: builder.mutation({
      query: ({ id, note }) => ({
        url: `/finance-overview/package-sales/${id}/reject-fawran`,
        method: "POST",
        body: { note },
      }),
      invalidatesTags: ["PackageSales", "NavBadges", "CustomerMembership"],
    }),
  }),
});

export const {
  useGetAdminPackageSalesQuery,
  useConfirmAdminFawranSaleMutation,
  useRejectAdminFawranSaleMutation,
} = packageSalesApi;
