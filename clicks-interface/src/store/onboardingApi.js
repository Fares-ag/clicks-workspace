import { apiSlice } from "./apiSlice";

/** Customer onboarding: the Mobile Support Specialist's workspace. */

function listParams({ page = 1, limit = 15, search = "", status, due, mine, inspection } = {}) {
  const params = new URLSearchParams();
  params.set("page", String(page));
  params.set("limit", String(limit));
  if (search) params.set("search", search);
  if (due) params.set("due", "1");
  else if (inspection) params.set("inspection", inspection);
  else if (status) params.set("status", status);
  if (mine) params.set("mine", "1");
  return params.toString();
}

export const onboardingApi = apiSlice.injectEndpoints({
  endpoints: (builder) => ({
    getOnboardingList: builder.query({
      query: (args) => ({ url: `/onboarding?${listParams(args)}`, method: "GET" }),
      providesTags: ["Onboarding"],
    }),
    getOnboardingSummary: builder.query({
      query: () => ({ url: "/onboarding/summary", method: "GET" }),
      providesTags: ["Onboarding"],
    }),
    lookupOnboardingPhone: builder.query({
      query: (phone) => ({
        url: `/onboarding/lookup?phone=${encodeURIComponent(phone)}`,
        method: "GET",
      }),
      providesTags: ["Onboarding"],
      keepUnusedDataFor: 30,
    }),
    getOnboardingCatalog: builder.query({
      query: () => ({ url: "/onboarding/catalog", method: "GET" }),
      keepUnusedDataFor: 600,
    }),
    getOnboardingModels: builder.query({
      query: (makeId) => ({
        url: `/onboarding/catalog/models?make=${encodeURIComponent(makeId)}`,
        method: "GET",
      }),
      keepUnusedDataFor: 600,
    }),
    getOnboardingStaff: builder.query({
      query: () => ({ url: "/onboarding/staff", method: "GET" }),
      keepUnusedDataFor: 300,
    }),
    getOnboardingCustomer: builder.query({
      query: (id) => ({ url: `/onboarding/${id}`, method: "GET" }),
      providesTags: ["Onboarding"],
    }),
    createOnboardingCustomer: builder.mutation({
      query: (body) => ({ url: "/onboarding", method: "POST", body }),
      invalidatesTags: ["Onboarding"],
    }),
    updateOnboardingCustomer: builder.mutation({
      query: ({ id, ...body }) => ({ url: `/onboarding/${id}`, method: "PATCH", body }),
      invalidatesTags: ["Onboarding"],
    }),
    addOnboardingNote: builder.mutation({
      query: ({ id, ...body }) => ({ url: `/onboarding/${id}/notes`, method: "POST", body }),
      invalidatesTags: ["Onboarding"],
    }),
    recordOnboardingInvite: builder.mutation({
      query: ({ id, channel }) => ({
        url: `/onboarding/${id}/invite`,
        method: "POST",
        body: { channel },
      }),
      invalidatesTags: ["Onboarding"],
    }),
    addOnboardingVehicle: builder.mutation({
      query: ({ id, ...body }) => ({ url: `/onboarding/${id}/vehicles`, method: "POST", body }),
      invalidatesTags: ["Onboarding"],
    }),
    // Free inspection: offer a time (or change it), or take the offer back.
    offerOnboardingInspection: builder.mutation({
      query: ({ id, ...body }) => ({ url: `/onboarding/${id}/inspection`, method: "POST", body }),
      invalidatesTags: ["Onboarding"],
    }),
    withdrawOnboardingInspection: builder.mutation({
      query: ({ id, reason }) => ({
        url: `/onboarding/${id}/inspection/withdraw`,
        method: "POST",
        body: { reason },
      }),
      invalidatesTags: ["Onboarding"],
    }),
    removeOnboardingVehicle: builder.mutation({
      query: ({ id, vehicleId }) => ({
        url: `/onboarding/${id}/vehicles/${vehicleId}`,
        method: "DELETE",
      }),
      invalidatesTags: ["Onboarding"],
    }),
  }),
});

export const {
  useGetOnboardingListQuery,
  useGetOnboardingSummaryQuery,
  useLookupOnboardingPhoneQuery,
  useGetOnboardingCatalogQuery,
  useGetOnboardingModelsQuery,
  useGetOnboardingStaffQuery,
  useGetOnboardingCustomerQuery,
  useCreateOnboardingCustomerMutation,
  useUpdateOnboardingCustomerMutation,
  useAddOnboardingNoteMutation,
  useRecordOnboardingInviteMutation,
  useAddOnboardingVehicleMutation,
  useRemoveOnboardingVehicleMutation,
  useOfferOnboardingInspectionMutation,
  useWithdrawOnboardingInspectionMutation,
} = onboardingApi;
