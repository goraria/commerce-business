import {it,expect} from "vitest";
import {purchaseInput,transferInput,supplierInput,purchaseState} from "@/schemas/procurement";
const id="11111111-1111-4111-8111-111111111111",other="22222222-2222-4222-8222-222222222222";
it.each([0,-1,1.5,1000001])("rejects invalid procurement quantity %s",quantity=>{expect(purchaseInput.safeParse({supplierId:id,warehouseId:other,idempotencyKey:"procurement-fixture",items:[{variantId:id,quantity,unitCostMinor:100}]}).success).toBe(false);});
it("rejects duplicate SKU and unsafe integer totals",()=>{expect(purchaseInput.safeParse({supplierId:id,warehouseId:other,idempotencyKey:"procurement-fixture",items:[{variantId:id,quantity:1,unitCostMinor:100},{variantId:id,quantity:1,unitCostMinor:100}]}).success).toBe(false);expect(purchaseInput.safeParse({supplierId:id,warehouseId:other,idempotencyKey:"procurement-fixture",items:[{variantId:id,quantity:1000000,unitCostMinor:1000000000000}]}).success).toBe(false);});
it("rejects self transfers, forged supplier roles and invented payment states",()=>{expect(transferInput.safeParse({fromWarehouseId:id,toWarehouseId:id,variantId:other,quantity:1,reason:"Transfer",idempotencyKey:"transfer-fixture"}).success).toBe(false);expect(supplierInput.safeParse({name:"Fixture",role:"owner"}).success).toBe(false);expect(purchaseState.safeParse({version:1,status:"paid"}).success).toBe(false);});

