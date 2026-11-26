import { Hono } from "hono";
import * as cartController from "@/controllers/cart";
import * as catalogController from "@/controllers/catalog";
import { actGetVariantCost } from "@/controllers/cost";
import * as customerController from "@/controllers/customer";
import * as fulfillmentController from "@/controllers/fulfillment";
import * as inventoryController from "@/controllers/inventory";
import * as loyalty from "@/controllers/loyalty";
import * as maintenanceController from "@/controllers/maintenance";
import * as merchantController from "@/controllers/merchant";
import { actGetMerchantDetail } from "@/controllers/merchant-detail";
import * as orderController from "@/controllers/order";
import * as pricingController from "@/controllers/pricing";
import * as procurement from "@/controllers/procurement";
import { actCreateProductDraft } from "@/controllers/product-draft";
import { actSetState } from "@/controllers/state";
import * as storefront from "@/controllers/storefront";
import { actListStudioResource } from "@/controllers/studio";
import { actGetMerchantSummary } from "@/controllers/summary";
import { actGetCurrentUser } from "@/controllers/user";
import { actListVariant } from "@/controllers/variant-query";
import { actListWorkbench } from "@/controllers/workbench";
import { requireAuth, requireMachine } from "@/middlewares/auth";

export const commerceRoutes = new Hono();

