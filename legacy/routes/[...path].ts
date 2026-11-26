import { H3, defineHandler } from "nitro/h3";
import errorHandler from "@/app/error";
import { getCurrentUser } from "@/controllers/user";
import { setState } from "@/controllers/state";
import { requireAuth, requireMachine } from "@/middlewares/auth";
import * as merchantController from "@/controllers/merchant";
import * as customerController from "@/controllers/customer";
import * as catalogController from "@/controllers/catalog";
import * as inventoryController from "@/controllers/inventory";
import * as pricingController from "@/controllers/pricing";
import * as cartController from "@/controllers/cart";
import * as orderController from "@/controllers/order";
import * as fulfillmentController from "@/controllers/fulfillment";
import * as maintenanceController from "@/controllers/maintenance";
import * as storefront from "@/controllers/storefront";
import {createProductDraft} from '@/controllers/product-draft';
import {listStudioResource} from '@/controllers/studio';
import {listVariant} from "@/controllers/variant-query";
import {getMerchantDetail} from "@/controllers/merchant-detail";
import {listWorkbench} from "@/controllers/workbench";
import {getMerchantSummary} from "@/controllers/summary";
import * as procurement from "@/controllers/procurement";
import * as loyalty from "@/controllers/loyalty";
import {getVariantCost} from "@/controllers/cost";
import * as storeMembership from "@/controllers/store-membership";
import * as organization from "@/controllers/organization";
export function createCommerceRouter() {
  const paymentRefund = defineHandler({
    middleware: [requireMachine("commerce:payment:sync")],
    handler: orderController.confirmOrderRefund,
  });
  const app = new H3({ onError: errorHandler, silent: true });
  app.post("/commerce/organization/create",defineHandler({middleware:[requireAuth("write")],handler:organization.createOrganization}));
  app.get("/commerce/organization/list",defineHandler({middleware:[requireAuth("read")],handler:organization.listOrganizations}));
  app.get("/commerce/organization/get-organization",defineHandler({middleware:[requireAuth("read")],handler:organization.getOrganization}));
  app.get("/commerce/organization/get-full-organization",defineHandler({middleware:[requireAuth("read")],handler:organization.getFullOrganization}));
  app.post("/commerce/organization/update",defineHandler({middleware:[requireAuth("write")],handler:organization.updateOrganization}));
  app.get("/commerce/organization/list-members",defineHandler({middleware:[requireAuth("read")],handler:organization.listMembers}));
  app.get("/commerce/organization/get-active-member",defineHandler({middleware:[requireAuth("read")],handler:organization.getActiveMember}));
  app.post("/commerce/organization/set-active",defineHandler({middleware:[requireAuth("write")],handler:organization.setActiveOrganization}));
  app.get("/commerce/organization/active-context",defineHandler({middleware:[requireAuth("read")],handler:organization.getActiveContext}));
  app.post("/commerce/organization/set-active-team",defineHandler({middleware:[requireAuth("write")],handler:organization.setActiveTeam}));
  app.post("/commerce/organization/create-team",defineHandler({middleware:[requireAuth("write")],handler:organization.createTeam}));
  app.post("/commerce/organization/update-team",defineHandler({middleware:[requireAuth("write")],handler:organization.updateTeam}));
  app.get("/commerce/organization/list-teams",defineHandler({middleware:[requireAuth("read")],handler:organization.listTeams}));
  app.post("/commerce/organization/update-team-member-role",defineHandler({middleware:[requireAuth("write")],handler:organization.setTeamMember}));
  app.post("/commerce/organization/add-team-member",defineHandler({middleware:[requireAuth("write")],handler:organization.addTeamMember}));
  app.post("/commerce/organization/remove-team-member",defineHandler({middleware:[requireAuth("write")],handler:organization.removeTeamMember}));
  app.get("/commerce/organization/list-team-members",defineHandler({middleware:[requireAuth("read")],handler:organization.listTeamMembers}));
  app.get("/commerce/organization/list-team-invitations",defineHandler({middleware:[requireAuth("read")],handler:organization.listTeamInvitations}));
  app.post("/commerce/organization/update-member-role",defineHandler({middleware:[requireAuth("write")],handler:organization.updateMemberRole}));
  app.post("/commerce/organization/remove-member",defineHandler({middleware:[requireAuth("write")],handler:organization.removeMember}));
  app.post("/commerce/organization/leave",defineHandler({middleware:[requireAuth("write")],handler:organization.leaveOrganization}));
  app.post("/commerce/organization/transfer-ownership",defineHandler({middleware:[requireAuth("write")],handler:organization.transferOwnership}));
  app.post("/commerce/organization/invite-member",defineHandler({middleware:[requireAuth("write")],handler:organization.createInvitation}));
  app.post("/commerce/organization/accept-invitation",defineHandler({middleware:[requireAuth("write")],handler:organization.acceptInvitation}));
  app.post("/commerce/organization/reject-invitation",defineHandler({middleware:[requireAuth("write")],handler:organization.rejectInvitation}));
  app.post("/commerce/organization/cancel-invitation",defineHandler({middleware:[requireAuth("write")],handler:organization.cancelInvitation}));
  app.get("/commerce/organization/get-invitation",defineHandler({middleware:[requireAuth("read")],handler:organization.getInvitation}));
  app.get("/commerce/organization/list-invitations",defineHandler({middleware:[requireAuth("read")],handler:organization.listInvitations}));
  app.get("/commerce/organization/list-user-invitations",defineHandler({middleware:[requireAuth("read")],handler:organization.listUserInvitations}));
  app.get("/commerce/merchant/:merchantId/store/:storeId/access",defineHandler({middleware:[requireAuth("read")],handler:storeMembership.getStoreAccess}));
  app.get("/commerce/merchant/:merchantId/store/:storeId/member",defineHandler({middleware:[requireAuth("read")],handler:storeMembership.listStoreMembers}));
  app.put("/commerce/merchant/:merchantId/store/:storeId/member",defineHandler({middleware:[requireAuth("write")],handler:storeMembership.setStoreMember}));
  app.get("/commerce/merchant/:merchantId/cost",defineHandler({middleware:[requireAuth("read")],handler:getVariantCost}));
  app.get("/commerce/merchant/:merchantId/loyalty/policy",defineHandler({middleware:[requireAuth("read")],handler:loyalty.getLoyaltyProgram}));
  app.put("/commerce/merchant/:merchantId/loyalty/policy",defineHandler({middleware:[requireAuth("write")],handler:loyalty.saveLoyaltyProgram}));
  app.get("/commerce/merchant/:merchantId/loyalty/me",defineHandler({middleware:[requireAuth("read")],handler:loyalty.getMyLoyalty}));
  app.post("/commerce/merchant/:merchantId/loyalty/redeem",defineHandler({middleware:[requireAuth("write")],handler:loyalty.redeemLoyalty}));
  app.get("/commerce/merchant/:merchantId/loyalty/member",defineHandler({middleware:[requireAuth("read")],handler:loyalty.listLoyaltyMembers}));
  app.get("/commerce/merchant/:merchantId/loyalty/reward",defineHandler({middleware:[requireAuth("read")],handler:loyalty.listLoyaltyRewards}));
  app.patch("/commerce/merchant/:merchantId/loyalty/reward/:id",defineHandler({middleware:[requireAuth("write")],handler:loyalty.fulfillLoyalty}));
  app.get("/commerce/merchant/:merchantId/procurement/:resource",defineHandler({middleware:[requireAuth("read")],handler:procurement.listProcurement}));
  app.get("/commerce/merchant/:merchantId/procurement/:resource/:id",defineHandler({middleware:[requireAuth("read")],handler:procurement.getProcurement}));
  app.post("/commerce/merchant/:merchantId/supplier",defineHandler({middleware:[requireAuth("write")],handler:procurement.createSupplier}));
  app.put("/commerce/merchant/:merchantId/supplier/:id",defineHandler({middleware:[requireAuth("write")],handler:procurement.editSupplier}));
  app.post("/commerce/merchant/:merchantId/purchase",defineHandler({middleware:[requireAuth("write")],handler:procurement.createPurchase}));
  app.patch("/commerce/merchant/:merchantId/purchase/:id",defineHandler({middleware:[requireAuth("write")],handler:procurement.transitionPurchase}));
  app.post("/commerce/merchant/:merchantId/inventory/transfer",defineHandler({middleware:[requireAuth("write")],handler:procurement.transferStock}));
  app.get("/commerce/merchant/:merchantId/summary",defineHandler({middleware:[requireAuth("read")],handler:getMerchantSummary}));
  app.get("/commerce/merchant/:merchantId/workbench/:resource",defineHandler({middleware:[requireAuth("read")],handler:listWorkbench}));
  app.get("/commerce/merchant/:merchantId/:resource/:id/detail",defineHandler({middleware:[requireAuth("read")],handler:getMerchantDetail}));
  app.get("/commerce/merchant/:merchantId/variant",defineHandler({middleware:[requireAuth("read")],handler:listVariant}));
  app.get('/commerce/studio/:resource',defineHandler({middleware:[requireAuth('read')],handler:listStudioResource}));
  app.post('/commerce/merchant/:merchantId/product-draft',defineHandler({middleware:[requireAuth('write')],handler:createProductDraft}));
  app.get('/commerce/order/:id/payment-quote',defineHandler({middleware:[requireAuth('write')],handler:orderController.paymentQuote}));
  app.get('/commerce/payment/:id/return/:returnId/refund-quote',defineHandler({middleware:[requireAuth('write')],handler:orderController.refundQuote}));
  app.post('/commerce/order/:id/payment-failed',defineHandler({middleware:[requireMachine('commerce:payment:sync')],handler:orderController.failPayment}));
  app.post('/commerce/order/:id/payment-refund',defineHandler({middleware:[requireMachine('commerce:payment:sync')],handler:orderController.settlePaymentRefund}));
  app.get('/commerce/storefront/catalog',defineHandler(storefront.catalog));
  app.get('/commerce/storefront/category',defineHandler(storefront.category));
  app.get('/commerce/storefront/category/:id',defineHandler(storefront.categoryDetail));
  app.get('/commerce/storefront/product',defineHandler(storefront.product));
  app.get('/commerce/storefront/product/:id',defineHandler(storefront.productDetail));
  app.get('/commerce/storefront/store',defineHandler(storefront.store));
  app.get('/commerce/storefront/store/:id',defineHandler(storefront.storeDetail));
  app.get('/commerce/storefront/cart',defineHandler({middleware:[requireAuth('read')],handler:storefront.getCart}));
  app.post('/commerce/storefront/cart/item',defineHandler({middleware:[requireAuth('write')],handler:storefront.addItem}));
  app.patch('/commerce/storefront/cart/item/:id',defineHandler({middleware:[requireAuth('write')],handler:storefront.updateItem}));
  app.delete('/commerce/storefront/cart/item/:id',defineHandler({middleware:[requireAuth('write')],handler:storefront.removeItem}));
  app.get('/commerce/storefront/address',defineHandler({middleware:[requireAuth('read')],handler:storefront.listAddress}));
  app.post('/commerce/storefront/address',defineHandler({middleware:[requireAuth('write')],handler:storefront.saveAddress}));
  app.patch('/commerce/storefront/address/:id',defineHandler({middleware:[requireAuth('write')],handler:storefront.saveAddress}));
  app.delete('/commerce/storefront/address/:id',defineHandler({middleware:[requireAuth('write')],handler:storefront.deleteAddress}));
  app.post('/commerce/storefront/quote',defineHandler({middleware:[requireAuth('write')],handler:storefront.quote}));
  app.post('/commerce/storefront/checkout',defineHandler({middleware:[requireAuth('write')],handler:storefront.checkout}));
  app.get('/commerce/storefront/order',defineHandler({middleware:[requireAuth('read')],handler:storefront.listOrder}));
  app.get('/commerce/storefront/order/:id',defineHandler({middleware:[requireAuth('read')],handler:storefront.getOrder}));
  app.post('/commerce/storefront/order/:id/cancel',defineHandler({middleware:[requireAuth('write')],handler:storefront.cancelOrder}));
  app.get(
    "/commerce/user/me",
    defineHandler({
      middleware: [requireAuth("read")],
      handler: getCurrentUser,
    }),
  );
  app.put(
    "/commerce/merchant/:merchantId",
    defineHandler({
      middleware: [requireAuth("write")],
      handler: merchantController.editMerchant,
    }),
  );
  app.put(
    "/commerce/merchant/:merchantId/store/:id",
    defineHandler({
      middleware: [requireAuth("write")],
      handler: merchantController.editStore,
    }),
  );
  app.put(
    "/commerce/merchant/:merchantId/tax/:id",
    defineHandler({
      middleware: [requireAuth("write")],
      handler: pricingController.editTax,
    }),
  );
  app.put(
    "/commerce/merchant/:merchantId/promotion/:id",
    defineHandler({
      middleware: [requireAuth("write")],
      handler: pricingController.editPromotion,
    }),
  );
  app.post("/commerce/order/:id/refund", paymentRefund);
  app.patch(
    "/commerce/merchant/:merchantId/:resource/:id/state",
    defineHandler({ middleware: [requireAuth("write")], handler: setState }),
  );
  app.put(
    "/commerce/merchant/:merchantId/category/:id",
    defineHandler({
      middleware: [requireAuth("write")],
      handler: catalogController.editCategory,
    }),
  );
  app.put(
    "/commerce/cart/:id/item/:itemId",
    defineHandler({
      middleware: [requireAuth("write")],
      handler: cartController.updateCartItem,
    }),
  );
  app.post(
    "/commerce/merchant",
    defineHandler({
      middleware: [requireAuth("write")],
      handler: merchantController.createMerchant,
    }),
  );
  app.get(
    "/commerce/merchant",
    defineHandler({
      middleware: [requireAuth("read")],
      handler: merchantController.listMerchant,
    }),
  );
  app.put(
    "/commerce/merchant/:merchantId/member",
    defineHandler({
      middleware: [requireAuth("write")],
      handler: merchantController.setMember,
    }),
  );
  app.get(
    "/commerce/merchant/:merchantId/member",
    defineHandler({
      middleware: [requireAuth("read")],
      handler: merchantController.listMember,
    }),
  );
  app.post(
    "/commerce/merchant/:merchantId/store",
    defineHandler({
      middleware: [requireAuth("write")],
      handler: merchantController.createStore,
    }),
  );
  app.get(
    "/commerce/merchant/:merchantId/store",
    defineHandler({
      middleware: [requireAuth("read")],
      handler: merchantController.listStore,
    }),
  );
  app.get(
    "/commerce/customer",
    defineHandler({
      middleware: [requireAuth("read")],
      handler: customerController.getCustomer,
    }),
  );
  app.put(
    "/commerce/customer",
    defineHandler({
      middleware: [requireAuth("write")],
      handler: customerController.updateCustomer,
    }),
  );
  app.get(
    "/commerce/customer/address",
    defineHandler({
      middleware: [requireAuth("read")],
      handler: customerController.listAddress,
    }),
  );
  app.post(
    "/commerce/customer/address",
    defineHandler({
      middleware: [requireAuth("write")],
      handler: customerController.saveAddress,
    }),
  );
  app.put(
    "/commerce/customer/address/:id",
    defineHandler({
      middleware: [requireAuth("write")],
      handler: customerController.editAddress,
    }),
  );
  app.delete(
    "/commerce/customer/address/:id",
    defineHandler({
      middleware: [requireAuth("write")],
      handler: customerController.deleteAddress,
    }),
  );
  app.post(
    "/commerce/merchant/:merchantId/category",
    defineHandler({
      middleware: [requireAuth("write")],
      handler: catalogController.createCategory,
    }),
  );
  app.get(
    "/commerce/merchant/:merchantId/category",
    defineHandler({
      middleware: [requireAuth("read")],
      handler: catalogController.listCategory,
    }),
  );
  app.post(
    "/commerce/merchant/:merchantId/attribute",
    defineHandler({
      middleware: [requireAuth("write")],
      handler: catalogController.createAttribute,
    }),
  );
  app.get(
    "/commerce/merchant/:merchantId/attribute",
    defineHandler({
      middleware: [requireAuth("read")],
      handler: catalogController.listAttribute,
    }),
  );
  app.post(
    "/commerce/merchant/:merchantId/product",
    defineHandler({
      middleware: [requireAuth("write")],
      handler: catalogController.createProduct,
    }),
  );
  app.patch(
    "/commerce/merchant/:merchantId/product/:id",
    defineHandler({
      middleware: [requireAuth("write")],
      handler: catalogController.editProduct,
    }),
  );
  app.get(
    "/commerce/merchant/:merchantId/product",
    defineHandler({
      middleware: [requireAuth("read")],
      handler: catalogController.listProduct,
    }),
  );
  app.get(
    "/commerce/merchant/:merchantId/product/:id",
    defineHandler({
      middleware: [requireAuth("read")],
      handler: catalogController.getProduct,
    }),
  );
  app.get(
    "/commerce/merchant/:merchantId/studio/product",
    defineHandler({
      middleware: [requireAuth("read")],
      handler: catalogController.listStudioProduct,
    }),
  );
  app.post(
    "/commerce/merchant/:merchantId/variant",
    defineHandler({
      middleware: [requireAuth("write")],
      handler: catalogController.createVariant,
    }),
  );
  app.patch(
    "/commerce/merchant/:merchantId/variant/:id",
    defineHandler({
      middleware: [requireAuth("write")],
      handler: catalogController.editVariant,
    }),
  );
  app.post(
    "/commerce/merchant/:merchantId/warehouse",
    defineHandler({
      middleware: [requireAuth("write")],
      handler: inventoryController.createWarehouse,
    }),
  );
  app.get(
    "/commerce/merchant/:merchantId/warehouse",
    defineHandler({
      middleware: [requireAuth("read")],
      handler: inventoryController.listWarehouse,
    }),
  );
  app.post(
    "/commerce/merchant/:merchantId/inventory/adjust",
    defineHandler({
      middleware: [requireAuth("write")],
      handler: inventoryController.adjustStock,
    }),
  );
  app.get(
    "/commerce/merchant/:merchantId/inventory",
    defineHandler({
      middleware: [requireAuth("read")],
      handler: inventoryController.listInventory,
    }),
  );
  app.get(
    "/commerce/merchant/:merchantId/inventory/movement",
    defineHandler({
      middleware: [requireAuth("read")],
      handler: inventoryController.listMovement,
    }),
  );
  app.post(
    "/commerce/merchant/:merchantId/tax",
    defineHandler({
      middleware: [requireAuth("write")],
      handler: pricingController.createTax,
    }),
  );
  app.get(
    "/commerce/merchant/:merchantId/tax",
    defineHandler({
      middleware: [requireAuth("read")],
      handler: pricingController.listTax,
    }),
  );
  app.post(
    "/commerce/merchant/:merchantId/promotion",
    defineHandler({
      middleware: [requireAuth("write")],
      handler: pricingController.createPromotion,
    }),
  );
  app.get(
    "/commerce/merchant/:merchantId/promotion",
    defineHandler({
      middleware: [requireAuth("read")],
      handler: pricingController.listPromotion,
    }),
  );
  app.post(
    "/commerce/merchant/:merchantId/cart",
    defineHandler({
      middleware: [requireAuth("write")],
      handler: cartController.createCart,
    }),
  );
  app.get(
    "/commerce/cart/:id",
    defineHandler({
      middleware: [requireAuth("read")],
      handler: cartController.getCart,
    }),
  );
  app.post(
    "/commerce/cart/:id/item",
    defineHandler({
      middleware: [requireAuth("write")],
      handler: cartController.setCartItem,
    }),
  );
  app.delete(
    "/commerce/cart/:id/item/:itemId",
    defineHandler({
      middleware: [requireAuth("write")],
      handler: cartController.removeCartItem,
    }),
  );
  app.post(
    "/commerce/cart/quote",
    defineHandler({
      middleware: [requireAuth("write")],
      handler: cartController.quoteCart,
    }),
  );
  app.post(
    "/commerce/checkout",
    defineHandler({
      middleware: [requireAuth("write")],
      handler: orderController.checkout,
    }),
  );
  app.get(
    "/commerce/order/:id",
    defineHandler({
      middleware: [requireAuth("read")],
      handler: orderController.getOrder,
    }),
  );
  app.get(
    "/commerce/order",
    defineHandler({
      middleware: [requireAuth("read")],
      handler: orderController.listOrder,
    }),
  );
  app.get(
    "/commerce/merchant/:merchantId/order",
    defineHandler({
      middleware: [requireAuth("read")],
      handler: orderController.listMerchantOrder,
    }),
  );
  app.post(
    "/commerce/order/:id/cancel",
    defineHandler({
      middleware: [requireAuth("write")],
      handler: orderController.cancelOrder,
    }),
  );
  app.post(
    "/commerce/order/:id/payment",
    defineHandler({
      middleware: [requireMachine("commerce:payment:sync")],
      handler: orderController.confirmPayment,
    }),
  );
  app.post(
    "/commerce/order/:id/return",
    defineHandler({
      middleware: [requireAuth("write")],
      handler: orderController.createReturn,
    }),
  );
  app.patch(
    "/commerce/return/:id",
    defineHandler({
      middleware: [requireAuth("write")],
      handler: orderController.decideReturn,
    }),
  );
  app.post(
    "/commerce/return/:id/refund",
    defineHandler({
      middleware: [requireMachine("commerce:payment:sync")],
      handler: orderController.confirmRefund,
    }),
  );
  app.post(
    "/commerce/order/:id/fulfillment",
    defineHandler({
      middleware: [requireAuth("write")],
      handler: fulfillmentController.createFulfillment,
    }),
  );
  app.patch(
    "/commerce/fulfillment/:id",
    defineHandler({
      middleware: [requireAuth("write")],
      handler: fulfillmentController.updateTracking,
    }),
  );
  app.post(
    "/commerce/maintenance/expire",
    defineHandler({
      middleware: [requireMachine("commerce:maintenance")],
      handler: maintenanceController.expireReservations,
    }),
  );
  app.post(
    "/commerce/event/claim",
    defineHandler({
      middleware: [requireMachine("commerce:event:read")],
      handler: maintenanceController.claimOutbox,
    }),
  );
  app.post(
    "/commerce/event/:id/ack",
    defineHandler({
      middleware: [requireMachine("commerce:event:read")],
      handler: maintenanceController.acknowledgeOutbox,
    }),
  );
  return app;
}
const app = createCommerceRouter();
export default defineHandler((event) => app.fetch(event.req));
