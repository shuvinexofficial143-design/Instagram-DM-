-- The standalone catalog product editor (up to five photos, name, price and
-- basic information) is the supported product model. Remove obsolete nested
-- variant/style metadata without restoring or migrating old variant records.
-- Keep existing catalogs and current standalone product rows untouched.
update public.autoreply_documents
   set data = data - 'variants' - 'parent_product_id' - 'variant_id'
                - 'style_number' - 'post_refs' - 'ad_refs' - 'reel_refs'
                - 'cod' - 'delivery_time' - 'availability' - 'customization'
                - 'required_customer_fields' - 'customer_photo_min'
                - 'customer_photo_max' - 'customer_instructions'
                - 'sales_notes',
       updated_at = now()
 where collection = 'catalog_products'
   and (data ? 'variants' or data ? 'parent_product_id' or data ? 'variant_id'
        or data ? 'style_number' or data ? 'post_refs' or data ? 'ad_refs'
        or data ? 'reel_refs' or data ? 'cod' or data ? 'delivery_time'
        or data ? 'availability' or data ? 'customization'
        or data ? 'required_customer_fields' or data ? 'customer_photo_min'
        or data ? 'customer_photo_max' or data ? 'customer_instructions'
        or data ? 'sales_notes');

notify pgrst, 'reload schema';
