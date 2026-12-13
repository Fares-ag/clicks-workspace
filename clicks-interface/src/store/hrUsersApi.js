import { apiSlice } from "./apiSlice";

/** HR portal logins, managed by full admins (server: /api/hr-users). */
export const hrUsersApi = apiSlice.injectEndpoints({
  endpoints: (builder) => ({
    getHrUsers: builder.query({
      query: () => ({ url: "/hr-users", method: "GET" }),
      providesTags: ["HrUser"],
    }),
    createHrUser: builder.mutation({
      query: (body) => ({ url: "/hr-users", method: "POST", body }),
      invalidatesTags: ["HrUser"],
    }),
    updateHrUser: builder.mutation({
      query: ({ id, ...body }) => ({ url: `/hr-users/${id}`, method: "PATCH", body }),
      invalidatesTags: ["HrUser"],
    }),
    resetHrUserPassword: builder.mutation({
      query: ({ id, password }) => ({
        url: `/hr-users/${id}/reset-password`,
        method: "POST",
        body: { password },
      }),
      invalidatesTags: ["HrUser"],
    }),
    resetHrUserTwoStep: builder.mutation({
      query: ({ id }) => ({ url: `/hr-users/${id}/reset-two-step`, method: "POST" }),
      invalidatesTags: ["HrUser"],
    }),
  }),
});

export const {
  useGetHrUsersQuery,
  useCreateHrUserMutation,
  useUpdateHrUserMutation,
  useResetHrUserPasswordMutation,
  useResetHrUserTwoStepMutation,
} = hrUsersApi;
