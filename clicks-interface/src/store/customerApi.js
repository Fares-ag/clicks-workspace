import { apiSlice } from "./apiSlice";

export const customerApi = apiSlice.injectEndpoints({
  endpoints: (builder) => ({
    // search: a phone number in any shape, a name, an email or a client id
    // (the server reads them all). status: "Active" or "Inactive" (blocked).
    getCustomers: builder.query({
      query: ({ page = 1, limit = 10, search = "", status } = {}) => {
        let url = `/customers?page=${page}&limit=${limit}&search=${encodeURIComponent(search)}`;
        if (status) url += `&status=${encodeURIComponent(status)}`;
        return { url, method: "GET" };
      },
      providesTags: ["Customer"]
    }),
    getCustomerById: builder.query({
      query: (id) => ({
        url: `/customers/${id}`,
        method: "GET"
      }),
      providesTags: ["Customer"]
    }),
    updateCustomer: builder.mutation({
      query: ({ id, ...body }) => ({
        url: `/customers/${id}`,
        method: "PUT",
        body
      }),
      invalidatesTags: ["Customer"]
    }),
    deleteCustomer: builder.mutation({
      query: (id) => ({
        url: `/customers/${id}`,
        method: "DELETE"
      }),
      invalidatesTags: ["Customer"]
    })
  })
});

export const {
  useGetCustomersQuery,
  useGetCustomerByIdQuery,
  useUpdateCustomerMutation,
  useDeleteCustomerMutation
} = customerApi;
