import { apiSlice } from "./apiSlice";

// Full-admin: settings the apps read without a deploy (allowed phone
// countries, service areas, support and on-call numbers).
export const opsSettingsApi = apiSlice.injectEndpoints({
  endpoints: (builder) => ({
    getOpsSettings: builder.query({
      query: () => "/ops-settings",
      providesTags: ["OpsSettings"],
    }),
    getOpsSettingsMeta: builder.query({
      query: () => "/ops-settings/meta",
    }),
    updateOpsSettings: builder.mutation({
      query: (body) => ({ url: "/ops-settings", method: "PUT", body }),
      invalidatesTags: ["OpsSettings"],
    }),
    // A photo for a service on the app's Services tab; used once the list is
    // saved with its id.
    uploadServicePhoto: builder.mutation({
      query: (data) => ({ url: "/ops-settings/service-photos", method: "POST", body: { data } }),
    }),
  }),
});

export const {
  useGetOpsSettingsQuery,
  useGetOpsSettingsMetaQuery,
  useUpdateOpsSettingsMutation,
  useUploadServicePhotoMutation,
} = opsSettingsApi;
