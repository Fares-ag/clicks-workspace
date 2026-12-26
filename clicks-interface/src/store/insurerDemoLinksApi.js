import { apiSlice } from "./apiSlice";

/**
 * Private links to the insurance portal's demo (server: /api/insurers/demo-links).
 * Full admins only. A new link's address is in the create answer, once; the
 * list never carries it.
 */
export const insurerDemoLinksApi = apiSlice
  .enhanceEndpoints({ addTagTypes: ["InsurerDemoLink"] })
  .injectEndpoints({
    endpoints: (builder) => ({
      getInsurerDemoLinks: builder.query({
        query: () => ({ url: "/insurers/demo-links", method: "GET" }),
        providesTags: ["InsurerDemoLink"],
      }),
      createInsurerDemoLink: builder.mutation({
        query: (body) => ({ url: "/insurers/demo-links", method: "POST", body }),
        invalidatesTags: ["InsurerDemoLink"],
      }),
      revokeInsurerDemoLink: builder.mutation({
        query: (id) => ({ url: `/insurers/demo-links/${id}/revoke`, method: "POST" }),
        invalidatesTags: ["InsurerDemoLink"],
      }),
    }),
  });

export const {
  useGetInsurerDemoLinksQuery,
  useCreateInsurerDemoLinkMutation,
  useRevokeInsurerDemoLinkMutation,
} = insurerDemoLinksApi;
