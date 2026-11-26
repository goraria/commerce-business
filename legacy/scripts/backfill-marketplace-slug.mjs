import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {Pool} from 'pg';
import {databaseUrl} from '../utils/environment.ts';
const source=await readFile('/private/tmp/gorth-marketplace-commerce.json','utf8'),data=JSON.parse(source),hash=createHash('sha256').update(source).digest('hex');
const pool=new Pool({connectionString:databaseUrl,max:1}),tx=await pool.connect();
function uuid(key){const h=createHash('sha256').update('marketplace:'+key).digest('hex');return h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-a'+h.slice(17,20)+'-'+h.slice(20,32)}
try{await tx.query('BEGIN');const receipt=await tx.query('SELECT 1 FROM commerce.import_receipt WHERE source_hash=$1',[hash]);if(!receipt.rows.length)throw Error('Unverified source');let n=0;for(const l of data.tables.listing.filter(l=>!l.deleted_at)){const p=data.tables.product.find(p=>p.id===l.product_id);const id=uuid('product:'+l.id);const slug=data.tables.listing.filter(x=>x.product_id===p.id&&!x.deleted_at).length===1?p.slug:p.slug+'-'+l.id;const r=await tx.query('UPDATE commerce.product SET slug=$1 WHERE id=$2 AND (slug IS NULL OR slug=$1)',[slug,id]);n+=r.rowCount;}if(n!==data.tables.listing.filter(l=>!l.deleted_at).length)throw Error('Slug mapping mismatch');await tx.query('COMMIT');console.log(JSON.stringify({productSlugsPreserved:n}));}catch(e){await tx.query('ROLLBACK');console.error('Slug mapping rolled back',{code:e.code??'mapping_failed'});process.exitCode=1}finally{tx.release();await pool.end();}
