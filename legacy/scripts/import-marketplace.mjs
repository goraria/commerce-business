import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {Pool} from 'pg';
import {databaseUrl} from '../utils/environment.ts';
const source=await readFile('/private/tmp/gorth-marketplace-commerce.json','utf8'),data=JSON.parse(source),sourceHash=createHash('sha256').update(source).digest('hex');
if(data.version!==1||data.tables.order.length||data.tables.cart.length||data.tables.customer_address.length)throw Error('Unsupported migration source');
const pool=new Pool({connectionString:databaseUrl,max:1}),tx=await pool.connect();
function uuid(key){const h=createHash('sha256').update('marketplace:'+key).digest('hex');return h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-a'+h.slice(17,20)+'-'+h.slice(20,32)}
const minor=(value,currency)=>Math.round(Number(value)*(['VND','JPY','KRW'].includes(currency)?1:100));
const t=data.tables;let products=0,variants=0,balances=0;
try{
 await tx.query('BEGIN');await tx.query("SELECT pg_advisory_xact_lock(hashtext('marketplace-import'))");
 await tx.query('CREATE TABLE IF NOT EXISTS commerce.import_receipt(source_hash text PRIMARY KEY,summary jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now())');
 const done=await tx.query('SELECT summary FROM commerce.import_receipt WHERE source_hash=$1',[sourceHash]);
 if(done.rows.length){await tx.query('COMMIT');await writeFile('/private/tmp/gorth-marketplace-commerce-receipt.json',JSON.stringify({sourceHash,verified:true,...done.rows[0].summary}),{mode:0o600});console.log('Import already verified.');}
 else{
 const users=new Map();for(const u of data.users){const r=await tx.query('INSERT INTO commerce."user"(id,external_user_id,email,name,status) VALUES($1,$2,$3,$4,$5) ON CONFLICT(external_user_id) DO UPDATE SET external_user_id=EXCLUDED.external_user_id RETURNING id',[u.id,u.external_user_id,u.email,u.name,u.status==='active'?'active':'inactive']);users.set(u.id,r.rows[0].id);}
 for(const seller of t.seller){const stores=t.store.filter(s=>s.seller_id===seller.id),currency=stores[0]?.default_currency??'VND',owner=users.get(seller.owner_user_id);if(!owner)throw Error('Missing owner mapping');
  await tx.query('INSERT INTO commerce.organization(id,owner_user_id,name,currency,status) VALUES($1,$2,$3,$4,$5)',[seller.id,owner,seller.display_name,currency,seller.status==='active'?'active':'suspended']);
  await tx.query("INSERT INTO commerce.member(organization_id,user_id,role) VALUES($1,$2,'owner')",[seller.id,owner]);
  for(const member of t.seller_member.filter(m=>m.seller_id===seller.id&&m.is_active)){if(users.has(member.user_id)&&member.user_id!==seller.owner_user_id)await tx.query('INSERT INTO commerce.member(organization_id,user_id,role) VALUES($1,$2,$3)',[seller.id,users.get(member.user_id),member.role==='admin'?'admin':'member']);}
  for(const category of t.category){await tx.query('INSERT INTO commerce.category(id,merchant_id,name,slug,active) VALUES($1,$2,$3,$4,$5)',[uuid('category:'+seller.id+':'+category.id),seller.id,category.name,category.slug,category.is_active]);}
  for(const s of stores){if(s.default_currency!==currency)throw Error('Mixed merchant currency requires explicit mapping');
   await tx.query('INSERT INTO commerce.team(id,organization_id,name,code,address,active) VALUES($1,$2,$3,$4,$5,$6)',[s.id,seller.id,s.name,s.slug,JSON.stringify({country:s.country_code}),s.status==='active'&&!s.deleted_at]);
   for(const member of t.seller_member.filter(m=>m.seller_id===seller.id&&m.is_active&&m.role!=='admin'&&m.user_id!==seller.owner_user_id)){const role=({order:'fulfillment',analyst:'viewer'})[member.role]??member.role;if(!['manager','staff','catalog','inventory','fulfillment','finance','support','viewer'].includes(role))throw Error('Unsupported branch role');if(users.has(member.user_id))await tx.query('INSERT INTO commerce.team_member(organization_id,team_id,user_id,role) VALUES($1,$2,$3,$4)',[seller.id,s.id,users.get(member.user_id),role]);}
   const warehouseId=uuid('warehouse:'+s.id);await tx.query('INSERT INTO commerce.warehouse(id,merchant_id,store_id,name) VALUES($1,$2,$3,$4)',[warehouseId,seller.id,s.id,'Migrated inventory']);
   for(const listing of t.listing.filter(l=>l.store_id===s.id&&!l.deleted_at)){
    const p=t.product.find(p=>p.id===listing.product_id);if(!p)throw Error('Missing product');
    const pid=uuid('product:'+listing.id),category=t.product_category.find(c=>c.product_id===p.id),categoryId=category?uuid('category:'+seller.id+':'+category.category_id):null;
    const media=t.product_media_reference.filter(m=>m.product_id===p.id).map(m=>m.media_id);
    await tx.query('INSERT INTO commerce.product(id,merchant_id,category_id,title,description,kind,status,media_asset_ids) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[pid,seller.id,categoryId,listing.title_override??p.title,listing.description_override??p.description??'',p.kind==='bundle'?'physical':p.kind,p.status==='active'&&listing.status==='active'&&!p.deleted_at?'active':'draft',JSON.stringify(media)]);products++;
    for(const v of t.listing_variant.filter(v=>v.listing_id===listing.id&&!v.deleted_at)){
     const original=t.product_variant.find(pv=>pv.id===v.product_variant_id);const stock=t.inventory_balance.filter(b=>b.listing_variant_id===v.id);
     if(stock.some(b=>(b.reserved??b.reserved_quantity??0)>0))throw Error('Outstanding reservations cannot be migrated implicitly');
     const quantity=stock.reduce((n,b)=>n+Number(b.on_hand_quantity??b.quantity_on_hand??b.on_hand??0),0);
     await tx.query('INSERT INTO commerce.variant(id,merchant_id,product_id,sku,title,price_minor,stock_managed,active) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[v.id,seller.id,pid,v.seller_sku,original?.title??p.title,minor(v.price,currency),p.kind==='physical',v.status==='active']);variants++;
     if(p.kind==='physical'){await tx.query('INSERT INTO commerce.balance(warehouse_id,variant_id,on_hand,reserved) VALUES($1,$2,$3,0)',[warehouseId,v.id,quantity]);balances++;}
    }
   }
  }
 }
 const summary={products,variants,balances,merchants:t.seller.length,stores:t.store.length};
 if(products!==t.listing.filter(l=>!l.deleted_at).length||variants!==t.listing_variant.filter(v=>!v.deleted_at).length)throw Error('Migration count mismatch');
 await tx.query('INSERT INTO commerce.import_receipt(source_hash,summary) VALUES($1,$2)',[sourceHash,JSON.stringify(summary)]);
 await tx.query('COMMIT');await writeFile('/private/tmp/gorth-marketplace-commerce-receipt.json',JSON.stringify({sourceHash,verified:true,...summary}),{mode:0o600});console.log(JSON.stringify({verified:true,...summary}));
 }
}catch(e){await tx.query('ROLLBACK');console.error('Commerce import rolled back',{code:e.code??'mapping_failed'});process.exitCode=1}finally{tx.release();await pool.end();}
