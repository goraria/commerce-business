import {it,expect} from 'vitest';
import {storefrontItem,storefrontCheckout,storefrontQuote} from '@/schemas/storefront';
import {majorAmount,productCard,orderCard} from '@/utils/storefront';
import {productDraftInput} from '@/schemas/product-draft';
const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
it('requires the selected store and refuses caller-supplied price/actor fields',()=>{
 expect(storefrontItem.safeParse({listingVariantId:id,quantity:1}).success).toBe(false);
 expect(storefrontItem.safeParse({listingVariantId:id,storeId:id,quantity:1,price:0,userId:id}).success).toBe(false);
});
it('requires a version, expected quote and retry key at checkout',()=>{
 expect(storefrontCheckout.safeParse({shippingAddressId:id}).success).toBe(false);
 expect(storefrontCheckout.parse({shippingAddressId:id,version:1,expectedTotalMinor:100,idempotencyKey:'checkout-key'})).toMatchObject({version:1,expectedTotalMinor:100});
});
it('allows pickup without an address while keeping delivery address mandatory',()=>{expect(storefrontQuote.parse({delivery:'pickup'})).toMatchObject({shippingAddressId:null,delivery:'pickup'});expect(storefrontQuote.safeParse({delivery:'delivery'}).success).toBe(false);expect(storefrontCheckout.safeParse({delivery:'delivery',shippingAddressId:null,version:1,expectedTotalMinor:100,idempotencyKey:'checkout-key'}).success).toBe(false);expect(storefrontCheckout.parse({delivery:'pickup',version:1,expectedTotalMinor:100,idempotencyKey:'checkout-key'})).toMatchObject({shippingAddressId:null,delivery:'pickup'});});
it.each([['VND',100,100],['USD',100,1],['JPY',100,100],['EUR',125,1.25]])('keeps display currency conversion consistent for %s',(currency,value,result)=>{expect(majorAmount(value,currency)).toBe(result)});
it('formats order money without changing the authoritative minor-unit record',()=>{const o={id,currency:'USD',subtotal_minor:100,total_minor:150};expect(orderCard(o)).toMatchObject({grandTotal:1.5,merchandiseSubtotal:1});expect(o.total_minor).toBe(150)});
it('exposes no merchant credentials or supplier metadata in a product card',()=>{expect(productCard({id,price_minor:150,currency:'USD',metadata:{secret:'private'}})).not.toHaveProperty('metadata')});
it.each([{stock:1},{kind:'digital',stock:1,warehouseId:id},{price:0}])('rejects invalid product draft commands %j',extra=>{expect(productDraftInput.safeParse({id,storeId:id,warehouseId:null,categoryId:null,title:'Draft',description:'',kind:'physical',priceMinor:100,sku:'fixture',stock:0,status:'draft',mediaAssetIds:[],...extra}).success).toBe(false)});
it('requires an image for a published storefront product',()=>{expect(productDraftInput.safeParse({id,storeId:id,warehouseId:null,categoryId:null,title:'Draft',description:'',kind:'physical',priceMinor:100,sku:'fixture',stock:0,status:'active',mediaAssetIds:[]}).success).toBe(false)});
