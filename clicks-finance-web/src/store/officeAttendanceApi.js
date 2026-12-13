import { apiSlice } from "./apiSlice";

// The office check-in button in the top bar. It only exists where HR has
// switched it on for the person's country; everywhere else the server answers
// { enabled: false } and nothing is shown.
export const officeAttendanceApi = apiSlice.injectEndpoints({
  endpoints: (builder) => ({
    getOfficeAttendance: builder.query({
      query: () => "/finance/office-attendance",
    }),
    // action: "in" or "out". Answers with the day as it now stands, which
    // goes straight into what the top bar shows.
    checkOfficeAttendance: builder.mutation({
      query: (action) => ({ url: "/finance/office-attendance", method: "POST", body: { action } }),
      async onQueryStarted(_action, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled;
          dispatch(
            officeAttendanceApi.util.updateQueryData("getOfficeAttendance", undefined, () => data)
          );
        } catch {
          /* quiet on purpose: the button never shows an error */
        }
      },
    }),
  }),
});

export const { useGetOfficeAttendanceQuery, useCheckOfficeAttendanceMutation } = officeAttendanceApi;
