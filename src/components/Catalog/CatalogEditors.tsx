import React, { useId, useRef, useState } from 'react';
import { Check, Loader2, Trash2 } from 'lucide-react';
import { Catalog, CatalogProduct } from '../../lib/catalogs';
import { CatalogDialog } from './CatalogDialog';
import { ProductImages } from './ProductImages';

const message = (e: unknown) => e instanceof Error ? e.message : 'Could not save. Please retry.';
const recordId = (kind: string) => kind + '_' + (globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2));

/**
 * Simple product record: one product belongs to exactly one catalog.
 * Legacy metadata on an existing record is preserved when it is edited,
 * but the editor no longer exposes the old variants / source-link system.
 */
export function ProductEditor({ workspaceId, catalog, product, onClose, onSave, onDelete }: {
  workspaceId: string; catalog: Catalog; product?: CatalogProduct;
  onClose: () => void; onSave: (p: CatalogProduct) => Promise<void>; onDelete: (p: CatalogProduct) => Promise<void>;
}) {
  const [initial] = useState<CatalogProduct>(() => product
    ? { ...product, catalog_id: catalog.id, images: [...(product.images || [])] }
    : { id: recordId('product'), catalog_id: catalog.id, name: '', price: '', description: '', url: '', active: true, images: [] });
  const [draft, setDraft] = useState<CatalogProduct>(initial);
  const [saving, setSaving] = useState(false), [uploading, setUploading] = useState(false), [error, setError] = useState('');
  const lock = useRef(false), formId = useId();
  const busy = saving || uploading;
  const close = () => {
    if (busy) return;
    if (JSON.stringify(draft) !== JSON.stringify(initial) && !window.confirm('Discard unsaved product changes?')) return;
    onClose();
  };
  const update = (values: Partial<CatalogProduct>) => setDraft(previous => ({ ...previous, ...values, catalog_id: catalog.id }));
  const run = async (action: () => Promise<void>) => {
    if (lock.current || uploading) return;
    lock.current = true; setSaving(true); setError('');
    try { await action(); } catch (e) { setError(message(e)); }
    finally { lock.current = false; setSaving(false); }
  };
  return <CatalogDialog title={product ? 'Edit product' : 'Add product'} subtitle={catalog.name} busy={busy} onClose={close} footer={<>
    {product && <button type="button" className="catalog-icon-button catalog-danger" disabled={busy} aria-label="Delete product" title="Delete product" onClick={() => {
      if (window.confirm(`Delete “${product.name}”? This cannot be undone.`)) void run(() => onDelete(product));
    }}><Trash2 size={18} /></button>}
    <button type="button" className="catalog-button catalog-secondary" disabled={busy} onClick={close}>Cancel</button>
    <button type="submit" form={formId} className="catalog-button catalog-primary" disabled={busy || !draft.name.trim()}>
      {busy ? <Loader2 size={17} className="catalog-spin" /> : <Check size={17} />}
      {uploading ? 'Uploading…' : saving ? 'Saving…' : product ? 'Save product' : 'Create product'}
    </button>
  </>}>
    <form id={formId} className="catalog-form" onSubmit={event => {
      event.preventDefault();
      const name=draft.name.trim();
      if(!name) { setError('Enter a product name.'); return; }
      if((draft.images||[]).length>10) { setError('A product can have up to 10 photos.'); return; }
      if(draft.url&&!/^https:\/\//i.test(draft.url.trim())) { setError('Use a secure HTTPS product link.'); return; }
      void run(() => onSave({ ...draft, name, price:draft.price.trim(), description:draft.description.trim(), url:draft.url.trim(), catalog_id:catalog.id, images:draft.images||[] }));
    }}>
      {error && <div role="alert" className="catalog-alert">{error}</div>}
      <p className="catalog-field-hint">Create one product in this catalog. Add its photos, name, price and basic information. Every catalog keeps its own products.</p>
      <ProductImages workspaceId={workspaceId} catalogId={catalog.id} images={draft.images||[]} onChange={images=>update({images})} onBusy={setUploading} disabled={saving}/>
      <fieldset disabled={busy} className="catalog-fields">
        <label>Product name <span aria-hidden="true" className="catalog-required">*</span>
          <input autoFocus required maxLength={150} value={draft.name} onChange={event=>update({name:event.target.value})} placeholder="e.g. Heart photo frame"/>
        </label>
        <label>Price
          <input maxLength={200} value={draft.price} onChange={event=>update({price:event.target.value})} placeholder="e.g. ₹399"/>
        </label>
        <label>Basic information / Description
          <textarea maxLength={4000} rows={4} value={draft.description} onChange={event=>update({description:event.target.value})} placeholder="Material, colour, size, what is included, delivery information…"/>
        </label>
        <label>Product link <span className="catalog-optional">Optional</span>
          <input type="url" maxLength={2048} value={draft.url} onChange={event=>update({url:event.target.value})} placeholder="https://your-store.com/product"/>
        </label>
        <label className="catalog-toggle-row"><span><strong>Active product</strong><span>Available to AI and DM automations in this catalog</span></span>
          <input type="checkbox" role="switch" checked={draft.active} onChange={event=>update({active:event.target.checked})}/>
        </label>
      </fieldset>
    </form>
  </CatalogDialog>;
}

export function CatalogEditor({ catalog, productCount = 0, onClose, onSave, onDelete }: {
  catalog?: Catalog; productCount?: number; onClose: () => void; onSave: (c: Catalog) => Promise<void>; onDelete?: () => void;
}) {
  const [initial] = useState<Catalog>(() => catalog ? { ...catalog } : { id: recordId('catalog'), name: '', description: '', active: true });
  const [draft, setDraft] = useState<Catalog>(initial);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const lock = useRef(false), formId = useId();
  const close = () => {
    if (busy) return;
    if (JSON.stringify(draft) !== JSON.stringify(initial) && !window.confirm('Discard unsaved catalog changes?')) return;
    onClose();
  };
  const run = async (action: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try { await action(); } catch (e) { setError(message(e)); }
    finally { lock.current = false; setBusy(false); }
  };
  return <CatalogDialog title={catalog ? 'Edit catalog' : 'Create catalog'} subtitle={catalog ? catalog.name : 'Create a separate collection for related products.'} busy={busy} onClose={close} footer={<>
    <button type="button" className="catalog-button catalog-secondary" disabled={busy} onClick={close}>Cancel</button>
    <button type="submit" form={formId} className="catalog-button catalog-primary" disabled={busy || !draft.name.trim()}>
      {busy ? <Loader2 size={17} className="catalog-spin" /> : <Check size={17} />}{busy ? 'Saving…' : catalog ? 'Save catalog' : 'Create catalog'}
    </button>
  </>}>
    <form id={formId} className="catalog-form" onSubmit={event=>{
      event.preventDefault();
      void run(()=>onSave({...draft,name:draft.name.trim(),description:draft.description.trim()}));
    }}>
      {error && <div role="alert" className="catalog-alert">{error}</div>}
      <fieldset disabled={busy} className="catalog-fields">
        <label>Catalog name <span aria-hidden="true" className="catalog-required">*</span>
          <input autoFocus required maxLength={80} value={draft.name} onChange={event=>setDraft(previous=>({...previous,name:event.target.value}))} placeholder="e.g. Birthday gifts"/>
        </label>
        <label>Description <span className="catalog-optional">Optional</span>
          <textarea maxLength={500} rows={3} value={draft.description} onChange={event=>setDraft(previous=>({...previous,description:event.target.value}))} placeholder="What kind of products belong in this catalog?"/>
        </label>
        <label className="catalog-toggle-row"><span><strong>Active catalog</strong><span>Available for your AI and DM automations</span></span>
          <input type="checkbox" role="switch" checked={draft.active} onChange={event=>setDraft(previous=>({...previous,active:event.target.checked}))}/>
        </label>
      </fieldset>
      {onDelete && <div className="catalog-delete-section"><div><strong>Delete catalog</strong><p>Removes this catalog and {productCount} product{productCount===1?'':'s'}.</p></div>
        <button type="button" className="catalog-icon-button catalog-danger" aria-label="Delete catalog" disabled={busy} onClick={onDelete}><Trash2 size={18}/></button>
      </div>}
    </form>
  </CatalogDialog>;
}
