import { apiSlice } from "./apiSlice";

// Job submissions: the papers technicians send for their completed jobs, van
// receipts, batteries in the vans, skipped job card numbers, and salary
// advances asked for in the app. One tag for all of it: an answer on one page
// moves the numbers on the others.
const withTags = apiSlice.enhanceEndpoints({
  addTagTypes: ["Papers", "SalaryAdvances", "Settlements", "MoneyRequests"],
});
const post = (url, body = {}) => ({ url: `/finance${url}`, method: "POST", body });
// What a counted receipt changes besides the papers: the settlement, the job's costs.
const MONEY = ["Papers", "Settlements", "Jobs", "Job", "Dashboard"];

export const papersApi = withTags.injectEndpoints({
  endpoints: (builder) => ({
    getPapersSettings: builder.query({
      query: () => "/finance/papers/settings",
      providesTags: ["Papers"],
    }),
    savePapersSettings: builder.mutation({
      query: (body) => ({ url: "/finance/papers/settings", method: "PUT", body }),
      invalidatesTags: ["Papers", "SalaryAdvances"],
    }),
    getPapersCounts: builder.query({
      query: () => "/finance/papers/counts",
      providesTags: ["Papers", "SalaryAdvances"],
    }),
    listPaperJobs: builder.query({
      query: ({ tab, technicianId, search, page = 1 }) => ({
        url: "/finance/papers/jobs",
        params: {
          tab,
          page,
          ...(technicianId ? { technician_id: technicianId } : {}),
          ...(search ? { search } : {}),
        },
      }),
      providesTags: ["Papers"],
    }),
    getPaperJob: builder.query({
      query: (id) => `/finance/papers/jobs/${id}`,
      providesTags: ["Papers"],
    }),
    // how: accept (checked), office (handed in), without (a paper is lost)
    acceptPapers: builder.mutation({
      query: ({ id, how = "accept", ...body }) => post(`/papers/jobs/${id}/${how}`, body),
      invalidatesTags: MONEY,
    }),
    sendPapersBack: builder.mutation({
      query: ({ id, ...body }) => post(`/papers/jobs/${id}/send-back`, body),
      invalidatesTags: ["Papers"],
    }),
    reopenPapers: builder.mutation({
      query: (id) => post(`/papers/jobs/${id}/reopen`),
      invalidatesTags: ["Papers"],
    }),
    setOriginals: builder.mutation({
      query: ({ id, received }) => post(`/papers/jobs/${id}/originals`, { received }),
      invalidatesTags: ["Papers"],
    }),
    remindTechnician: builder.mutation({
      query: (id) => post(`/papers/jobs/${id}/remind`),
      invalidatesTags: ["Papers"],
    }),
    remindAll: builder.mutation({
      query: () => post("/papers/remind-all"),
      invalidatesTags: ["Papers"],
    }),
    addOfficeScan: builder.mutation({
      query: ({ id, kind, file }) => {
        const body = new FormData();
        body.append("kind", kind);
        body.append("photo", file, "scan.jpg");
        return { url: `/finance/papers/jobs/${id}/photo`, method: "POST", body };
      },
    }),
    listVanReceipts: builder.query({
      query: ({ page = 1 } = {}) => ({ url: "/finance/papers/van-receipts", params: { page } }),
      providesTags: ["Papers"],
    }),
    getVanReceipt: builder.query({
      query: (id) => `/finance/papers/van-receipts/${id}`,
      providesTags: ["Papers"],
    }),
    countVanReceipt: builder.mutation({
      query: ({ id, ...body }) => post(`/papers/van-receipts/${id}/count`, body),
      invalidatesTags: MONEY,
    }),
    sendVanReceiptBack: builder.mutation({
      query: ({ id, ...body }) => post(`/papers/van-receipts/${id}/send-back`, body),
      invalidatesTags: ["Papers"],
    }),
    listVanBatteries: builder.query({
      query: () => "/finance/papers/van-batteries",
      providesTags: ["Papers"],
    }),
    addVanBatteries: builder.mutation({
      query: (body) => post("/papers/van-batteries", body),
      invalidatesTags: ["Papers"],
    }),
    countVanBatteries: builder.mutation({
      query: (body) => post("/papers/van-batteries/count", body),
      invalidatesTags: ["Papers"],
    }),
    answerMissingBattery: builder.mutation({
      query: ({ id, ...body }) => post(`/papers/van-batteries/missing/${id}`, body),
      invalidatesTags: ["Papers", "MoneyRequests"],
    }),
    listSkippedCards: builder.query({
      query: () => "/finance/papers/skipped",
      providesTags: ["Papers"],
    }),
    askSkippedCard: builder.mutation({
      query: ({ number, technicianId }) => post(`/papers/skipped/${number}/ask`, { technician_id: technicianId }),
      invalidatesTags: ["Papers"],
    }),
    closeSkippedCard: builder.mutation({
      query: ({ number, technicianId, answer, note }) =>
        post(`/papers/skipped/${number}/close`, { technician_id: technicianId, answer, note }),
      invalidatesTags: ["Papers"],
    }),
    getSettlementPapers: builder.query({
      query: (id) => `/finance/papers/settlements/${id}`,
      providesTags: ["Papers"],
    }),
    listSalaryAdvances: builder.query({
      query: ({ page = 1 } = {}) => ({ url: "/finance/salary-advances", params: { page } }),
      providesTags: ["SalaryAdvances"],
    }),
    getSalaryAdvance: builder.query({
      query: ({ id, amount }) => ({ url: `/finance/salary-advances/${id}`, params: amount ? { amount } : {} }),
      providesTags: ["SalaryAdvances"],
    }),
    getSalaryAdvanceForm: builder.query({
      query: (id) => `/finance/salary-advances/${id}/form`,
      providesTags: ["SalaryAdvances"],
    }),
    decideSalaryAdvance: builder.mutation({
      query: ({ id, ...body }) => post(`/salary-advances/${id}/decision`, body),
      invalidatesTags: ["SalaryAdvances"],
    }),
    paySalaryAdvance: builder.mutation({
      query: ({ id, ...body }) => post(`/salary-advances/${id}/paid`, body),
      invalidatesTags: ["SalaryAdvances"],
    }),
  }),
});

export const {
  useGetPapersSettingsQuery,
  useSavePapersSettingsMutation,
  useGetPapersCountsQuery,
  useListPaperJobsQuery,
  useGetPaperJobQuery,
  useAcceptPapersMutation,
  useSendPapersBackMutation,
  useReopenPapersMutation,
  useSetOriginalsMutation,
  useRemindTechnicianMutation,
  useRemindAllMutation,
  useAddOfficeScanMutation,
  useListVanReceiptsQuery,
  useGetVanReceiptQuery,
  useCountVanReceiptMutation,
  useSendVanReceiptBackMutation,
  useListVanBatteriesQuery,
  useAddVanBatteriesMutation,
  useCountVanBatteriesMutation,
  useAnswerMissingBatteryMutation,
  useListSkippedCardsQuery,
  useAskSkippedCardMutation,
  useCloseSkippedCardMutation,
  useGetSettlementPapersQuery,
  useListSalaryAdvancesQuery,
  useGetSalaryAdvanceQuery,
  useGetSalaryAdvanceFormQuery,
  useDecideSalaryAdvanceMutation,
  usePaySalaryAdvanceMutation,
} = papersApi;
