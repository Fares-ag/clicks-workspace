import { apiSlice } from "./apiSlice";
import { toDisplayPhotos } from "../utils/technicianPhotos";

export const technicianApi = apiSlice.injectEndpoints({
  endpoints: (builder) => ({
    getAssignmentRoster: builder.query({
      query: () => ({
        url: "/technicians/assignment-roster",
        method: "GET",
      }),
      providesTags: ["Technician"],
    }),
    getTechnicians: builder.query({
      query: ({ page = 1, limit = 10, search = "", currentStatus, applicationStatus } = {}) => {
        let url = `/technicians?page=${page}&limit=${limit}&search=${encodeURIComponent(search)}`;
        if (currentStatus) {
          url += `&currentStatus=${encodeURIComponent(currentStatus)}`;
        }
        if (applicationStatus) {
          url += `&applicationStatus=${encodeURIComponent(applicationStatus)}`;
        }
        return {
          url,
          method: "GET"
        };
      },
      providesTags: ["Technician"],
      keepUnusedDataFor: 180,
    }),
    getOnlineTechnicians: builder.query({
      query: () => ({
        url: "/technicians?currentStatus=Online&applicationStatus=Approved&limit=100",
        method: "GET"
      }),
      providesTags: ["Technician"]
    }),
    createTechnician: builder.mutation({
      query: (formData) => ({
        url: "/technicians",
        method: "POST",
        body: formData
      }),
      invalidatesTags: ["Technician", "TechnicianPhotos"]
    }),
    updateTechnician: builder.mutation({
      query: ({ id, formData, ...updateData }) => {
        // If formData is provided, use it (for file uploads)
        if (formData && formData instanceof FormData) {
          return {
            url: `/technicians/${id}`,
            method: "PUT",
            body: formData
          };
        }
        // Otherwise, send as JSON (for simple updates like applicationStatus)
        return {
          url: `/technicians/${id}`,
          method: "PUT",
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(updateData)
        };
      },
      invalidatesTags: ["Technician", "TechnicianFiles", "TechnicianPhotos"]
    }),
    deleteTechnician: builder.mutation({
      query: (id) => ({
        url: `/technicians/${id}`,
        method: "DELETE"
      }),
      invalidatesTags: ["Technician"]
    }),
    // The record without its pictures and scans (megabytes), so the page
    // opens at once. getTechnicianFiles brings those after.
    getTechnicianById: builder.query({
      query: (id) => ({
        url: `/technicians/${id}?files=0`,
        method: "GET"
      }),
      providesTags: ["Technician"]
    }),
    // Photo, home picture and (for an admin) the four scans of one technician.
    // Asked again only after a change to the files, not after every edit.
    getTechnicianFiles: builder.query({
      query: (id) => ({
        url: `/technicians/${id}/files`,
        method: "GET"
      }),
      transformResponse: (response) => response?.files || {},
      providesTags: ["TechnicianFiles"],
      keepUnusedDataFor: 60,
    }),
    // Every technician photo, by technician id. Lists and job pages carry no
    // photo; they show the one from here (see components/TechnicianAvatar).
    // The browser keeps the answer and the server replies "not changed" in a
    // few bytes, so asking again is cheap.
    getTechnicianAvatars: builder.query({
      query: () => ({
        url: "/technicians/avatars",
        method: "GET"
      }),
      transformResponse: (response) => toDisplayPhotos(response?.avatars),
      providesTags: ["TechnicianPhotos"],
      keepUnusedDataFor: 3600,
    }),
    uploadDocuments: builder.mutation({
      query: ({ id, formData }) => ({
        url: `/technicians/${id}/upload-documents`,
        method: "POST",
        body: formData,
        formData: true
      }),
      invalidatesTags: ["Technician", "TechnicianFiles", "TechnicianPhotos"]
    }),
    getTechnicianPerformance: builder.query({
      query: (id) => ({
        url: `/technicians/${id}/performance`,
        method: "GET"
      }),
      providesTags: ["TechnicianPerformance"]
    }),
    getTechnicianStats: builder.query({
      query: (id) => ({
        url: `/technicians/${id}/stats`,
        method: "GET"
      }),
      providesTags: ["TechnicianStats"]
    }),
    getRecentJobs: builder.query({
      query: ({ id, limit = 10 }) => ({
        url: `/technicians/${id}/recent-jobs?limit=${limit}`,
        method: "GET"
      }),
      providesTags: ["TechnicianJobs"]
    }),
    getSettlements: builder.query({
      query: ({ id, limit = 10 }) => ({
        url: `/technicians/${id}/settlements?limit=${limit}`,
        method: "GET"
      }),
      providesTags: ["TechnicianSettlements"]
    }),
    settleBalance: builder.mutation({
      query: ({ id, amount, notes }) => ({
        url: `/technicians/${id}/settle-balance`,
        method: "POST",
        body: { amount, notes }
      }),
      invalidatesTags: ["TechnicianStats", "TechnicianSettlements", "Technician"]
    }),
    assignVehicle: builder.mutation({
      // reassign: true moves a vehicle another technician holds, in one step,
      // after the "already assigned to ..." confirmation.
      query: ({ id, vehicleId, reassign = false }) => ({
        url: `/technicians/${id}/assign-vehicle`,
        method: "PATCH",
        body: { vehicleId, ...(reassign ? { reassign: true } : {}) }
      }),
      // Both records change: the vehicle list and the technician's page too.
      invalidatesTags: ["Technician", "Vehicle", "TechnicianStats", "LiveMapTechnician"]
    }),
    getLiveMapTechnicians: builder.query({
      query: () => ({
        url: "/technicians/live-map",
        method: "GET"
      }),
      providesTags: ["LiveMapTechnician"],
      keepUnusedDataFor: 30,
    }),
    toggleTechnicianActive: builder.mutation({
      // Always states the wanted value. The endpoint used to be a bare flip,
      // which a second click (or a retry) silently undid.
      query: ({ id, isActive, force = false }) => ({
        url: `/technicians/${id}/toggle-active`,
        method: "PATCH",
        body: { isActive, force }
      }),
      invalidatesTags: ["Technician", "LiveMapTechnician"]
    })
  })
});

export const {
  useGetAssignmentRosterQuery,
  useGetTechniciansQuery,
  useGetOnlineTechniciansQuery,
  useCreateTechnicianMutation,
  useUpdateTechnicianMutation,
  useDeleteTechnicianMutation,
  useGetTechnicianByIdQuery,
  useGetTechnicianFilesQuery,
  useGetTechnicianAvatarsQuery,
  useUploadDocumentsMutation,
  useGetTechnicianPerformanceQuery,
  useGetTechnicianStatsQuery,
  useGetRecentJobsQuery,
  useGetSettlementsQuery,
  useSettleBalanceMutation,
  useAssignVehicleMutation,
  useGetLiveMapTechniciansQuery,
  useToggleTechnicianActiveMutation,
} = technicianApi;