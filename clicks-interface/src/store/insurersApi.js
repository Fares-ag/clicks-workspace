import { apiSlice } from "./apiSlice";

/**
 * Insurers, their covered cars, their portal logins and the tow partners
 * (server: /api/insurers). Full admins only, except the cover check, which
 * every office user's job form asks as a plate is typed.
 */
export const insurersApi = apiSlice.injectEndpoints({
  endpoints: (builder) => ({
    getInsurers: builder.query({
      // { kind: "insurer" | "dealer" } lists one kind of account; nothing lists both.
      query: (arg) => ({ url: arg?.kind ? `/insurers?kind=${encodeURIComponent(arg.kind)}` : "/insurers", method: "GET" }),
      providesTags: ["Insurer"],
    }),
    createInsurer: builder.mutation({
      query: (body) => ({ url: "/insurers", method: "POST", body }),
      invalidatesTags: ["Insurer"],
    }),
    getInsurer: builder.query({
      query: (id) => ({ url: `/insurers/${id}`, method: "GET" }),
      providesTags: ["Insurer"],
    }),
    updateInsurer: builder.mutation({
      query: ({ id, ...body }) => ({ url: `/insurers/${id}`, method: "PATCH", body }),
      invalidatesTags: ["Insurer"],
    }),

    // What drivers said, one quarter at a time: Sanad's own, with the totals to hand over.
    getDriverScores: builder.query({
      query: ({ insurerId, quarter = "" }) => ({
        url: `/insurers/${insurerId}/driver-scores${quarter ? `?quarter=${encodeURIComponent(quarter)}` : ""}`,
        method: "GET",
      }),
      keepUnusedDataFor: 30,
    }),

    // Portal logins.
    createInsurerUser: builder.mutation({
      query: ({ insurerId, ...body }) => ({
        url: `/insurers/${insurerId}/users`,
        method: "POST",
        body,
      }),
      invalidatesTags: ["Insurer"],
    }),
    updateInsurerUser: builder.mutation({
      query: ({ insurerId, userId, ...body }) => ({
        url: `/insurers/${insurerId}/users/${userId}`,
        method: "PATCH",
        body,
      }),
      invalidatesTags: ["Insurer"],
    }),
    resetInsurerUserPassword: builder.mutation({
      query: ({ insurerId, userId, password }) => ({
        url: `/insurers/${insurerId}/users/${userId}/reset-password`,
        method: "POST",
        body: { password },
      }),
      invalidatesTags: ["Insurer"],
    }),

    // Covered cars.
    getInsurerCars: builder.query({
      query: ({ insurerId, q = "", show = "all", page = 1, limit = 25 }) => {
        const params = new URLSearchParams();
        if (q) params.set("q", q);
        params.set("show", show);
        params.set("page", String(page));
        params.set("limit", String(limit));
        return { url: `/insurers/${insurerId}/cars?${params.toString()}`, method: "GET" };
      },
      providesTags: ["InsurerCar"],
      keepUnusedDataFor: 30,
    }),
    importInsurerCars: builder.mutation({
      query: ({ insurerId, rows }) => ({
        url: `/insurers/${insurerId}/cars/import`,
        method: "POST",
        body: { rows },
      }),
      invalidatesTags: ["Insurer", "InsurerCar"],
    }),
    cancelInsurerCar: builder.mutation({
      query: ({ insurerId, carId }) => ({
        url: `/insurers/${insurerId}/cars/${carId}/cancel`,
        method: "POST",
      }),
      invalidatesTags: ["Insurer", "InsurerCar"],
    }),
    restoreInsurerCar: builder.mutation({
      query: ({ insurerId, carId }) => ({
        url: `/insurers/${insurerId}/cars/${carId}/restore`,
        method: "POST",
      }),
      invalidatesTags: ["Insurer", "InsurerCar"],
    }),

    // What a plate's cover says, for the job forms. Asked again each time:
    // a visit made a minute ago changes the answer.
    getCoverCheck: builder.query({
      query: ({ plate, jobType, ...more }) => {
        const params = new URLSearchParams();
        params.set("plate", plate);
        if (jobType) params.set("jobType", jobType);
        // A dealership's car with no plate yet: its VIN, its owner's phone or
        // the car picked from a list (vehicle_id); location sorts a tow's centres.
        for (const key of ["vin", "phone", "vehicle_id", "location"]) {
          if (more[key]) params.set(key, more[key]);
        }
        return { url: `/insurers/cover-check?${params.toString()}`, method: "GET" };
      },
      keepUnusedDataFor: 0,
    }),

    // Where an insurer's or dealership's towed car is going, the other places it may go, and the move (with a reason).
    getJobDestinations: builder.query({
      query: (jobId) => ({ url: `/insurers/jobs/${jobId}/destinations`, method: "GET" }),
      keepUnusedDataFor: 0,
    }),
    moveJobDestination: builder.mutation({
      query: ({ jobId, branch_id, reason }) => ({
        url: `/insurers/jobs/${jobId}/destination`,
        method: "POST",
        body: { branch_id, reason },
      }),
      invalidatesTags: ["Job"],
    }),

    // Tow partners: vendors that tow for us, and their drivers' accounts.
    getTowPartners: builder.query({
      query: () => ({ url: "/insurers/tow-partners", method: "GET" }),
      providesTags: ["TowPartner"],
    }),
    updateTowPartnerVendor: builder.mutation({
      query: ({ vendorId, ...body }) => ({
        url: `/insurers/tow-partners/vendors/${vendorId}`,
        method: "PATCH",
        body,
      }),
      invalidatesTags: ["TowPartner"],
    }),
    setTowPartnerDriver: builder.mutation({
      query: ({ technicianId, vendor_id }) => ({
        url: `/insurers/tow-partners/drivers/${technicianId}`,
        method: "PUT",
        body: { vendor_id: vendor_id || null },
      }),
      invalidatesTags: ["TowPartner"],
    }),
  }),
});

export const {
  useGetInsurersQuery,
  useCreateInsurerMutation,
  useGetInsurerQuery,
  useUpdateInsurerMutation,
  useGetDriverScoresQuery,
  useCreateInsurerUserMutation,
  useUpdateInsurerUserMutation,
  useResetInsurerUserPasswordMutation,
  useGetInsurerCarsQuery,
  useImportInsurerCarsMutation,
  useCancelInsurerCarMutation,
  useRestoreInsurerCarMutation,
  useGetCoverCheckQuery,
  useGetJobDestinationsQuery,
  useMoveJobDestinationMutation,
  useGetTowPartnersQuery,
  useUpdateTowPartnerVendorMutation,
  useSetTowPartnerDriverMutation,
} = insurersApi;
