import { apiSlice } from "./apiSlice";

// Packages technicians sell from their app (Settings > Sell a package), paid
// in cash, on the card machine or by Fawran. A Fawran sale waits here until
// finance says the transfer arrived (or did not).
const withTags = apiSlice.enhanceEndpoints({ addTagTypes: ["PackageSales"] });

const listTag = { type: "PackageSales", id: "LIST" };
const countsTag = { type: "PackageSales", id: "COUNTS" };

export const packageSalesApi = withTags.injectEndpoints({
  endpoints: (builder) => ({
    listPackageSales: builder.query({
      query: ({ month, technicianId, method, status, search } = {}) => ({
        url: "/finance/package-sales",
        params: {
          ...(month ? { month } : {}),
          ...(technicianId ? { technician_id: technicianId } : {}),
          ...(method ? { method } : {}),
          ...(status ? { status } : {}),
          ...(search ? { q: search } : {}),
        },
      }),
      providesTags: [listTag],
    }),
    // Polled by the menu for its badge: Fawran sales waiting for finance.
    getPackageSaleCounts: builder.query({
      query: () => "/finance/package-sales/counts",
      providesTags: [countsTag],
    }),
    confirmFawranSale: builder.mutation({
      query: ({ id, reference, note }) => ({
        url: `/finance/package-sales/${id}/confirm-fawran`,
        method: "POST",
        body: { ...(reference ? { reference } : {}), ...(note ? { note } : {}) },
      }),
      invalidatesTags: [listTag, countsTag],
    }),
    rejectFawranSale: builder.mutation({
      query: ({ id, note }) => ({
        url: `/finance/package-sales/${id}/reject-fawran`,
        method: "POST",
        body: { note },
      }),
      invalidatesTags: [listTag, countsTag],
    }),
  }),
});

export const {
  useListPackageSalesQuery,
  useGetPackageSaleCountsQuery,
  useConfirmFawranSaleMutation,
  useRejectFawranSaleMutation,
} = packageSalesApi;
