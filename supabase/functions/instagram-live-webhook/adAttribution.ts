/** Source attribution for signed Meta Instagram messaging events.
 * These fields are optional: a Reel view or later profile DM is NOT an ad click.
 * Never infer an ad ID from a caption, customer text or unsanitized URL.
 */
export type InstagramAdSource = {
  ad_id?: string;
  media_id?: string;
  source?: string;
  received_at?: string;
};
export type AdMappedProduct = {
  id: string;
  ad_refs?: string[];
  reel_refs?: string[];
  post_refs?: Array<{post_id:string;position:number}>;
};
const limited = (value:unknown, max=200) => typeof value === 'string' || typeof value === 'number'
  ? String(value).trim().slice(0,max) : '';
export function mediaReferenceKey(value:unknown):string {
  const raw=limited(value).replace(/\/$/,'');
  const match=raw.match(/^https?:\/\/(?:www\.)?instagram\.com\/(?:p|reel|tv)\/([^/?#]+)/i);
  if(match)return match[1];
  return /^[a-z\d_-]{1,100}$/i.test(raw)?raw:'';
}
export function normalizeInstagramAdSource(raw:any):InstagramAdSource|null {
  if(!raw||typeof raw!=='object')return null;
  const ad=limited(raw.ad_id ?? raw.ads_context_data?.ad_id,100);
  const media=limited(raw.ads_context_data?.post_id ?? raw.media?.id ?? raw.post_id ?? raw.media_id,200);
  const ad_id=/^[a-z\d_-]{1,100}$/i.test(ad)?ad:'';
  const media_id=mediaReferenceKey(media)?media:'';
  if(!ad_id&&!media_id)return null;
  const source=limited(raw.source,40);
  return {...(ad_id?{ad_id}:{}),...(media_id?{media_id}:{}),...(source?{source}:{})};
}
export function matchInstagramAdProduct<T extends AdMappedProduct>(products:T[],source:InstagramAdSource|null|undefined):
  {status:'matched'|'ambiguous'|'none'; product?:T; via?:'ad'|'media'} {
  // Only an explicit Ad ID can be treated as ad attribution. A media_id on an
  // ad referral is not evidence that the customer shared or watched a Reel.
  if(!source?.ad_id)return {status:'none'};
  const matches=products.filter(p=>(p.ad_refs||[]).includes(source.ad_id!));
  if(matches.length===1)return {status:'matched',product:matches[0],via:'ad'};
  if(matches.length>1)return {status:'ambiguous',via:'ad'};
  return {status:'none'};
}

/** Extract only explicit Instagram Reel/Post links and shared media IDs, never CDN thumbnails. */
export function extractInstagramSharedMedia(message:any):{references:string[];hasSharedMedia:boolean}{
 const refs:string[]=[],attachments=Array.isArray(message?.attachments)?message.attachments:message?.attachment?[message.attachment]:[];
 let hasSharedMedia=false;
 const add=(raw:unknown)=>{
  const value=limited(raw,400);
  if(!value)return;
  for(const match of value.matchAll(/https?:\/\/(?:www\.)?instagram\.com\/(?:p|reel|tv)\/[a-zA-Z0-9_-]{1,100}\/?(?:\?[^\s]*)?/gi))
   if(mediaReferenceKey(match[0]))refs.push(match[0]);
 };
 add(message?.text);add(message?.share?.link);add(message?.share?.url);add(message?.share?.permalink);
 for(const ref of [message?.share?.media?.id,message?.share?.media_id,message?.reply_to?.media?.id]){
  if(mediaReferenceKey(ref))refs.push(String(ref).trim());
 }
 for(const attachment of attachments){
  const type=limited(attachment?.type,40).toLowerCase(),payload=attachment?.payload||{};
  const isShared=['share','ig_reel','ig_post','reel','post','instagram_share','ig_media'].includes(type);
  const structured=Boolean(payload?.media?.id||payload?.reel?.id||payload?.post_id||payload?.media_id||payload?.reel_id);
  const canonicalLink=[payload?.url,payload?.link,payload?.permalink].some(raw=>typeof raw==='string'&&/https?:\/\/(?:www\.)?instagram\.com\/(?:reel|p|tv)\//i.test(raw));
  if(!isShared&&!structured&&!canonicalLink)continue;
  hasSharedMedia=true;
  for(const raw of [payload?.url,payload?.link,payload?.permalink,payload?.media?.permalink,payload?.media?.url,payload?.reel?.permalink,payload?.reel?.url])add(raw);
  for(const raw of [payload?.media?.id,payload?.reel?.id,payload?.post_id,payload?.media_id,payload?.reel_id,...(isShared?[payload?.id]:[])])
   if(mediaReferenceKey(raw))refs.push(String(raw).trim());
 }
 if(refs.length)hasSharedMedia=true;
 return {references:[...new Set(refs)].slice(0,8),hasSharedMedia};
}
/** Explicitly shared references must ALL resolve to one SKU, or require clarification. */
export function matchSharedInstagramMedia<T extends AdMappedProduct>(products:T[],references:string[]):
 {status:'matched'|'ambiguous'|'none';product?:T}{
 if(!references.length)return {status:'none'};
 const hits=references.map(reference=>{
  const key=mediaReferenceKey(reference);
  if(!key)return {status:'none' as const};
  const matches=products.filter(product=>(product.reel_refs||[]).some(ref=>mediaReferenceKey(ref)===key));
  return matches.length===1?{status:'matched' as const,product:matches[0]}:matches.length>1?{status:'ambiguous' as const}:{status:'none' as const};
 });
 if(hits.some(hit=>hit.status==='ambiguous'))return {status:'ambiguous'};
 const selected=hits.filter(hit=>hit.status==='matched');
 if(selected.length===references.length&&new Set(selected.map(hit=>hit.product!.id)).size===1)
  return {status:'matched',product:selected[0].product};
 if(selected.length)return {status:'ambiguous'};
 return {status:'none'};
}
