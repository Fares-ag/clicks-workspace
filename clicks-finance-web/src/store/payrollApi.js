import { apiSlice } from "./apiSlice";

// The monthly payroll HR sends for approval. Finance never edits it: a
// finance admin approves the month (which locks it) or sends it back with a
// note, then downloads the bank file and marks the month paid. The server
// refuses every one of these to a finance operator (403).
const withTags = apiSlice.enhanceEndpoints({ addTagTypes: ["Payroll"] });

const payrollListTag = { type: "Payroll", id: "LIST" };

// Approve and Mark as paid answer with the month as it now stands. It goes
// straight into the open page, so the page does not ask for it again.
const showAnswer = async (id, { dispatch, queryFulfilled }) => {
  try {
    const { data } = await queryFulfilled;
    dispatch(payrollApi.util.updateQueryData("getPayrollRun", id, () => data));
  } catch {
    /* the page shows the error from the call itself */
  }
};

export const payrollApi = withTags.injectEndpoints({
  endpoints: (builder) => ({
    // Months HR has sent or finance has approved, newest first.
    listPayrollRuns: builder.query({
      query: () => "/finance/payroll",
      providesTags: [payrollListTag],
    }),
    getPayrollRun: builder.query({
      query: (id) => `/finance/payroll/${id}`,
    }),
    approvePayrollRun: builder.mutation({
      query: (id) => ({ url: `/finance/payroll/${id}/approve`, method: "POST" }),
      invalidatesTags: [payrollListTag],
      onQueryStarted: showAnswer,
    }),
    // Back to HR with a note. After it the month is no longer finance's to see.
    returnPayrollRun: builder.mutation({
      query: ({ id, note }) => ({
        url: `/finance/payroll/${id}/return`,
        method: "POST",
        body: { note },
      }),
      invalidatesTags: [payrollListTag],
    }),
    markPayrollRunPaid: builder.mutation({
      query: (id) => ({ url: `/finance/payroll/${id}/paid`, method: "POST" }),
      invalidatesTags: [payrollListTag],
      onQueryStarted: showAnswer,
    }),
  }),
});

export const {
  useListPayrollRunsQuery,
  useGetPayrollRunQuery,
  useApprovePayrollRunMutation,
  useReturnPayrollRunMutation,
  useMarkPayrollRunPaidMutation,
} = payrollApi;
