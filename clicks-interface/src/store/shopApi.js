import { apiSlice } from "./apiSlice";

/** Sanad Parts, the parts shop, run from the admin portal (19 Dec 2026). */
export const shopApi = apiSlice.injectEndpoints({
  endpoints: (builder) => ({
    getShopOverview: builder.query({
      query: () => ({ url: "/shop/overview", method: "GET" }),
      providesTags: ["Shop"],
    }),
    getShopAttention: builder.query({
      query: () => ({ url: "/shop/attention", method: "GET" }),
      providesTags: ["Shop"],
    }),
    getShopSettings: builder.query({
      query: () => ({ url: "/shop/settings", method: "GET" }),
      providesTags: ["ShopSettings"],
    }),
    updateShopSettings: builder.mutation({
      query: (body) => ({ url: "/shop/settings", method: "PUT", body }),
      invalidatesTags: ["ShopSettings", "Shop"],
    }),
    previewShopMargin: builder.mutation({
      query: (body) => ({ url: "/shop/settings/preview", method: "POST", body }),
    }),

    getShopSellers: builder.query({
      query: ({ q = "", status = "" } = {}) => {
        const params = new URLSearchParams();
        if (q) params.set("q", q);
        if (status) params.set("status", status);
        return { url: `/shop/sellers?${params.toString()}`, method: "GET" };
      },
      providesTags: ["ShopSeller"],
    }),
    getShopSeller: builder.query({
      query: (id) => ({ url: `/shop/sellers/${id}`, method: "GET" }),
      providesTags: (r, e, id) => [{ type: "ShopSeller", id }, "ShopSeller"],
    }),
    createShopSeller: builder.mutation({
      query: (body) => ({ url: "/shop/sellers", method: "POST", body }),
      invalidatesTags: ["ShopSeller", "Shop"],
    }),
    updateShopSeller: builder.mutation({
      query: ({ id, ...body }) => ({ url: `/shop/sellers/${id}`, method: "PATCH", body }),
      invalidatesTags: ["ShopSeller", "Shop", "ShopProduct"],
    }),
    createShopSellerUser: builder.mutation({
      query: ({ sellerId, ...body }) => ({ url: `/shop/sellers/${sellerId}/users`, method: "POST", body }),
      invalidatesTags: ["ShopSeller"],
    }),
    updateShopSellerUser: builder.mutation({
      query: ({ sellerId, userId, ...body }) => ({ url: `/shop/sellers/${sellerId}/users/${userId}`, method: "PATCH", body }),
      invalidatesTags: ["ShopSeller"],
    }),
    resetShopSellerUserPassword: builder.mutation({
      query: ({ sellerId, userId, password }) => ({ url: `/shop/sellers/${sellerId}/users/${userId}/reset-password`, method: "POST", body: { password } }),
    }),

    getShopProducts: builder.query({
      query: ({ seller = "", status = "", category = "", q = "" } = {}) => {
        const params = new URLSearchParams();
        if (seller) params.set("seller", seller);
        if (status) params.set("status", status);
        if (category) params.set("category", category);
        if (q) params.set("q", q);
        return { url: `/shop/products?${params.toString()}`, method: "GET" };
      },
      providesTags: ["ShopProduct"],
    }),
    getShopProduct: builder.query({
      query: (id) => ({ url: `/shop/products/${id}`, method: "GET" }),
      providesTags: (r, e, id) => [{ type: "ShopProduct", id }],
    }),
    createShopProduct: builder.mutation({
      query: (body) => ({ url: "/shop/products", method: "POST", body }),
      invalidatesTags: ["ShopProduct", "ShopSeller", "Shop"],
    }),
    updateShopProduct: builder.mutation({
      query: ({ id, ...body }) => ({ url: `/shop/products/${id}`, method: "PATCH", body }),
      invalidatesTags: ["ShopProduct", "ShopSeller"],
    }),
    setShopProductStatus: builder.mutation({
      query: ({ id, action, reason }) => ({ url: `/shop/products/${id}/status`, method: "POST", body: { action, reason } }),
      invalidatesTags: ["ShopProduct", "ShopSeller", "Shop"],
    }),
    checkShopSheet: builder.mutation({
      query: (sheet) => ({ url: "/shop/products/check-sheet", method: "POST", body: { sheet } }),
    }),

    getShopCars: builder.query({
      query: () => ({ url: "/shop/cars", method: "GET" }),
      providesTags: ["ShopCars"],
    }),
    updateShopModelYears: builder.mutation({
      query: ({ modelId, yearFrom, yearTo }) => ({ url: `/shop/cars/models/${modelId}/years`, method: "PATCH", body: { yearFrom, yearTo } }),
      invalidatesTags: ["ShopCars"],
    }),
    importShopCars: builder.mutation({
      query: (sheet) => ({ url: "/shop/cars/import", method: "POST", body: { sheet } }),
      invalidatesTags: ["ShopCars"],
    }),

    getShopOrders: builder.query({
      query: ({ status = "", open = false, seller = "", mode = "", attention = false, q = "" } = {}) => {
        const params = new URLSearchParams();
        if (status) params.set("status", status);
        if (open) params.set("open", "true");
        if (seller) params.set("seller", seller);
        if (mode) params.set("mode", mode);
        if (attention) params.set("attention", "true");
        if (q) params.set("q", q);
        return { url: `/shop/orders?${params.toString()}`, method: "GET" };
      },
      providesTags: ["ShopOrder"],
    }),
    getShopOrder: builder.query({
      query: (id) => ({ url: `/shop/orders/${id}`, method: "GET" }),
      providesTags: (r, e, id) => [{ type: "ShopOrder", id }, "ShopOrder"],
    }),
    createShopOrder: builder.mutation({
      query: (body) => ({ url: "/shop/orders", method: "POST", body }),
      invalidatesTags: ["ShopOrder", "ShopProduct", "Shop", "ShopSeller"],
    }),
    actOnShopOrder: builder.mutation({
      query: ({ id, ...body }) => ({ url: `/shop/orders/${id}/actions`, method: "POST", body }),
      invalidatesTags: ["ShopOrder", "ShopProduct", "Shop", "ShopSeller"],
    }),
  }),
});

export const {
  useGetShopOverviewQuery,
  useGetShopAttentionQuery,
  useGetShopSettingsQuery,
  useUpdateShopSettingsMutation,
  usePreviewShopMarginMutation,
  useGetShopSellersQuery,
  useGetShopSellerQuery,
  useCreateShopSellerMutation,
  useUpdateShopSellerMutation,
  useCreateShopSellerUserMutation,
  useUpdateShopSellerUserMutation,
  useResetShopSellerUserPasswordMutation,
  useGetShopProductsQuery,
  useGetShopProductQuery,
  useCreateShopProductMutation,
  useUpdateShopProductMutation,
  useSetShopProductStatusMutation,
  useCheckShopSheetMutation,
  useGetShopCarsQuery,
  useUpdateShopModelYearsMutation,
  useImportShopCarsMutation,
  useGetShopOrdersQuery,
  useGetShopOrderQuery,
  useCreateShopOrderMutation,
  useActOnShopOrderMutation,
} = shopApi;
