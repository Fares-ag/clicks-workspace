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
  }),
});

export const {
  useGetOpsSettingsQuery,
  useGetOpsSettingsMetaQuery,
  useUpdateOpsSettingsMutation,
} = opsSettingsApi;