commerceRoutes.delete(
  "/storefront/cart/item/:id",
  requireAuth('write'),
  storefront.actRemoveItem,
);
commerceRoutes.patch(
  "/storefront/cart/item/:id",
  requireAuth('write'),
  storefront.actUpdateItem,
);
commerceRoutes.post("/storefront/cart/item", requireAuth('write'), storefront.actAddItem);
commerceRoutes.post(
  "/storefront/order/:id/cancel",
  requireAuth('write'),
  storefront.actCancelOrder,
);
commerceRoutes.delete(
  "/customer/address/:id",
  requireAuth("write"),
  customerController.actDeleteAddress,
);
commerceRoutes.put(
  "/customer/address/:id",
  requireAuth("write"),
  customerController.actEditAddress,
);
commerceRoutes.delete(
  "/storefront/address/:id",
  requireAuth('write'),
  storefront.actDeleteAddress,
);
commerceRoutes.patch(
  "/storefront/address/:id",
  requireAuth('write'),
  storefront.actSaveAddress,
);
commerceRoutes.get("/storefront/category/:id", storefront.actCategoryDetail);
commerceRoutes.get("/storefront/order/:id", requireAuth('read'), storefront.actGetOrder);
commerceRoutes.get("/storefront/product/:id", storefront.actProductDetail);
commerceRoutes.get("/storefront/store/:id", storefront.actStoreDetail);
commerceRoutes.post("/cart/quote", requireAuth("write"), cartController.actQuoteCart);
commerceRoutes.get(
  "/customer/address",
  requireAuth("read"),
  customerController.actListAddress,
);
commerceRoutes.post(
  "/customer/address",
  requireAuth("write"),
  customerController.actSaveAddress,
);
commerceRoutes.post(
  "/event/claim",
  requireMachine("commerce:event:read"),
  maintenanceController.actClaimOutbox,
);
commerceRoutes.post(
  "/maintenance/expire",
  requireMachine("commerce:maintenance"),
  maintenanceController.actExpireReservations,
);
commerceRoutes.get("/storefront/address", requireAuth('read'), storefront.actListAddress);
commerceRoutes.post(
  "/storefront/address",
  requireAuth('write'),
  storefront.actSaveAddress,
);
commerceRoutes.get("/storefront/cart", requireAuth('read'), storefront.actGetCart);
commerceRoutes.get("/storefront/catalog", storefront.actCatalog);
commerceRoutes.get("/storefront/category", storefront.actCategory);
commerceRoutes.post("/storefront/checkout", requireAuth('write'), storefront.actCheckout);
commerceRoutes.get("/storefront/order", requireAuth('read'), storefront.actListOrder);
commerceRoutes.get("/storefront/product", storefront.actProduct);
commerceRoutes.post("/storefront/quote", requireAuth('write'), storefront.actQuote);
commerceRoutes.get("/storefront/store", storefront.actStore);
commerceRoutes.get("/user/me", requireAuth("read"), actGetCurrentUser);
commerceRoutes.patch(
  "/merchant/:merchantId/loyalty/reward/:id",
  requireAuth("write"),
  loyalty.actFulfillLoyalty,
);
commerceRoutes.post(
  "/merchant/:merchantId/inventory/adjust",
  requireAuth("write"),
  inventoryController.actAdjustStock,
);
commerceRoutes.get(
  "/merchant/:merchantId/inventory/movement",
  requireAuth("read"),
  inventoryController.actListMovement,
);
commerceRoutes.post(
  "/merchant/:merchantId/inventory/transfer",
  requireAuth("write"),
  procurement.actTransferStock,
);
commerceRoutes.get(
  "/merchant/:merchantId/loyalty/me",
  requireAuth("read"),
  loyalty.actGetMyLoyalty,
);
commerceRoutes.get(
  "/merchant/:merchantId/loyalty/member",
  requireAuth("read"),
  loyalty.actListLoyaltyMembers,
);
commerceRoutes.get(
  "/merchant/:merchantId/loyalty/policy",
  requireAuth("read"),
  loyalty.actGetLoyaltyProgram,
);
commerceRoutes.put(
  "/merchant/:merchantId/loyalty/policy",
  requireAuth("write"),
  loyalty.actSaveLoyaltyProgram,
);
commerceRoutes.post(
  "/merchant/:merchantId/loyalty/redeem",
  requireAuth("write"),
  loyalty.actRedeemLoyalty,
);
commerceRoutes.get(
  "/merchant/:merchantId/loyalty/reward",
  requireAuth("read"),
  loyalty.actListLoyaltyRewards,
);
commerceRoutes.get(
  "/merchant/:merchantId/studio/product",
  requireAuth("read"),
  catalogController.actListStudioProduct,
);
commerceRoutes.put(
  "/merchant/:merchantId/store/:id/identity",
  requireMachine("commerce:identity:link"),
  merchantController.actLinkStoreIdentity,
);
commerceRoutes.get(
  "/payment/:id/return/:returnId/refund-quote",
  requireAuth('write'),
  orderController.actRefundQuote,
);
commerceRoutes.get(
  "/merchant/:merchantId/procurement/:resource/:id",
  requireAuth("read"),
  procurement.actGetProcurement,
);
commerceRoutes.delete(
  "/cart/:id/item/:itemId",
  requireAuth("write"),
  cartController.actRemoveCartItem,
);
commerceRoutes.put(
  "/cart/:id/item/:itemId",
  requireAuth("write"),
  cartController.actUpdateCartItem,
);
commerceRoutes.put(
  "/merchant/:merchantId/category/:id",
  requireAuth("write"),
  catalogController.actEditCategory,
);
commerceRoutes.get(
  "/merchant/:merchantId/procurement/:resource",
  requireAuth("read"),
  procurement.actListProcurement,
);
commerceRoutes.get(
  "/merchant/:merchantId/product/:id",
  requireAuth("read"),
  catalogController.actGetProduct,
);
commerceRoutes.patch(
  "/merchant/:merchantId/product/:id",
  requireAuth("write"),
  catalogController.actEditProduct,
);
commerceRoutes.put(
  "/merchant/:merchantId/promotion/:id",
  requireAuth("write"),
  pricingController.actEditPromotion,
);
commerceRoutes.patch(
  "/merchant/:merchantId/purchase/:id",
  requireAuth("write"),
  procurement.actTransitionPurchase,
);
commerceRoutes.put(
  "/merchant/:merchantId/store/:id",
  requireAuth("write"),
  merchantController.actEditStore,
);
commerceRoutes.put(
  "/merchant/:merchantId/supplier/:id",
  requireAuth("write"),
  procurement.actEditSupplier,
);
commerceRoutes.put(
  "/merchant/:merchantId/tax/:id",
  requireAuth("write"),
  pricingController.actEditTax,
);
commerceRoutes.patch(
  "/merchant/:merchantId/variant/:id",
  requireAuth("write"),
  catalogController.actEditVariant,
);
commerceRoutes.get(
  "/merchant/:merchantId/workbench/:resource",
  requireAuth("read"),
  actListWorkbench,
);
commerceRoutes.post("/cart/:id/item", requireAuth("write"), cartController.actSetCartItem);
commerceRoutes.post(
  "/event/:id/ack",
  requireMachine("commerce:event:read"),
  maintenanceController.actAcknowledgeOutbox,
);
commerceRoutes.get(
  "/merchant/:merchantId/attribute",
  requireAuth("read"),
  catalogController.actListAttribute,
);
commerceRoutes.post(
  "/merchant/:merchantId/attribute",
  requireAuth("write"),
  catalogController.actCreateAttribute,
);
commerceRoutes.post(
  "/merchant/:merchantId/cart",
  requireAuth("write"),
  cartController.actCreateCart,
);
commerceRoutes.get(
  "/merchant/:merchantId/category",
  requireAuth("read"),
  catalogController.actListCategory,
);
commerceRoutes.post(
  "/merchant/:merchantId/category",
  requireAuth("write"),
  catalogController.actCreateCategory,
);
commerceRoutes.get("/merchant/:merchantId/cost", requireAuth("read"), actGetVariantCost);
commerceRoutes.put(
  "/merchant/:merchantId/identity",
  requireMachine("commerce:identity:link"),
  merchantController.actLinkMerchantIdentity,
);
commerceRoutes.get(
  "/merchant/:merchantId/inventory",
  requireAuth("read"),
  inventoryController.actListInventory,
);
commerceRoutes.get(
  "/merchant/:merchantId/order",
  requireAuth("read"),
  orderController.actListMerchantOrder,
);
commerceRoutes.get(
  "/merchant/:merchantId/product",
  requireAuth("read"),
  catalogController.actListProduct,
);
commerceRoutes.post(
  "/merchant/:merchantId/product",
  requireAuth("write"),
  catalogController.actCreateProduct,
);
commerceRoutes.post(
  "/merchant/:merchantId/product-draft",
  requireAuth('write'),
  actCreateProductDraft,
);
commerceRoutes.get(
  "/merchant/:merchantId/promotion",
  requireAuth("read"),
  pricingController.actListPromotion,
);
commerceRoutes.post(
  "/merchant/:merchantId/promotion",
  requireAuth("write"),
  pricingController.actCreatePromotion,
);
commerceRoutes.post(
  "/merchant/:merchantId/purchase",
  requireAuth("write"),
  procurement.actCreatePurchase,
);
commerceRoutes.get(
  "/merchant/:merchantId/store",
  requireAuth("read"),
  merchantController.actListStore,
);
commerceRoutes.post(
  "/merchant/:merchantId/store",
  requireAuth("write"),
  merchantController.actCreateStore,
);
commerceRoutes.get(
  "/merchant/:merchantId/summary",
  requireAuth("read"),
  actGetMerchantSummary,
);
commerceRoutes.post(
  "/merchant/:merchantId/supplier",
  requireAuth("write"),
  procurement.actCreateSupplier,
);
commerceRoutes.get(
  "/merchant/:merchantId/tax",
  requireAuth("read"),
  pricingController.actListTax,
);
commerceRoutes.post(
  "/merchant/:merchantId/tax",
  requireAuth("write"),
  pricingController.actCreateTax,
);
commerceRoutes.get("/merchant/:merchantId/variant", requireAuth("read"), actListVariant);
commerceRoutes.post(
  "/merchant/:merchantId/variant",
  requireAuth("write"),
  catalogController.actCreateVariant,
);
commerceRoutes.get(
  "/merchant/:merchantId/warehouse",
  requireAuth("read"),
  inventoryController.actListWarehouse,
);
commerceRoutes.post(
  "/merchant/:merchantId/warehouse",
  requireAuth("write"),
  inventoryController.actCreateWarehouse,
);
commerceRoutes.post(
  "/order/:id/cancel",
  requireAuth("write"),
  orderController.actCancelOrder,
);
commerceRoutes.post(
  "/order/:id/fulfillment",
  requireAuth("write"),
  fulfillmentController.actCreateFulfillment,
);
commerceRoutes.post(
  "/order/:id/payment",
  requireMachine("commerce:payment:sync"),
  orderController.actConfirmPayment,
);
commerceRoutes.post(
  "/order/:id/payment-failed",
  requireMachine('commerce:payment:sync'),
  orderController.actFailPayment,
);
commerceRoutes.get(
  "/order/:id/payment-quote",
  requireAuth('write'),
  orderController.actPaymentQuote,
);
commerceRoutes.post(
  "/order/:id/payment-refund",
  requireMachine('commerce:payment:sync'),
  orderController.actSettlePaymentRefund,
);
commerceRoutes.post(
  "/order/:id/refund",
  requireMachine("commerce:payment:sync"),
  orderController.actConfirmOrderRefund,
);
commerceRoutes.post(
  "/order/:id/return",
  requireAuth("write"),
  orderController.actCreateReturn,
);
commerceRoutes.post(
  "/return/:id/refund",
  requireMachine("commerce:payment:sync"),
  orderController.actConfirmRefund,
);
commerceRoutes.get(
  "/merchant/:merchantId/:resource/:id/detail",
  requireAuth("read"),
  actGetMerchantDetail,
);
commerceRoutes.patch(
  "/merchant/:merchantId/:resource/:id/state",
  requireAuth("write"),
  actSetState,
);
commerceRoutes.get("/cart/:id", requireAuth("read"), cartController.actGetCart);
commerceRoutes.patch(
  "/fulfillment/:id",
  requireAuth("write"),
  fulfillmentController.actUpdateTracking,
);
commerceRoutes.put(
  "/merchant/:merchantId",
  requireAuth("write"),
  merchantController.actEditMerchant,
);
commerceRoutes.get("/order/:id", requireAuth("read"), orderController.actGetOrder);
commerceRoutes.patch("/return/:id", requireAuth("write"), orderController.actDecideReturn);
commerceRoutes.get("/studio/:resource", requireAuth('read'), actListStudioResource);
commerceRoutes.post("/checkout", requireAuth("write"), orderController.actCheckout);
commerceRoutes.get("/customer", requireAuth("read"), customerController.actGetCustomer);
commerceRoutes.put(
  "/customer",
  requireAuth("write"),
  customerController.actUpdateCustomer,
);
commerceRoutes.get("/merchant", requireAuth("read"), merchantController.actListMerchant);
commerceRoutes.post(
  "/merchant",
  requireAuth("write"),
  merchantController.actCreateMerchant,
);
commerceRoutes.get("/order", requireAuth("read"), orderController.actListOrder);
