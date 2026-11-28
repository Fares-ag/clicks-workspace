import { apiSlice } from "./apiSlice";

const VEHICLE_AND_TECHNICIAN_TAGS = ["Vehicle", "Technician", "TechnicianStats", "LiveMapTechnician"];

export const vehicleApi = apiSlice.injectEndpoints({
  endpoints: (builder) => ({
    getVehicles: builder.query({
      query: ({ page = 1, limit = 10, search = "", status } = {}) => {
        let url = `/vehicles?page=${page}&limit=${limit}&search=${encodeURIComponent(search)}`;
        if (status) {
          url += `&status=${encodeURIComponent(status)}`;
        }
        return {
          url,
          method: "GET"
        };
      },
      providesTags: ["Vehicle"]
    }),
    // A vehicle's technician is kept on both records, so a vehicle write can
    // change what the Technicians list, a technician's page and the Live Map show.
    createVehicle: builder.mutation({
      query: (body) => ({
        url: "/vehicles",
        method: "POST",
        body,
        formData: true
      }),
      invalidatesTags: VEHICLE_AND_TECHNICIAN_TAGS
    }),
    updateVehicle: builder.mutation({
      query: ({ id, body }) => ({
        url: `/vehicles/${id}`,
        method: "PUT",
        body,
        formData: true
      }),
      invalidatesTags: VEHICLE_AND_TECHNICIAN_TAGS
    }),
    deleteVehicle: builder.mutation({
      query: (id) => ({
        url: `/vehicles/${id}`,
        method: "DELETE"
      }),
      invalidatesTags: VEHICLE_AND_TECHNICIAN_TAGS
    }),
    getVehicleById: builder.query({
      query: (id) => ({
        url: `/vehicles/${id}`,
        method: "GET"
      }),
      providesTags: ["Vehicle"]
    }),
    // Not "uploadDocuments": the technician slice has an endpoint of that name,
    // and with two the first one loaded won, so a technician's documents could
    // be posted to the vehicles address.
    uploadVehicleDocuments: builder.mutation({
      query: ({ id, formData }) => ({
        url: `/vehicles/${id}/upload-documents`,
        method: "POST",
        body: formData,
        formData: true
      }),
      invalidatesTags: ["Vehicle"]
    }),
    toggleVehicleStatus: builder.mutation({
      // Always states the wanted value: a bare flip undid itself on a double click.
      query: ({ id, isActive }) => ({
        url: `/vehicles/${id}/toggle-active`,
        method: "PATCH",
        body: { isActive }
      }),
      invalidatesTags: ["Vehicle"]
    }),
    unassignTechnician: builder.mutation({
      query: (id) => ({
        url: `/vehicles/${id}/unassign-technician`,
        method: "PATCH"
      }),
      invalidatesTags: VEHICLE_AND_TECHNICIAN_TAGS
    })
  })
});

export const {
  useGetVehiclesQuery,
  useCreateVehicleMutation,
  useUpdateVehicleMutation,
  useDeleteVehicleMutation,
  useGetVehicleByIdQuery,
  useUploadVehicleDocumentsMutation,
  useToggleVehicleStatusMutation,
  useUnassignTechnicianMutation
} = vehicleApi;
