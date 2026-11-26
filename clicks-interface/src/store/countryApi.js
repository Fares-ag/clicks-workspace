import { apiSlice } from "./apiSlice";

/**
 * Countries (markets) and the head-office comparison.
 *
 * getCountries answers differently by who asks: a Super Admin gets every
 * country, anyone else gets the one they work in. The rest is head office
 * only; the server refuses everyone else.
 */
export const countryApi = apiSlice.injectEndpoints({
  endpoints: (builder) => ({
    getCountries: builder.query({
      query: () => ({ url: "/countries", method: "GET" }),
      transformResponse: (res) => res?.countries || [],
      providesTags: ["Country"],
    }),
    createCountry: builder.mutation({
      query: (body) => ({ url: "/countries", method: "POST", body }),
      invalidatesTags: ["Country", "Comparison"],
    }),
    updateCountry: builder.mutation({
      query: ({ code, ...body }) => ({ url: `/countries/${code}`, method: "PATCH", body }),
      invalidatesTags: ["Country", "Comparison"],
    }),
    getComparison: builder.query({
      query: ({ from, to } = {}) => {
        const params = new URLSearchParams();
        if (from) params.set("from", from);
        if (to) params.set("to", to);
        const qs = params.toString();
        return { url: `/super/comparison${qs ? `?${qs}` : ""}`, method: "GET" };
      },
      transformResponse: (res) => res?.countries || [],
      providesTags: ["Comparison"],
    }),
    getComparisonSeries: builder.query({
      query: ({ metric, days = 30 }) => ({
        url: `/super/series?metric=${encodeURIComponent(metric)}&days=${days}`,
        method: "GET",
      }),
    }),
    enterCountry: builder.mutation({
      query: (code) => ({ url: "/super/enter-country", method: "POST", body: { code } }),
    }),
    getZones: builder.query({
      query: (code) => ({ url: `/super/countries/${code}/zones`, method: "GET" }),
      providesTags: (_r, _e, code) => [{ type: "Zone", id: code }],
    }),
    saveZoneDraft: builder.mutation({
      query: ({ code, zoneId, name, draft }) => ({
        url: `/super/countries/${code}/zones/${zoneId}`,
        method: "PUT",
        body: { name, draft },
      }),
      invalidatesTags: (_r, _e, { code }) => [{ type: "Zone", id: code }],
    }),
    publishZone: builder.mutation({
      query: ({ code, zoneId }) => ({
        url: `/super/countries/${code}/zones/${zoneId}/publish`,
        method: "POST",
      }),
      invalidatesTags: (_r, _e, { code }) => [{ type: "Zone", id: code }, "Country"],
    }),
    restoreZoneVersion: builder.mutation({
      query: ({ code, zoneId, version }) => ({
        url: `/super/countries/${code}/zones/${zoneId}/restore`,
        method: "POST",
        body: { version },
      }),
      invalidatesTags: (_r, _e, { code }) => [{ type: "Zone", id: code }, "Country"],
    }),
    unpublishZone: builder.mutation({
      query: ({ code, zoneId }) => ({
        url: `/super/countries/${code}/zones/${zoneId}/unpublish`,
        method: "POST",
      }),
      invalidatesTags: (_r, _e, { code }) => [{ type: "Zone", id: code }, "Country"],
    }),
    getSuperAudit: builder.query({
      query: ({ limit = 50 } = {}) => ({ url: `/super/audit?limit=${limit}`, method: "GET" }),
      transformResponse: (res) => res?.entries || [],
      providesTags: ["SuperAudit"],
    }),
    getSuperStaff: builder.query({
      query: () => ({ url: "/super/staff", method: "GET" }),
      transformResponse: (res) => res?.countries || [],
      // The list names each country's admins and finance people.
      providesTags: ["Admin", "FinanceUser"],
    }),
  }),
});

export const {
  useGetCountriesQuery,
  useCreateCountryMutation,
  useUpdateCountryMutation,
  useGetComparisonQuery,
  useGetComparisonSeriesQuery,
  useEnterCountryMutation,
  useGetZonesQuery,
  useSaveZoneDraftMutation,
  usePublishZoneMutation,
  useRestoreZoneVersionMutation,
  useUnpublishZoneMutation,
  useGetSuperAuditQuery,
  useGetSuperStaffQuery,
} = countryApi;
