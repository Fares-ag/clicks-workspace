import { apiSlice } from "./apiSlice";

/**
 * Each change answers with the whole ticket: put it on the open ticket page
 * straight away, so the status, assignee and conversation update at once
 * (the lists still refetch through the tag).
 */
const showReturnedTicket = async ({ id }, { dispatch, queryFulfilled }) => {
  try {
    const { data } = await queryFulfilled;
    if (!data?.ticket) return;
    dispatch(
      supportTicketApi.util.updateQueryData("getSupportTicketById", id, (draft) => {
        draft.ticket = data.ticket;
      })
    );
  } catch {
    // The page shows the error from the mutation itself.
  }
};

/**
 * Support tickets (Contact Us). The server answers:
 *   list    { tickets, total, page, limit }
 *   one     { ticket }
 *   reply   { ticket, delivery, warning? }   warning: saved, but call the customer
 * Everything uses the "SupportTicket" tag, which the live alert for a new
 * ticket also invalidates.
 */
export const supportTicketApi = apiSlice.injectEndpoints({
  endpoints: (builder) => ({
    getSupportTickets: builder.query({
      query: ({ page = 1, limit = 20, search = "", status, source } = {}) => {
        let url = `/contact-us?page=${page}&limit=${limit}&search=${encodeURIComponent(search)}`;
        if (status) url += `&status=${encodeURIComponent(status)}`;
        if (source) url += `&source=${encodeURIComponent(source)}`;
        return { url, method: "GET" };
      },
      providesTags: ["SupportTicket"]
    }),
    getSupportTicketById: builder.query({
      query: (id) => ({ url: `/contact-us/${id}`, method: "GET" }),
      providesTags: ["SupportTicket"]
    }),
    // { id, status?, assigned_to? }  assigned_to: an admin id, or null for nobody.
    updateSupportTicket: builder.mutation({
      query: ({ id, ...body }) => ({
        url: `/contact-us/${id}`,
        method: "PATCH",
        body
      }),
      onQueryStarted: showReturnedTicket,
      invalidatesTags: ["SupportTicket"]
    }),
    // { id, message, status? }  Sent to the customer (app, or email for a website visitor).
    replyToSupportTicket: builder.mutation({
      query: ({ id, ...body }) => ({
        url: `/contact-us/${id}/replies`,
        method: "POST",
        body
      }),
      onQueryStarted: showReturnedTicket,
      invalidatesTags: ["SupportTicket"]
    }),
    // { id, message }  Staff only: never shown to the customer.
    addSupportTicketNote: builder.mutation({
      query: ({ id, ...body }) => ({
        url: `/contact-us/${id}/notes`,
        method: "POST",
        body
      }),
      onQueryStarted: showReturnedTicket,
      invalidatesTags: ["SupportTicket"]
    }),
    // The staff of this country who can be given a ticket.
    getSupportTicketAssignees: builder.query({
      query: () => ({ url: "/contact-us/assignees", method: "GET" }),
      keepUnusedDataFor: 300
    })
  })
});

export const {
  useGetSupportTicketsQuery,
  useGetSupportTicketByIdQuery,
  useUpdateSupportTicketMutation,
  useReplyToSupportTicketMutation,
  useAddSupportTicketNoteMutation,
  useGetSupportTicketAssigneesQuery
} = supportTicketApi;
