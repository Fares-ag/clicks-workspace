import { apiSlice } from "./apiSlice";

/** Query string for Dispatcher Logs (skips empty filters). */
function staffActivityQuery({ page = 1, limit = 50, search, admin_id, role, group, action, from, to, format, tz } = {}) {
  const params = new URLSearchParams();
  params.set("page", String(page));
  params.set("limit", String(limit));
  if (search) params.set("search", search);
  if (admin_id) params.set("admin_id", admin_id);
  if (role) params.set("role", role);
  if (group) params.set("group", group);
  if (action) params.set("action", action);
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  if (format) params.set("format", format);
  if (tz) params.set("tz", tz);
  return params.toString();
}

export const staffActivityApi = apiSlice.injectEndpoints({
  endpoints: (builder) => ({
    getStaffActivity: builder.query({
      query: (args) => ({ url: `/admins/staff-activity?${staffActivityQuery(args)}`, method: "GET" }),
      keepUnusedDataFor: 30,
    }),
    getStaffActivityFilters: builder.query({
      query: () => ({ url: "/admins/staff-activity/filters", method: "GET" }),
    }),
    /** CSV of the current filter — needs the auth header, so it goes through RTK. */
    exportStaffActivityCSV: builder.query({
      query: (args) => ({
        url: `/admins/staff-activity?${staffActivityQuery({ ...args, format: "csv" })}`,
        method: "GET",
        responseHandler: (response) => response.text(),
      }),
      keepUnusedDataFor: 0,
    }),
  }),
});

export const {
  useGetStaffActivityQuery,
  useGetStaffActivityFiltersQuery,
  useLazyExportStaffActivityCSVQuery,
} = staffActivityApi;
